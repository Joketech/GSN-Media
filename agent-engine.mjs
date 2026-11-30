/* The agent engine: the dashboard's own agents, no outside agent framework needed.
   An agent gets a job, thinks with the workspace's brain, uses tools (web search, read a page),
   and returns its answer. Every run is limited in steps, time and money, and is logged
   (agent, task, model, seconds, tokens, cost) so the Agents page shows real work.

   Tools:
   - web_search: the studio's own SearXNG (AGENT_SEARCH_URL), free and self-hosted.
   - web_read:   the studio's own Firecrawl (AGENT_READ_URL), free and self-hosted.
   Both refuse private network addresses. */
import {assertPublicUrl,costOf} from './agent-brain.mjs';

const clip=(s,n)=>{s=String(s??'');return s.length>n?s.slice(0,n)+'\n…(cut to fit)':s};

export function createTools({env=process.env,fetchImpl=fetch,resolve}={}){
 const searchUrl=()=>String(env.AGENT_SEARCH_URL||'').replace(/\/$/,'');
 const readUrl=()=>String(env.AGENT_READ_URL||'').replace(/\/$/,'');
 const defs={
  web_search:{
   available:()=>!!searchUrl(),
   schema:{type:'function',function:{name:'web_search',description:'Search the web. Returns up to 8 results with title, url, snippet and date when known. Use several different queries for real research.',parameters:{type:'object',properties:{query:{type:'string',description:'What to search for. Add the year or "latest" for current events.'}},required:['query']}}},
   async run({query},ctx){
    const q=String(query||'').trim().slice(0,300);if(!q)return 'Give a search query.';
    const r=await fetchImpl(`${searchUrl()}/search?format=json&q=${encodeURIComponent(q)}`,{signal:AbortSignal.timeout(20_000)});
    if(!r.ok)return `Search failed (HTTP ${r.status}).`;
    const data=await r.json().catch(()=>({}));
    const results=(data.results||[]).filter(x=>/^https?:\/\//.test(x.url||'')).slice(0,8).map(x=>({title:clip(x.title,200),url:x.url,snippet:clip(x.content,400),date:x.publishedDate||null}));
    for(const x of results)ctx.seen.add(x.url);
    return results.length?JSON.stringify(results):'No results. Try different words.';
   }
  },
  web_read:{
   available:()=>!!readUrl(),
   schema:{type:'function',function:{name:'web_read',description:'Open one web page and read its main text (as markdown). Use it on the most useful search results before relying on them.',parameters:{type:'object',properties:{url:{type:'string',description:'Full http(s) address of the page.'}},required:['url']}}},
   async run({url},ctx){
    let u;try{u=await assertPublicUrl(String(url||''),{resolve})}catch(e){return `Cannot open that address: ${e.message}`}
    const r=await fetchImpl(`${readUrl()}/v2/scrape`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url:u.toString(),formats:['markdown'],onlyMainContent:true,timeout:45_000}),signal:AbortSignal.timeout(60_000)});
    const data=await r.json().catch(()=>({}));
    if(!r.ok||!data.success)return `Could not read that page (${data.error||'HTTP '+r.status}).`;
    ctx.read.add(u.toString());ctx.seen.add(u.toString());
    const title=data.data?.metadata?.title||'';
    return `TITLE: ${clip(title,200)}\nURL: ${u}\n\n${clip(data.data?.markdown,12_000)}`;
   }
  }
 };
 return {
  available:()=>Object.entries(defs).filter(([,d])=>d.available()).map(([k])=>k),
  schemas:names=>names.filter(n=>defs[n]?.available()).map(n=>defs[n].schema),
  async run(name,args,ctx){const d=defs[name];if(!d||!d.available())return `Tool ${name} is not available.`;try{return await d.run(args||{},ctx)}catch(e){return `Tool ${name} failed: ${e.message}`}}
 };
}

/* Plain-text tool use, for AI services without built-in tool calling (the subscription bridge).
   The agent writes <tool>{"name":"web_search","arguments":{"query":"…"}}</tool>; the engine runs it and replies with the result. */
