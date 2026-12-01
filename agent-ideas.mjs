/* Lyra, built in: answers the Ideas tab with the dashboard's own agent engine (no outside agent framework).
   Same brief, same checks and same board as before; the difference is that the dashboard does the work itself.
   Honesty rules kept in code: a source is only accepted if the agent actually found or opened that page during the run. */
import {runAgent} from './agent-engine.mjs';
import {costOf,money} from './agent-brain.mjs';
import {toResult} from './agent-output.mjs';

export const BUILTIN_ACTOR='Lyra (built-in)';

// Typical tokens one run uses, measured on the brief's size; replaced by real averages after 3 runs.
const TOKENS={
 base:{in:[2_000,5_000],out:[1_500,3_000]},
 perplexity:{in:[30_000,80_000],out:[1_000,3_000]},
 steroid:{in:[3_000,8_000],out:[2_000,5_000]}
};
const MIN_SAMPLES=3;

function systemPrompt(name,hasTools){
 return [
  `You are ${name}, the research agent inside the GSN Media studio. A creator is waiting on the Ideas tab.`,
  'Follow the brief exactly, including every research and review step it switches on.',
  hasTools?'You have two tools: web_search (search the web) and web_read (open one page and read it). Use them whenever the brief asks for research.':'You have no web tools in this run. Do not claim any research and leave every "sources" list empty.',
  'Never invent statistics, quotes, names or links. A source may only be a page you found with web_search or opened with web_read in this run.',
  'When you are done, reply with ONLY one JSON object, in this shape:',
  '{"searched": true or false, "ideas": [{"title": "", "angle": "", "hook": "", "why_it_works": "", "format": "carousel | reel | single image | thread | story", "sources": [{"title": "", "url": "https://..."}], "review_note": ""}]}',
  'Return exactly 5 ideas. If you cannot finish, reply {"status": "failed", "error": "the reason"}.'
 ].join('\n');
}

