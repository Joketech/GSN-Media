/* The agents' brain: one connector for any AI service that speaks the OpenAI chat format
   (OpenAI, OpenRouter, Google Gemini, Groq, DeepSeek, or a model you host yourself).

   Two sources, chosen per workspace in Settings:
   - "studio": the owner's AI, set in the server's .env. Every studio model MUST have a price,
     so the dashboard can show what a run costs before anyone presses a button. Each workspace
     has a monthly spending cap.
   - "own": the workspace pastes its own key. Their provider bills them directly. The key is
     stored on the server, never sent back to a browser, and only its last 4 characters are shown.

   Prices are US dollars per 1 million tokens (input and output), as the providers publish them. */
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';

export const PROVIDERS={
 openai:{label:'OpenAI',url:'https://api.openai.com/v1'},
 openrouter:{label:'OpenRouter (many models, one key)',url:'https://openrouter.ai/api/v1'},
 gemini:{label:'Google Gemini',url:'https://generativelanguage.googleapis.com/v1beta/openai'},
 groq:{label:'Groq',url:'https://api.groq.com/openai/v1'},
 deepseek:{label:'DeepSeek',url:'https://api.deepseek.com/v1'},
 custom:{label:'Other (OpenAI-compatible address)',url:''}
};

/** "gpt-6.1-sol:2:10, gpt-6-luna:0.10:0.50" → [{id,in,out}]. Entries without both prices are left out on purpose. */
export function parseModels(text){
 const out=[];
 for(const part of String(text||'').split(',')){
  const [id,inp,outp]=part.trim().split(':').map(s=>s?.trim());
  const pin=Number(inp),pout=Number(outp);
  if(!id||!/^[A-Za-z0-9._/:-]{1,120}$/.test(id))continue;
  if(!(inp&&outp&&Number.isFinite(pin)&&Number.isFinite(pout)&&pin>=0&&pout>=0))continue;
  if(!out.some(m=>m.id===id))out.push({id,in:pin,out:pout});
 }
 return out;
}

/** Dollars for a run: tokens × price per million. */
export function costOf(usage,price){
 if(!price||!usage)return null;
 const c=(usage.prompt_tokens||0)/1e6*price.in+(usage.completion_tokens||0)/1e6*price.out;
 return Math.round(c*1e6)/1e6;
}

/** Plain-words money: $0.0042 → "$0.004", $0.15 → "$0.15", $0 → "$0". */
export function money(usd){
 if(usd===null||usd===undefined||!Number.isFinite(usd))return 'unknown';
 if(usd===0)return '$0';
 if(usd<0.01)return '$'+Number(usd.toPrecision(1));
 return '$'+usd.toFixed(2);
}