export function textToolGuide(schemas){
 if(!schemas.length)return '';
 return ['','TOOLS. You can use these tools:',
  ...schemas.map(s=>`- ${s.function.name}: ${s.function.description} Arguments: ${JSON.stringify(s.function.parameters.properties)}`),
  'To use a tool, reply with ONLY one or more lines like this and nothing else:',
  '<tool>{"name": "web_search", "arguments": {"query": "your search"}}</tool>',
  'You will get each result back in a <tool_result> block. Use tools as many times as you need, then give your final answer without any <tool> line.'].join('\n');
}
export function parseTextTools(content){
 const calls=[];const re=/<tool>\s*([\s\S]*?)\s*<\/tool>/g;let m,i=0;
 while((m=re.exec(String(content||'')))){try{const j=JSON.parse(m[1]);if(j&&typeof j.name==='string')calls.push({id:'t'+(i++),type:'function',function:{name:j.name,arguments:JSON.stringify(j.arguments||{})}})}catch{}}
 return calls;
}

/** Runs one agent job: think → use tools → think … → answer, within limits. */
export async function runAgent({brain,chat,tools,system,user,toolNames=[],maxSteps=14,maxSeconds=420,maxUsd=0.5,clock=Date.now}){
 const t0=clock(),usage={prompt_tokens:0,completion_tokens:0},ctx={seen:new Set(),read:new Set()};
 const schemas=tools.schemas(toolNames),textMode=brain.toolMode==='text';
 const messages=[{role:'system',content:system+(textMode?textToolGuide(schemas):'')},{role:'user',content:user}];
 let calls=0,model=brain.model;
 for(let step=0;step<maxSteps;step++){
  const left=maxSeconds*1000-(clock()-t0);
  if(left<5000)throw Object.assign(new Error(`The agent ran out of time (${maxSeconds} seconds).`),{usage,model});
  const lastChance=step===maxSteps-1;
  const r=await chat(brain,{messages:lastChance?[...messages,{role:'user',content:'Stop using tools now and give your final answer.'}]:messages,tools:lastChance?[]:schemas,timeoutMs:Math.min(left,150_000)});
  usage.prompt_tokens+=r.usage.prompt_tokens;usage.completion_tokens+=r.usage.completion_tokens;model=r.model||model;
  const spent=costOf(usage,brain.price);
  if(spent!==null&&spent>maxUsd)throw Object.assign(new Error(`Stopped to protect your budget: this run reached ${spent.toFixed(3)} dollars (limit ${maxUsd}).`),{usage,model});
  const msg=r.message,toolCalls=textMode?(lastChance?[]:parseTextTools(msg.content)):Array.isArray(msg.tool_calls)?msg.tool_calls:[];
  if(!toolCalls.length)return {content:String(msg.content||''),usage,model,cost:costOf(usage,brain.price),seconds:Math.round((clock()-t0)/1000),steps:step+1,tool_calls:calls,seen:[...ctx.seen],read:[...ctx.read]};
  messages.push(textMode?{role:'assistant',content:String(msg.content||'')}:{role:'assistant',content:msg.content||null,tool_calls:toolCalls});
  const results=[];
  for(const c of toolCalls.slice(0,6)){
   calls++;let args={};try{args=JSON.parse(c.function?.arguments||'{}')}catch{}
   const out=toolNames.includes(c.function?.name)?await tools.run(c.function.name,args,ctx):`Tool ${c.function?.name} is not allowed for this job.`;
   results.push([c,clip(out,14_000)]);
  }
  for(const c of toolCalls.slice(6))results.push([c,'Skipped: at most 6 tool calls per step.']);
  if(textMode)messages.push({role:'user',content:results.map(([c,out])=>`<tool_result name="${c.function?.name}">\n${out}\n</tool_result>`).join('\n\n')});
  else for(const [c,out] of results)messages.push({role:'tool',tool_call_id:c.id,content:out});
 }
 throw Object.assign(new Error('The agent used every step without finishing.'),{usage,model});
}

/** Fair job queue: a few jobs at once for the whole server, one at a time per workspace, oldest first. */
export function createQueue({concurrency=2}={}){
 const waiting=[],running=new Map();let active=0;
 function pump(){
  for(let i=0;i<waiting.length&&active<concurrency;){
   const job=waiting[i];
   if(running.get(job.ws)){i++;continue}
   waiting.splice(i,1);active++;running.set(job.ws,true);
   Promise.resolve().then(job.fn).then(job.resolve,job.reject).finally(()=>{active--;running.delete(job.ws);pump()});
  }
 }
 return {
  add(ws,fn){return new Promise((resolve,reject)=>{waiting.push({ws,fn,resolve,reject});pump()})},
  size:()=>({waiting:waiting.length,running:active})
 };
}
