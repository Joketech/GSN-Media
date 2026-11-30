import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {createV1} from '../v1-api.mjs';
import {parseModels,costOf,money,assertPublicUrl} from '../agent-brain.mjs';
import {runAgent,createQueue,createTools} from '../agent-engine.mjs';

const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(`http://127.0.0.1:${s.address().port}`)));
const publicDns=async()=>[{address:'93.184.216.34',family:4}];
const until=async(fn,ms=8000)=>{const t=Date.now();for(;;){const v=await fn();if(v)return v;if(Date.now()-t>ms)throw new Error('timed out');await new Promise(r=>setTimeout(r,50))}};

test('prices: models without a price are refused, costs are tokens × price',()=>{
 assert.deepEqual(parseModels('gpt-6.1-sol:2:10, gpt-6-luna:0.10:0.50, nopriced, bad:x:1, gpt-6.1-sol:9:9'),[{id:'gpt-6.1-sol',in:2,out:10},{id:'gpt-6-luna',in:0.1,out:0.5}]);
 assert.equal(costOf({prompt_tokens:50_000,completion_tokens:4_000},{in:2,out:10}),0.14);
 assert.equal(costOf({prompt_tokens:1,completion_tokens:1},null),null);
 assert.equal(money(0.0042),'$0.004');assert.equal(money(0.14),'$0.14');assert.equal(money(null),'unknown');
});

test('pasted addresses can never reach the server\'s private network',async()=>{
 const dns=ip=>async()=>[{address:ip,family:ip.includes(':')?6:4}];
 for(const [url,ip] of [['http://localhost:8642/x','127.0.0.1'],['http://10.0.0.5/','10.0.0.5'],['http://169.254.169.254/latest','169.254.169.254'],['http://evil.example/','192.168.1.4'],['http://evil.example/','::1'],['http://evil.example/','::ffff:127.0.0.1'],['file:///etc/passwd','1.1.1.1']])
  await assert.rejects(assertPublicUrl(url,{resolve:dns(ip)}),/not allowed|Only http/,url);
 assert.equal((await assertPublicUrl('https://example.com/a',{resolve:dns('93.184.216.34')})).hostname,'example.com');
});

test('the agent loop uses tools, then answers, and stops at its money limit',async()=>{
 let n=0;
 const chat=async(b,{messages})=>{n++;
  if(n===1)return {message:{tool_calls:[{id:'1',type:'function',function:{name:'web_search',arguments:'{"query":"ai agents"}'}}]},usage:{prompt_tokens:1000,completion_tokens:50},model:'m'};
  assert.equal(messages.at(-1).role,'tool');assert.match(messages.at(-1).content,/Result A/);
  return {message:{content:'final answer'},usage:{prompt_tokens:2000,completion_tokens:100},model:'m'};};
 const tools={schemas:()=>[{type:'function',function:{name:'web_search'}}],run:async(name,args,ctx)=>{ctx.seen.add('https://a.com');return 'Result A'}};
 const r=await runAgent({brain:{model:'m',price:{in:2,out:10}},chat,tools,system:'s',user:'u',toolNames:['web_search']});
 assert.equal(r.content,'final answer');assert.equal(r.steps,2);assert.equal(r.tool_calls,1);assert.deepEqual(r.seen,['https://a.com']);assert.equal(r.cost,costOf({prompt_tokens:3000,completion_tokens:150},{in:2,out:10}));
 const loop=async()=>({message:{tool_calls:[{id:'x',type:'function',function:{name:'web_search',arguments:'{}'}}]},usage:{prompt_tokens:400_000,completion_tokens:0},model:'m'});
 await assert.rejects(runAgent({brain:{model:'m',price:{in:2,out:10}},chat:loop,tools,system:'s',user:'u',toolNames:['web_search'],maxUsd:0.5}),/protect your budget/);
});

test('queue: one job at a time per workspace, several workspaces side by side',async()=>{
 const q=createQueue({concurrency:2}),log=[];let live=0,peak=0;
 const job=(ws,i)=>q.add(ws,async()=>{live++;peak=Math.max(peak,live);log.push(`${ws}${i}+`);await new Promise(r=>setTimeout(r,20));log.push(`${ws}${i}-`);live--});
 await Promise.all([job('a',1),job('a',2),job('b',1)]);
 assert.equal(peak,2);assert.ok(log.indexOf('a1-')<log.indexOf('a2+'),'same workspace waits its turn');
});