export function createBuiltinLyra({brain,tools,queue,ideas,name='Lyra',clock=Date.now,limits={}}){
 const maxUsd=Number(limits.maxUsd)>0?Number(limits.maxUsd):0.5;
 const maxSeconds=Number(limits.maxSeconds)>0?Number(limits.maxSeconds):420;
 const inFlight=new Set();

 async function status(ws){
  const b=await brain.resolveFor(ws);
  return b?{on:true,label:b.label,source:b.source}:{on:false,label:''};
 }

 const span=(k,price)=>[costOf({prompt_tokens:TOKENS[k].in[0],completion_tokens:TOKENS[k].out[0]},price),costOf({prompt_tokens:TOKENS[k].in[1],completion_tokens:TOKENS[k].out[1]},price)];
 /** Cost of a run, before anyone presses the button: measured from real runs when there are enough, otherwise estimated from the price list. */
 async function costs(ws,doneRuns=[]){
  const b=await brain.resolveFor(ws);if(!b)return null;
  if(b.billing==='subscription')return {brain:b.label,source:b.source,subscription:true,price_known:false,price:null,note:'No per-use charge: this runs on your subscription. Each run counts toward your plan\'s usage limits.'};
  const out={brain:b.label,source:b.source,price_known:!!b.price,price:b.price};
  if(b.source==='studio')out.allowance={cap_usd:brain.monthlyCap(),spent_usd:Math.round(await brain.spent(ws)*10000)/10000};
  if(!b.price){out.note='Your provider bills your own account. Add the price per million tokens in Settings to see the cost here.';return out}
  const runs=doneRuns.filter(r=>typeof r.cost_usd==='number');
  const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const plain=runs.filter(r=>!r.perplexity&&!r.steroid).map(r=>r.cost_usd);
  for(const k of ['base','perplexity','steroid']){
   const only=k==='base'?plain:runs.filter(r=>r[k]&&!r[k==='perplexity'?'steroid':'perplexity']).map(r=>r.cost_usd);
   if(only.length>=MIN_SAMPLES&&(k==='base'||plain.length>=MIN_SAMPLES)){const v=k==='base'?avg(plain):Math.max(0,avg(only)-avg(plain));out[k]={usd:Math.round(v*1e5)/1e5,text:money(v),source:'measured',samples:only.length}}
   else{const [lo,hi]=span(k,b.price);out[k]={min_usd:lo,max_usd:hi,text:`${money(lo)} to ${money(hi)}`,source:'estimate'}}
  }
  return out;
 }
 const upper=(c,r)=>{if(!c?.price_known)return 0;const v=x=>x?.usd??x?.max_usd??0;return v(c.base)+(r.perplexity?v(c.perplexity):0)+(r.steroid?v(c.steroid):0)};

 async function work(rec){
  const ws=rec.workspace_id||'main',b=await brain.resolveFor(ws);
  if(!b)return;// AI is off for this workspace: the request waits until it is switched on
  try{await brain.assertBudget(ws,b,upper(await costs(ws),rec))}
  catch(e){try{await ideas.claim(rec.id,ws,BUILTIN_ACTOR);await ideas.finish(rec.id,ws,{status:'failed',error:e.message},BUILTIN_ACTOR,{brain:b.label})}catch{}return}
  let claimed;try{claimed=await ideas.claim(rec.id,ws,BUILTIN_ACTOR)}catch{return}// already taken (409) or deleted
  const brief=ideas.forAgent(claimed),want=claimed.perplexity?['web_search','web_read']:[];
  const toolNames=want.filter(t=>tools.available().includes(t));
  let user=brief.instructions;
  if(claimed.perplexity&&toolNames.length<2)user+=`\nNOTE: the web ${toolNames.length?'page reader':'tools'} ${toolNames.length?'is':'are'} not set up on this server${toolNames.length?'':', so do not research'}. Say so honestly with "searched": false if you could not research.`;
  const t0=clock();let usage={prompt_tokens:0,completion_tokens:0},model=b.model;
  const meta=()=>({seconds:Math.round((clock()-t0)/1000),tokens:usage.prompt_tokens+usage.completion_tokens,cost_usd:costOf(usage,b.price),brain:b.label,model});
  try{
   const run=await runAgent({brain:b,chat:brain.chat,tools,system:systemPrompt(name,toolNames.length>0),user,toolNames,maxUsd,maxSeconds,clock});
   usage=run.usage;model=run.model;
   let result;
   try{result=toResult(run.content,claimed)}
   catch{
    const fix=await brain.chat(b,{messages:[{role:'system',content:systemPrompt(name,false)},{role:'user',content:'Turn this into ONLY the JSON object described, keeping the same ideas and sources:\n\n'+String(run.content).slice(0,20_000)}],maxTokens:4000});
    usage={prompt_tokens:usage.prompt_tokens+fix.usage.prompt_tokens,completion_tokens:usage.completion_tokens+fix.usage.completion_tokens};
    result=toResult(fix.message.content,claimed);
   }
   if(result.ideas){
    // Only pages the agent really saw in this run count as sources.
    const seen=new Set(run.seen);
    for(const i of result.ideas)i.sources=i.sources.filter(s=>seen.has(s.url));
    result.searched=!!claimed.perplexity&&result.ideas.some(i=>i.sources.length);
   }
   await brain.record(ws,b,costOf(usage,b.price));
   await ideas.finish(claimed.id,ws,{...result,model},BUILTIN_ACTOR,meta());
  }catch(e){
   if(e.usage)usage={prompt_tokens:e.usage.prompt_tokens,completion_tokens:e.usage.completion_tokens};
   await brain.record(ws,b,costOf(usage,b.price)).catch(()=>{});
   await ideas.finish(claimed.id,ws,{status:'failed',error:`${String(e.message).slice(0,400)} Press Try again.`},BUILTIN_ACTOR,meta()).catch(()=>{});
  }
 }

 function submit(rec){
  if(inFlight.has(rec.id))return Promise.resolve();
  inFlight.add(rec.id);
  return queue.add(rec.workspace_id||'main',()=>work(rec)).finally(()=>inFlight.delete(rec.id));
 }
 /** After a restart: picks up waiting requests, and closes ones the built-in agent left half-done. */
 async function resume(allRequests){
  for(const r of allRequests){
   if(r.status==='working'&&r.started_at&&clock()-Date.parse(r.started_at)>(maxSeconds+120)*1000)
    await ideas.finish(r.id,r.workspace_id||'main',{status:'failed',error:'The studio restarted before this finished. Press Try again.'},BUILTIN_ACTOR).catch(()=>{});
  }
  for(const r of allRequests.filter(r=>r.status==='pending').sort((a,b)=>a.created_at.localeCompare(b.created_at)))submit(r).catch(()=>{});
 }
 return {status,costs,submit,resume};
}
