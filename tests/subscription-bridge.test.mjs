import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createBridge,toPrompt,classify} from '../integrations/subscription-bridge/bridge.mjs';
import {runAgent} from '../agent-engine.mjs';
import {createBrain} from '../agent-brain.mjs';

const KEY='bridge-key-0123456789abcdef';
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(`http://127.0.0.1:${s.address().port}`)));

// Stand-in "claude": checks it was started with every tool off, then answers. A 'mode' file in its HOME picks the behaviour
// (the bridge passes the tools only PATH, HOME and their sign-in, so settings like FAKE_MODE never reach them).
const FAKE_CLAUDE=`#!/usr/bin/env node
const a=process.argv.slice(2);let input='';process.stdin.on('data',d=>input+=d).on('end',()=>{
 const need=['-p','--output-format','json','--tools','','--strict-mcp-config','--safe-mode','--no-session-persistence'];
 const i=a.indexOf('--tools');if(i<0||a[i+1]!==''||!need.every(x=>a.includes(x)))return console.log(JSON.stringify({is_error:true,result:'unsafe flags '+JSON.stringify(a)}));
 if(process.env.CLAUDE_CODE_OAUTH_TOKEN!=='oauth-ok')return console.log(JSON.stringify({is_error:true,result:'Not logged in · Please run /login'}));
 if(process.env.BRIDGE_KEY)return console.log(JSON.stringify({is_error:true,result:'bridge key leaked to the tool'}));
 let mode='echo';try{mode=require('fs').readFileSync(process.env.HOME+'/mode','utf8').trim()}catch{}
 if(mode==='limit')return console.log(JSON.stringify({is_error:true,result:'Claude AI usage limit reached'}));
 if(mode==='slow')return setTimeout(()=>{},60000);
 const sys=a[a.indexOf('--system-prompt')+1],model=a[a.indexOf('--model')+1];
 console.log(JSON.stringify({type:'result',is_error:false,result:'model='+model+' sys='+sys.slice(0,20)+' got='+input.slice(0,4000),usage:{input_tokens:100,cache_read_input_tokens:20,output_tokens:7}}));
});`;
// Stand-in "codex": checks read-only sandbox, writes the answer to the -o file.
const FAKE_CODEX=`#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);let input='';process.stdin.on('data',d=>input+=d).on('end',()=>{
 const ok=a[0]==='exec'&&a.includes('--ephemeral')&&a[a.indexOf('--sandbox')+1]==='read-only'&&a.at(-1)==='-';
 if(!ok){console.error('unsafe flags');process.exit(2)}
 fs.writeFileSync(a[a.indexOf('-o')+1],'codex '+a[a.indexOf('-m')+1]+' saw: '+input.slice(0,200));
 console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:50,cached_input_tokens:5,output_tokens:9}}));
});`;