test('tools refuse private pages and are only offered when set up',async()=>{
 const t=createTools({env:{AGENT_SEARCH_URL:'http://127.0.0.1:1',AGENT_READ_URL:''},resolve:async()=>[{address:'10.1.1.1',family:4}]});
 assert.deepEqual(t.available(),['web_search']);
 assert.match(await t.run('web_read',{url:'http://x.example'},{seen:new Set(),read:new Set()}),/not available/);
 const t2=createTools({env:{AGENT_READ_URL:'http://127.0.0.1:1'},resolve:async()=>[{address:'10.1.1.1',family:4}]});
 assert.match(await t2.run('web_read',{url:'http://x.example'},{seen:new Set(),read:new Set()}),/Private addresses/);
});

/** A whole studio with a fake AI service, fake SearXNG and fake Firecrawl. */
async function studio(env={},script){
 const dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));
 const ai=[];
 const aiServer=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;const body=JSON.parse(b);ai.push({auth:q.headers.authorization,body});
  const reply=script(body,ai.length);s.writeHead(reply.status||200,{'content-type':'application/json'});s.end(JSON.stringify(reply.json||{model:body.model,choices:[{message:reply.message}],usage:reply.usage||{prompt_tokens:10_000,completion_tokens:1_000}}))});
 const search=http.createServer((q,s)=>{s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({results:[1,2,3].map(n=>({title:'Found '+n,url:'https://news.example/'+n,content:'snippet '+n,publishedDate:'2026-11-0'+n}))}))});
 const reader=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;const {url}=JSON.parse(b);s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({success:true,data:{markdown:'Full text of '+url,metadata:{title:'Page '+url}}}))});
 const [aiUrl,searchUrl,readUrl]=await Promise.all([listen(aiServer),listen(search),listen(reader)]);
 const api=createV1({dataDir:dir,token:'agent-token-abc',fetchImpl:fetch,lookupImpl:publicDns,publishEnv:{AGENT_AI_URL:aiUrl,AGENT_AI_KEY:'studio-secret-key',AGENT_AI_MODELS:'gpt-6.1-sol:2:10',AGENT_SEARCH_URL:searchUrl,AGENT_READ_URL:readUrl,...env}});
 const server=http.createServer((q,s)=>api.handle(q,s,new URL(q.url,'http://localhost')));const base=(await listen(server))+'/api/v1';
 const human=(r,m='GET',d)=>fetch(base+r,{method:m,headers:{'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},body:d===undefined?undefined:JSON.stringify(d)}).then(async x=>({status:x.status,body:await x.json()}));
 return {human,ai,close:async()=>{api.close();for(const x of [server,aiServer,search,reader])x.close();await rm(dir,{recursive:true,force:true})}};
}
const ideaJson=urls=>JSON.stringify({searched:true,ideas:[1,2,3,4,5].map(n=>({title:'Idea '+n,angle:'Angle '+n,hook:'Hook '+n,why_it_works:'Because',format:'carousel',sources:urls.map(u=>({title:'S',url:u}))}))});

test('Lyra answers the Ideas tab herself: deep research with real tools, honest sources, cost logged',async()=>{
 const t=await studio({},(body,n)=>{
  const tools=body.messages.filter(m=>m.role==='tool').length;
  if(tools===0)return {message:{tool_calls:[{id:'s1',type:'function',function:{name:'web_search',arguments:'{"query":"AI agents small agencies 2026"}'}}]}};
  if(tools===1)return {message:{tool_calls:[{id:'r1',type:'function',function:{name:'web_read',arguments:'{"url":"https://news.example/1"}'}}]}};
  // one real source and one the agent never saw: the invented one must be dropped
  return {message:{content:'```json\n'+ideaJson(['https://news.example/1','https://invented.example/fake'])+'\n```'}};
 });
 try{
  const opts=(await t.human('/ideas/options')).body;
  assert.equal(opts.agent.builtin,true);assert.equal(opts.agent.online,true);assert.match(opts.agent.brain,/gpt-6.1-sol/);
  assert.equal(opts.cost.price_known,true);assert.equal(opts.cost.base.source,'estimate');assert.match(opts.cost.perplexity.text,/^\$/);assert.equal(opts.cost.allowance.cap_usd,10);
  const req=(await t.human('/ideas/requests','POST',{mode:'own',prompt:'AI agents for small agencies',perplexity:true,steroid:true})).body;
  const done=await until(async()=>{const r=(await t.human('/ideas/requests/'+req.id)).body;return r.status==='done'||r.status==='failed'?r:null});
  assert.equal(done.status,'done',done.error);assert.equal(done.ideas.length,5);assert.equal(done.searched,true);
  assert.deepEqual(done.ideas[0].sources,[{title:'S',url:'https://news.example/1'}],'only pages the agent really saw');
  assert.equal(t.ai[0].auth,'Bearer studio-secret-key');assert.equal(t.ai[0].body.model,'gpt-6.1-sol');
  assert.match(t.ai[0].body.messages[1].content,/DEEP WEB RESEARCH is ON/);assert.deepEqual(t.ai[0].body.tools.map(x=>x.function.name),['web_search','web_read']);
  const act=(await t.human('/activity')).body;const fin=act.activity.find(a=>a.status==='done');
  assert.equal(fin.agent,'Lyra');assert.equal(fin.cost_usd,costOf({prompt_tokens:30_000,completion_tokens:3_000},{in:2,out:10}));assert.ok(fin.tokens>0);assert.match(fin.brain,/Studio AI/);
  const brainInfo=(await t.human('/ai/brain')).body;assert.equal(brainInfo.studio.spent_this_month_usd,fin.cost_usd);assert.ok(!JSON.stringify(brainInfo).includes('studio-secret-key'),'key never sent to the browser');
 }finally{await t.close()}
});

test('monthly allowance stops studio spending with a clear message',async()=>{
 const t=await studio({AGENT_AI_MONTHLY_USD:'0.001'},()=>({message:{content:ideaJson([])}}));
 try{
  const req=(await t.human('/ideas/requests','POST',{mode:'own',prompt:'Pricing tips'})).body;
  const r=await until(async()=>{const x=(await t.human('/ideas/requests/'+req.id)).body;return x.status==='failed'?x:null});
  assert.match(r.error,/monthly studio AI allowance/);assert.equal(t.ai.length,0,'no AI call was made');
 }finally{await t.close()}
});

test('AI errors reach the creator in plain words and the request can be retried',async()=>{
 const t=await studio({},()=>({status:401,json:{error:{message:'bad key'}}}));
 try{
  const req=(await t.human('/ideas/requests','POST',{mode:'own',prompt:'Pricing tips'})).body;
  const r=await until(async()=>{const x=(await t.human('/ideas/requests/'+req.id)).body;return x.status==='failed'?x:null});
  assert.match(r.error,/refused the key/);assert.match(r.error,/Try again/);
 }finally{await t.close()}
});

test('settings: the studio provides the AI; own keys are off unless the owner switches them on',async()=>{
 const t=await studio({},()=>({message:{content:'OK'},usage:{prompt_tokens:12,completion_tokens:1}}));
 try{
  const g=(await t.human('/ai/brain')).body;assert.equal(g.source,'studio');assert.equal(g.own_keys_allowed,false);assert.deepEqual(g.studio.models,[{id:'gpt-6.1-sol',in:2,out:10}]);assert.deepEqual(g.tools,['web_search','web_read']);
  const own=await t.human('/ai/brain','PUT',{source:'own',provider:'openai',model:'gpt-6.1-sol',key:'sk-mine-123456'});assert.equal(own.status,400);assert.match(own.body.error,/provides the AI/);
  assert.equal((await t.human('/ai/brain','PUT',{source:'off'})).body.source,'off');
  assert.equal((await t.human('/ideas/options')).body.agent.builtin,false);
  assert.equal((await t.human('/ai/brain','PUT',{source:'studio',model:'gpt-6.1-sol'})).body.source,'studio');
  const test1=(await t.human('/ai/test','POST',{})).body;assert.equal(test1.ok,true);assert.equal(test1.reply,'OK');assert.equal(test1.cost_usd,costOf({prompt_tokens:12,completion_tokens:1},{in:2,out:10}));
 }finally{await t.close()}
});

test('own keys, when the owner allows them: stored, never shown, used for that workspace only',async()=>{
 const t=await studio({AGENT_AI_ALLOW_OWN_KEYS:'on'},()=>({message:{content:'OK'}}));
 try{
  const r=(await t.human('/ai/brain','PUT',{source:'own',provider:'custom',url:'https://ai.example/v1',model:'my-model',key:'sk-mine-abcdef1234',price_in:'1',price_out:'4'})).body;
  assert.equal(r.source,'own');assert.equal(r.key_hint,'…1234');assert.ok(!JSON.stringify(r).includes('sk-mine'));assert.deepEqual(r.price,{in:1,out:4});
  const priv=await t.human('/ai/brain','PUT',{source:'own',provider:'custom',url:'https://127.0.0.1/v1',model:'m',key:'sk-mine-abcdef1234'});assert.equal(priv.status,400);
 }finally{await t.close()}
});
