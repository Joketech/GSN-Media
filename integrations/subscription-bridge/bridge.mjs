/* Subscription bridge: lets the dashboard's built-in agents run on the owner's own ChatGPT and Claude
   subscriptions during IN-HOUSE testing, through the official command-line tools:
     claude/<model>  →  Claude Code   (claude -p, every tool switched off: it can only write text)
     codex/<model>   →  Codex         (codex exec, read-only sandbox, run as the locked-down gsnai user)
   It answers the same /v1/chat/completions requests an AI API would, so the dashboard needs no special code,
   and going public later is a settings change (a paid API key), not a rebuild.

   Personal plans are for the owner's own use: keep this in-house. Use a paid API key when other people use the studio.

   Settings (environment, e.g. /etc/gsn-ai-bridge.env):
     BRIDGE_KEY               required; the dashboard sends it as its AI key
     BRIDGE_HOSTS             addresses to listen on        default 127.0.0.1   (add 172.17.0.1 for Docker)
     BRIDGE_PORT              default 8750
     BRIDGE_MODELS            listed at /v1/models          default claude/sonnet,claude/opus,codex/gpt-6.1-sol
     BRIDGE_TIMEOUT_SECONDS   longest one answer may take   default 180
     BRIDGE_CONCURRENCY       answers at once per tool      default 1 (plans have usage limits)
     CLAUDE_BIN, CODEX_BIN    paths to the tools           default claude, codex
     CLAUDE_CODE_OAUTH_TOKEN  from `claude setup-token` (Claude sign-in for scripts)
   Prompts and answers are never logged. */
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const MAX_BODY=4*1024*1024;
const same=(a,b)=>{const h=x=>createHash('sha256').update(String(x)).digest();return timingSafeEqual(h(a),h(b))};
const json=(res,code,v)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(v))};
const fail=(res,code,message)=>json(res,code,{error:{message,type:'bridge_error',code}});
const text=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>typeof p==='string'?p:p?.text||'').join(''):String(c??'');

/** One prompt from a chat: system text apart, the rest as a short transcript. */
export function toPrompt(messages){
 const system=messages.filter(m=>m.role==='system').map(m=>text(m.content)).join('\n\n');
 const turns=messages.filter(m=>m.role!=='system');
 if(turns.length===1&&turns[0].role==='user')return {system,prompt:text(turns[0].content)};
 const label={user:'USER',assistant:'ASSISTANT',tool:'TOOL RESULT'};
 const body=turns.map(m=>`[${label[m.role]||m.role.toUpperCase()}]\n${text(m.content)}`).join('\n\n');
 return {system,prompt:`Here is the conversation so far.\n\n${body}\n\nWrite only the ASSISTANT's next reply.`};
}

/** Turns a tool's failure text into a plain reason and the right status code. */
export function classify(raw,tool){
 const t=String(raw||'').slice(-2000);
 if(/usage limit|rate limit|limit reached|too many requests|quota|429/i.test(t))return {code:429,message:`Your ${tool} plan's usage limit is reached for now. It resets after a while; try again later or switch model in Settings.`};
 if(/not logged in|log ?in|sign ?in|unauthori[sz]ed|authenticat|expired|invalid.*token|401/i.test(t))return {code:503,message:`The bridge's ${tool} sign-in is missing or expired. Sign in again on the server (docs: integrations/subscription-bridge/README.md).`};
 if(/model.*(not found|not exist|unknown|invalid|not supported)|unknown model/i.test(t))return {code:404,message:`${tool} does not know that model. Check the model name in BRIDGE_MODELS and AGENT_AI_MODELS.`};
 return {code:502,message:`${tool} could not answer: ${t.replace(/\s+/g,' ').trim().slice(-300)||'no details'}`};
}