function privateV4(ip){
 const n=ip.split('.').reduce((a,b)=>a*256+Number(b),0);
 const nets=[['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',4],['240.0.0.0',4]];
 return nets.some(([base,bits])=>{const b=base.split('.').reduce((a,x)=>a*256+Number(x),0),mask=bits===0?0:(0xffffffff<<(32-bits))>>>0;return ((n&mask)>>>0)===((b&mask)>>>0)});
}
function privateIp(ip){
 if(isIP(ip)===4)return privateV4(ip);
 const v=ip.toLowerCase();
 if(v.startsWith('::ffff:'))return privateV4(v.slice(7));
 return v==='::'||v==='::1'||v.startsWith('fc')||v.startsWith('fd')||v.startsWith('fe8')||v.startsWith('fe9')||v.startsWith('fea')||v.startsWith('feb')||v.startsWith('ff');
}
/** Refuses addresses inside the server's own network, so a pasted URL can never reach private services. */
export async function assertPublicUrl(raw,{resolve=lookup}={}){
 let u;try{u=new URL(raw)}catch{throw new Error('That is not a valid web address.')}
 if(u.protocol!=='https:'&&u.protocol!=='http:')throw new Error('Only http and https addresses are allowed.');
 if(u.username||u.password)throw new Error('Addresses with a username or password are not allowed.');
 const host=u.hostname.replace(/^\[|\]$/g,'');
 if(!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal'))throw new Error('Private addresses are not allowed.');
 const ips=isIP(host)?[host]:(await resolve(host,{all:true})).map(a=>a.address);
 if(!ips.length||ips.some(privateIp))throw new Error('Private addresses are not allowed.');
 return u;
}

export function createBrain({env=process.env,fetchImpl=fetch,load,save,clock=Date.now,resolve}={}){
 const studioUrl=()=>String(env.AGENT_AI_URL||PROVIDERS[env.AGENT_AI_PROVIDER]?.url||PROVIDERS.openai.url).replace(/\/$/,'');
 const studioModels=()=>parseModels(env.AGENT_AI_MODELS);
 const studioReady=()=>!!env.AGENT_AI_KEY&&studioModels().length>0;
 // In-house testing runs on the owner's ChatGPT/Claude subscriptions through the subscription bridge:
 // no per-use charge (prices 0), counts toward the plan's usage limits. "api" = paid per use (the public launch).
 const billing=()=>String(env.AGENT_AI_BILLING||'').toLowerCase()==='subscription'?'subscription':'api';
 // "text": the service has no built-in tool calling (the command-line bridge), so agents use tools through plain text.
 const toolMode=()=>String(env.AGENT_AI_TOOL_MODE||'').toLowerCase()==='text'?'text':'native';
 // Owner's choice (Nov 2026): the studio provides the AI. Own keys stay off unless AGENT_AI_ALLOW_OWN_KEYS=on.
 const ownAllowed=()=>String(env.AGENT_AI_ALLOW_OWN_KEYS||'').toLowerCase()==='on';
 const monthlyCap=()=>{const v=Number(env.AGENT_AI_MONTHLY_USD);return Number.isFinite(v)&&v>=0?v:10};
 const settingsId=ws=>'ai-brain-'+String(ws).replace(/[^A-Za-z0-9_-]/g,'_');
 const spendId=(ws,month)=>`ai-spend-${String(ws).replace(/[^A-Za-z0-9_-]/g,'_')}-${month}`;
 const month=()=>new Date(clock()).toISOString().slice(0,7);

 async function settings(ws){
  try{const r=await load(settingsId(ws));if(r.record_type==='ai_brain')return r}catch{}
  return {record_type:'ai_brain',source:studioReady()?'studio':'off',provider:'openai',model:'',url:'',key:'',price_in:null,price_out:null};
 }
 async function spent(ws){try{return (await load(spendId(ws,month()))).usd||0}catch{return 0}}

 /** What the browser may see: never the key itself. */
 async function describe(ws){
  const s=await settings(ws),sm=studioModels();
  return {
   source:s.source,provider:s.provider,model:s.model,url:s.provider==='custom'?s.url:'',
   has_key:!!s.key,key_hint:s.key?'…'+s.key.slice(-4):'',
   price:s.source==='own'&&s.price_in!==null&&s.price_out!==null?{in:s.price_in,out:s.price_out}:null,
   studio:{available:studioReady(),billing:billing(),models:sm,monthly_cap_usd:monthlyCap(),spent_this_month_usd:Math.round(await spent(ws)*10000)/10000},
   own_keys_allowed:ownAllowed(),
   providers:Object.entries(PROVIDERS).map(([id,p])=>({id,label:p.label}))
  };
 }

 /** Saves a workspace's choice. A new key replaces the old one; an empty key keeps it. */
 async function update(ws,p,actor){
  const s=await settings(ws),next={...s};
  if(!['studio','own','off'].includes(p.source))throw new Error('source must be studio, own or off.');
  next.source=p.source;
  if(p.source==='studio'){
   if(!studioReady())throw new Error('The studio AI is not set up on this server yet. Choose "Your own key" or ask the owner.');
   const m=studioModels().find(x=>x.id===p.model)||studioModels()[0];next.model=m.id;
  }
  if(p.source==='own'){
   if(!ownAllowed())throw new Error('This studio provides the AI for you, so your own key is not needed.');
   if(!PROVIDERS[p.provider])throw new Error('Choose a provider from the list.');
   next.provider=p.provider;
   if(typeof p.model!=='string'||!/^[A-Za-z0-9._/:-]{1,120}$/.test(p.model.trim()))throw new Error('Type the model name exactly as your provider writes it, e.g. gpt-6.1-sol.');
   next.model=p.model.trim();
   if(p.provider==='custom'){
    if(typeof p.url!=='string')throw new Error('Type your provider address.');
    const u=await assertPublicUrl(p.url.trim(),{resolve});if(u.protocol!=='https:')throw new Error('Use an https address for your own provider.');
    next.url=u.toString().replace(/\/$/,'');
   }else next.url='';
   if(typeof p.key==='string'&&p.key.trim()){
    const k=p.key.trim();if(k.length<8||k.length>400||/\s/.test(k))throw new Error('That key does not look right. Paste it again without spaces.');
    next.key=k;
   }
   if(!next.key)throw new Error('Paste your API key.');
   const pin=p.price_in===''||p.price_in===null||p.price_in===undefined?null:Number(p.price_in),pout=p.price_out===''||p.price_out===null||p.price_out===undefined?null:Number(p.price_out);
   if((pin!==null&&!(pin>=0&&pin<10000))||(pout!==null&&!(pout>=0&&pout<10000)))throw new Error('Prices are dollars per 1 million tokens, e.g. 2 and 10.');
   next.price_in=pin;next.price_out=pout;
  }
  next.updated_at=new Date(clock()).toISOString();next.updated_by=actor||'';
  await save(settingsId(ws),{...next,record_type:'ai_brain',workspace_id:ws});
  return describe(ws);
 }

 /** The brain a workspace will use right now, or null when it is off / not set up. */
 async function resolveFor(ws){
  const s=await settings(ws);
  if(s.source==='studio'&&studioReady()){
   const m=studioModels().find(x=>x.id===s.model)||studioModels()[0];
   return {source:'studio',url:studioUrl(),key:env.AGENT_AI_KEY,model:m.id,price:{in:m.in,out:m.out},billing:billing(),toolMode:toolMode(),label:`${billing()==='subscription'?'Your subscription':'Studio AI'} · ${m.id}`};
  }
  if(s.source==='own'&&s.key&&s.model&&ownAllowed()){
   const url=s.provider==='custom'?s.url:PROVIDERS[s.provider]?.url;if(!url)return null;
   const price=s.price_in!==null&&s.price_out!==null?{in:s.price_in,out:s.price_out}:null;
   return {source:'own',url,key:s.key,model:s.model,price,billing:'api',toolMode:'native',label:`Your own key · ${s.model}`,checkUrl:s.provider==='custom'};
  }
  return null;
 }

 /** Stops studio spending at the workspace's monthly cap. Own keys are never capped here. */
 async function assertBudget(ws,brain,estimateUsd=0){
  if(brain.source!=='studio')return;
  const used=await spent(ws),cap=monthlyCap();
  if(used+estimateUsd>cap)throw new Error(`This workspace has used ${money(used)} of its ${money(cap)} monthly studio AI allowance. It resets on the 1st, or add your own key in Settings.`);
 }
 async function record(ws,brain,usd){
  if(brain.source!=='studio'||!usd)return;
  const id=spendId(ws,month());let r={usd:0};try{r=await load(id)}catch{}
  await save(id,{record_type:'ai_spend',workspace_id:ws,month:month(),usd:Math.round(((r.usd||0)+usd)*1e6)/1e6,updated_at:new Date(clock()).toISOString()});
 }

 /** One chat call. Retries once on rate limits and server errors. */
 async function chat(brain,{messages,tools,maxTokens=4000,timeoutMs=120_000}){
  if(brain.checkUrl)await assertPublicUrl(brain.url,{resolve});
  const payload={model:brain.model,messages,max_completion_tokens:maxTokens};
  if(tools?.length&&brain.toolMode!=='text'){payload.tools=tools;payload.tool_choice='auto'}
  for(let attempt=0;;attempt++){
   const r=await fetchImpl(brain.url+'/chat/completions',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${brain.key}`},body:JSON.stringify(payload),signal:AbortSignal.timeout(timeoutMs)});
   const data=await r.json().catch(()=>({}));
   if(r.ok){
    const msg=data?.choices?.[0]?.message;if(!msg)throw new Error('The AI service sent an empty answer.');
    return {message:msg,usage:{prompt_tokens:data.usage?.prompt_tokens||0,completion_tokens:data.usage?.completion_tokens||0},model:String(data.model||brain.model).slice(0,80)};
   }
   if(attempt===0&&(r.status===429||r.status>=500)){await new Promise(x=>setTimeout(x,2000));continue}
   const why=String(data?.error?.message||'').slice(0,200);
   if(r.status===401||r.status===403)throw new Error(`The AI service refused the key (HTTP ${r.status}). Check the key in Settings.`);
   if(r.status===404)throw new Error(`The AI service does not know the model "${brain.model}". Check the model name in Settings.${why?' '+why:''}`);
   if(r.status===429)throw new Error(`The AI service says it is too busy or your plan's limit is reached (HTTP 429).${why?' '+why:''}`);
   throw new Error(`The AI service answered HTTP ${r.status}.${why?' '+why:''}`);
  }
 }

 return {describe,update,resolveFor,assertBudget,record,chat,studioReady,monthlyCap,spent,billing};
}