async function setup(extra={}){
 const dir=await mkdtemp(path.join(tmpdir(),'bridge-test-'));
 const c=path.join(dir,'claude'),x=path.join(dir,'codex');
 await writeFile(c,FAKE_CLAUDE);await writeFile(x,FAKE_CODEX);await chmod(c,0o755);await chmod(x,0o755);
 if(extra.FAKE_MODE)await writeFile(path.join(dir,'mode'),extra.FAKE_MODE);
 const env={BRIDGE_KEY:KEY,CLAUDE_BIN:c,CODEX_BIN:x,CLAUDE_CODE_OAUTH_TOKEN:'oauth-ok',PATH:process.env.PATH,HOME:dir,...extra};
 const logs=[];const bridge=createBridge({env,log:o=>logs.push(o)});
 const server=http.createServer((q,s)=>bridge.handle(q,s));const base=await listen(server);
 const ask=(model,messages,key=KEY)=>fetch(base+'/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify({model,messages})}).then(async r=>({status:r.status,body:await r.json()}));
 return {base,ask,logs,env,close:async()=>{server.close();await rm(dir,{recursive:true,force:true})}};
}

test('a chat becomes one prompt; failures become plain reasons',()=>{
 assert.deepEqual(toPrompt([{role:'system',content:'S'},{role:'user',content:'hi'}]),{system:'S',prompt:'hi'});
 const p=toPrompt([{role:'system',content:'S'},{role:'user',content:'q'},{role:'assistant',content:'<tool>x</tool>'},{role:'user',content:'<tool_result>r</tool_result>'}]);
 assert.match(p.prompt,/\[USER\]\nq\n\n\[ASSISTANT\]\n<tool>x<\/tool>/);assert.match(p.prompt,/next reply/);
 assert.equal(classify('Claude AI usage limit reached','Claude').code,429);
 assert.equal(classify('Not logged in · Please run /login','Claude').code,503);
 assert.equal(classify('boom','Codex').code,502);
});

test('Claude runs with every tool off, on the subscription sign-in, and reports tokens',async()=>{
 const t=await setup();
 try{
  assert.equal((await t.ask('claude/sonnet',[{role:'user',content:'x'}],'wrong-key')).status,401);
  const r=await t.ask('claude/sonnet',[{role:'system',content:'You are Lyra.'},{role:'user',content:'Say OK'}]);
  assert.equal(r.status,200,JSON.stringify(r.body));
  assert.match(r.body.choices[0].message.content,/^model=sonnet sys=You are Lyra\. got=Say OK/);
  assert.deepEqual(r.body.usage,{prompt_tokens:120,completion_tokens:7,total_tokens:127});
  assert.ok(!JSON.stringify(t.logs).includes('Say OK'),'prompts are never logged');
 }finally{await t.close()}
});

test('Codex runs read-only and returns its last message',async()=>{
 const t=await setup();
 try{
  const r=await t.ask('codex/gpt-6.1-sol',[{role:'system',content:'Rules'},{role:'user',content:'Hello'}]);
  assert.equal(r.status,200,JSON.stringify(r.body));
  assert.match(r.body.choices[0].message.content,/^codex gpt-6\.1-sol saw: INSTRUCTIONS/);assert.match(r.body.choices[0].message.content,/Hello/);
  assert.equal(r.body.usage.prompt_tokens,55);
 }finally{await t.close()}
});

test('limits, sign-in problems, unknown models and timeouts come back as clear errors',async()=>{
 let t=await setup({FAKE_MODE:'limit'});try{const r=await t.ask('claude/sonnet',[{role:'user',content:'x'}]);assert.equal(r.status,429);assert.match(r.body.error.message,/usage limit/)}finally{await t.close()}
 t=await setup({CLAUDE_CODE_OAUTH_TOKEN:'expired'});try{const r=await t.ask('claude/sonnet',[{role:'user',content:'x'}]);assert.equal(r.status,503);assert.match(r.body.error.message,/sign-in/)}finally{await t.close()}
 t=await setup();try{assert.equal((await t.ask('gpt-4o',[{role:'user',content:'x'}])).status,404)}finally{await t.close()}
 t=await setup({FAKE_MODE:'slow',BRIDGE_TIMEOUT_SECONDS:'20'});
 try{const started=Date.now();const r=await t.ask('claude/sonnet',[{role:'user',content:'x'}]);assert.equal(r.status,504);assert.ok(Date.now()-started<26_000)}finally{await t.close()}
});

test('the bridge refuses to start without a proper key',()=>{
 assert.throws(()=>createBridge({env:{BRIDGE_KEY:'short'}}),/BRIDGE_KEY/);
});

test('an agent uses web tools through plain text on the bridge (no built-in tool calling needed)',async()=>{
 // A model that answers in the plain-text tool format: search first, then the final answer.
 let calls=0;
 const fakeAi=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;const body=JSON.parse(b);calls++;
  assert.equal(body.tools,undefined,'no native tools are sent in text mode');
  const last=body.messages.at(-1).content;
  const content=calls===1?(assert.match(body.messages[0].content,/<tool>/),'<tool>{"name":"web_search","arguments":{"query":"agency trends"}}</tool>')
   :(assert.match(last,/<tool_result name="web_search">/),'final answer with research');
  s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({model:body.model,choices:[{message:{role:'assistant',content}}],usage:{prompt_tokens:100,completion_tokens:10}}))});
 const url=await listen(fakeAi);
 try{
  const brain=createBrain({env:{AGENT_AI_URL:url,AGENT_AI_KEY:KEY,AGENT_AI_MODELS:'claude/sonnet:0:0',AGENT_AI_BILLING:'subscription',AGENT_AI_TOOL_MODE:'text'},load:async()=>{throw new Error('none')},save:async()=>{}});
  const b=await brain.resolveFor('main');
  assert.equal(b.toolMode,'text');assert.equal(b.billing,'subscription');assert.match(b.label,/Your subscription · claude\/sonnet/);
  const tools={schemas:()=>[{type:'function',function:{name:'web_search',description:'Search.',parameters:{type:'object',properties:{query:{type:'string'}}}}}],
   run:async(n,args,ctx)=>{assert.equal(args.query,'agency trends');ctx.seen.add('https://a.example');return '[{"title":"A","url":"https://a.example"}]'}};
  const r=await runAgent({brain:b,chat:brain.chat,tools,system:'You research.',user:'Go',toolNames:['web_search']});
  assert.equal(r.content,'final answer with research');assert.equal(r.tool_calls,1);assert.deepEqual(r.seen,['https://a.example']);assert.equal(r.cost,0);
 }finally{fakeAi.close()}
});