function run(bin,args,{input,cwd,env,timeoutMs,spawnImpl=spawn}){
 return new Promise(resolve=>{
  let out='',err='',done=false,timedOut=false;
  const p=spawnImpl(bin,args,{cwd,env,stdio:['pipe','pipe','pipe']});
  const timer=setTimeout(()=>{timedOut=true;p.kill('SIGTERM');setTimeout(()=>p.kill('SIGKILL'),5000).unref()},timeoutMs);
  p.stdout.on('data',d=>{if(out.length<20_000_000)out+=d});
  p.stderr.on('data',d=>{if(err.length<200_000)err+=d});
  p.on('error',e=>{if(done)return;done=true;clearTimeout(timer);resolve({code:-1,out,err:e.code==='ENOENT'?`${bin} is not installed or not on PATH.`:e.message,timedOut})});
  p.on('close',code=>{if(done)return;done=true;clearTimeout(timer);resolve({code,out,err,timedOut})});
  p.stdin.on('error',()=>{});p.stdin.end(input);
 });
}

export function createBridge({env=process.env,spawnImpl=spawn,log=()=>{}}={}){
 if(!env.BRIDGE_KEY||String(env.BRIDGE_KEY).length<16)throw new Error('Set BRIDGE_KEY (at least 16 characters).');
 const timeoutMs=Math.max(20,Number(env.BRIDGE_TIMEOUT_SECONDS)||180)*1000;
 const limit=Math.max(1,Math.min(4,Number(env.BRIDGE_CONCURRENCY)||1));
 const models=String(env.BRIDGE_MODELS||'claude/sonnet,claude/opus,codex/gpt-6.1-sol').split(',').map(s=>s.trim()).filter(Boolean);
 // Only what the tools need: no bridge key, no other secrets from this process.
 const childEnv=()=>{const e={};for(const k of ['PATH','HOME','LANG','LC_ALL','TERM','CLAUDE_CODE_OAUTH_TOKEN','CODEX_HOME','XDG_CONFIG_HOME','HTTPS_PROXY','HTTP_PROXY','NO_PROXY'])if(env[k])e[k]=env[k];e.NO_COLOR='1';return e};
 const slots={claude:{busy:0,wait:[]},codex:{busy:0,wait:[]}};
 const acquire=k=>new Promise(r=>{const s=slots[k];if(s.busy<limit){s.busy++;r()}else s.wait.push(r)});
 const release=k=>{const s=slots[k];const next=s.wait.shift();if(next)next();else s.busy--};

 async function claude(model,{system,prompt}){
  const args=['-p','--output-format','json','--tools','','--disallowedTools','mcp__*','--strict-mcp-config','--safe-mode','--permission-mode','dontAsk','--no-session-persistence','--model',model,'--system-prompt',system||'You are a helpful assistant.'];
  const dir=await mkdtemp(path.join(tmpdir(),'gsn-claude-'));
  try{
   const r=await run(env.CLAUDE_BIN||'claude',args,{input:prompt,cwd:dir,env:childEnv(),timeoutMs,spawnImpl});
   if(r.timedOut)return {error:{code:504,message:`Claude took longer than ${timeoutMs/1000} seconds.`}};
   let j=null;try{j=JSON.parse(r.out.trim().split('\n').filter(Boolean).at(-1))}catch{}
   if(!j||r.code!==0||j.is_error)return {error:classify(`${j?.result||''} ${r.err} ${r.out.slice(-500)}`,'Claude')};
   const u=j.usage||{};
   return {content:String(j.result||''),usage:{prompt_tokens:(u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0),completion_tokens:u.output_tokens||0}};
  }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{})}
 }
 async function codex(model,{system,prompt}){
  const dir=await mkdtemp(path.join(tmpdir(),'gsn-codex-')),outFile=path.join(dir,'answer.txt');
  const args=['exec','--skip-git-repo-check','--ephemeral','--sandbox','read-only','--json','-m',model,'-o',outFile,'-'];
  const input=(system?`INSTRUCTIONS (follow them exactly; you only write text, never run commands or read files):\n${system}\n\n`:'')+prompt;
  try{
   const r=await run(env.CODEX_BIN||'codex',args,{input,cwd:dir,env:childEnv(),timeoutMs,spawnImpl});
   if(r.timedOut)return {error:{code:504,message:`Codex took longer than ${timeoutMs/1000} seconds.`}};
   const answer=await readFile(outFile,'utf8').catch(()=>'');
   if(r.code!==0||!answer.trim()){
    const events=r.out.split('\n').map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
    const why=events.filter(e=>e.type==='error'||e.type==='turn.failed').map(e=>e.message||e.error?.message||JSON.stringify(e.error||'')).join(' ');
    return {error:classify(`${why} ${r.err}`,'Codex')};
   }
   let pt=0,ct=0;
   for(const l of r.out.split('\n')){try{const e=JSON.parse(l);if(e.type==='turn.completed'&&e.usage){pt+=(e.usage.input_tokens||0)+(e.usage.cached_input_tokens||0);ct+=e.usage.output_tokens||0}}catch{}}
   return {content:answer.trim(),usage:{prompt_tokens:pt,completion_tokens:ct}};
  }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{})}
 }

 async function handle(req,res){
  const url=new URL(req.url,'http://bridge');
  if(url.pathname==='/health'&&req.method==='GET')return json(res,200,{ok:true,models});
  const key=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if(!key||!same(key,env.BRIDGE_KEY))return fail(res,401,'Wrong or missing bridge key.');
  if(url.pathname.replace(/\/$/,'')==='/v1/models'&&req.method==='GET')return json(res,200,{object:'list',data:models.map(id=>({id,object:'model',owned_by:'subscription'}))});
  if(url.pathname!=='/v1/chat/completions'||req.method!=='POST')return fail(res,404,'Unknown route.');
  let raw='';for await(const c of req){raw+=c;if(raw.length>MAX_BODY)return fail(res,413,'Request too large.')}
  let body;try{body=JSON.parse(raw)}catch{return fail(res,400,'Send JSON.')}
  const m=String(body.model||'').match(/^(claude|codex)\/([A-Za-z0-9._:-]{1,80})$/);
  if(!m)return fail(res,404,`Unknown model "${String(body.model||'').slice(0,80)}". Use claude/<model> or codex/<model>.`);
  if(!Array.isArray(body.messages)||!body.messages.length)return fail(res,400,'messages is required.');
  const [,tool,model]=m,t0=Date.now();
  await acquire(tool);
  let r;try{r=await (tool==='claude'?claude:codex)(model,toPrompt(body.messages))}catch(e){r={error:{code:500,message:e.message}}}finally{release(tool)}
  const seconds=Math.round((Date.now()-t0)/100)/10;
  if(r.error){log({event:'error',model:body.model,seconds,code:r.error.code});return fail(res,r.error.code,r.error.message)}
  log({event:'answered',model:body.model,seconds,prompt_tokens:r.usage.prompt_tokens,completion_tokens:r.usage.completion_tokens});
  json(res,200,{id:'bridge-'+randomUUID(),object:'chat.completion',created:Math.floor(Date.now()/1000),model:body.model,
   choices:[{index:0,message:{role:'assistant',content:r.content},finish_reason:'stop'}],
   usage:{...r.usage,total_tokens:r.usage.prompt_tokens+r.usage.completion_tokens}});
 }
 return {handle,models};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const log=o=>console.log(JSON.stringify({at:new Date().toISOString(),...o}));
 const bridge=createBridge({log});
 const port=Number(process.env.BRIDGE_PORT)||8750;
 const hosts=String(process.env.BRIDGE_HOSTS||'127.0.0.1').split(',').map(s=>s.trim()).filter(Boolean);
 // Docker's address may not exist yet right after a reboot, so each address keeps retrying until it is up.
 const listen=h=>{const s=http.createServer((q,r)=>bridge.handle(q,r).catch(e=>{try{fail(r,500,e.message)}catch{}}));
  s.on('error',e=>{log({event:'listen_retry',host:h,reason:e.code});setTimeout(()=>listen(h),10_000)});
  s.listen(port,h,()=>log({event:'listening',host:h,port,models:bridge.models}))};
 hosts.forEach(listen);
}
