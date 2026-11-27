// Outbound-only notifications using the existing Mira Telegram bot.
// Never polls getUpdates, replaces webhooks or reads personal conversations.
import {readFile,writeFile,rename,mkdir,unlink} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export function createHermesDelivery({command='hermes',profile='default',target,stateDir,execFileImpl=promisify(execFile)}){
 if(!/^telegram:-?\d+:\d+$/.test(target||''))throw Error('Supply the owner-verified numeric Telegram chat and topic target. Home/name aliases are not accepted.');
 if(!/^[\w.-]{1,80}$/.test(profile))throw Error('Invalid Hermes profile.');
 return async text=>{
  await mkdir(stateDir,{recursive:true,mode:0o700});const file=path.join(stateDir,'notification-'+randomUUID()+'.txt');
  await writeFile(file,text,{mode:0o600});
  try{let stdout;try{({stdout}=await execFileImpl(command,['-p',profile,'send','--to',target,'--file',file,'--json'],{timeout:60000,maxBuffer:64000,windowsHide:true}));}catch{throw Error('Hermes did not confirm delivery. Inspect Telegram before retrying.');}
   let receipt;try{receipt=JSON.parse(stdout);}catch{throw Error('Hermes returned no structured delivery receipt.');}
   if(receipt.success!==true||receipt.skipped||!receipt.message_id)throw Error('Hermes returned no confirmed Telegram message ID.');
   return {message_id:String(receipt.message_id)};
  }finally{await unlink(file).catch(()=>{});}
 };
}

export function createMiraBridge({gsnUrl,gsnToken,telegramToken,chatId,expectedBotId,publicUrl,stateDir,fetchImpl=fetch,deliver,taskIds}){
 const base=new URL(gsnUrl),pub=new URL(publicUrl);
 if(base.username||base.password||base.protocol!=='https:'&&!(base.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(base.hostname)))throw Error('Use HTTPS or a loopback address for the GSN API without URL credentials.');
 if(!['https:','http:'].includes(pub.protocol)||pub.username||pub.password)throw Error('Use a dashboard URL without credentials.');
 if(!gsnToken||!stateDir||(!deliver&&(!telegramToken||!chatId||!expectedBotId)))throw Error('Configure GSN access, a private receipt directory and an existing Mira delivery transport.');
 if(taskIds!==undefined&&(!Array.isArray(taskIds)||!taskIds.length||taskIds.some(id=>!(/^[a-f0-9-]{36}$/).test(id))))throw Error('Supply valid assignment IDs for a scoped review.');
 const selected=taskIds?new Set(taskIds):null;
 let busy=false,verified=false;
 async function api(route,payload){
  const r=await fetchImpl(new URL('/api/v1/agents/mira'+route,base),{method:payload?'POST':'GET',headers:{Authorization:`Bearer ${gsnToken}`,...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(20000)});
  if(!r.ok){const e=Error(`GSN bridge HTTP ${r.status}`);e.status=r.status;throw e;}return r.json();
 }
 async function telegram(method,payload){
  let r;try{r=await fetchImpl(`https://api.telegram.org/bot${telegramToken}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});}catch{throw Error('Telegram delivery was not confirmed. Inspect the chat before retrying.');}
  const value=await r.json().catch(()=>({}));if(!r.ok||!value.ok)throw Error('Telegram did not confirm this request.');return value.result;
 }
 async function tick(){
  if(busy)return {busy:true};busy=true;
  try{
   if(!verified&&!deliver){const bot=await telegram('getMe',{});if(String(bot.id)!==String(expectedBotId))throw Error('The configured bot is not the expected existing Mira bot.');verified=true;}
   await mkdir(stateDir,{recursive:true,mode:0o700});
   // Persisted receipts are acknowledged before any new send is attempted.
   const {readdir}=await import('node:fs/promises');
   for(const name of await readdir(stateDir)){if(!/^[a-f0-9-]{36}\.json$/.test(name))continue;const receipt=JSON.parse(await readFile(path.join(stateDir,name),'utf8'));if(receipt.acknowledged)continue;await api('/events/'+receipt.id+'/ack',{delivery_id:receipt.delivery_id,claim_id:receipt.claim_id});receipt.acknowledged=true;await writeReceipt(receipt);}
   await api('/heartbeat',{});
   const {events}=await api('/events');let delivered=0;
   for(const event of events){
    if(selected&&!selected.has(event.task_id))continue;
    let claimed;try{claimed=await api('/events/'+event.id+'/claim',{});}catch(e){if(e.status===409)continue;throw e;}
    const link=new URL('/#agents',pub).href;
    const message=`Mira · GSN Media\n${claimed.agent}: ${claimed.title}\n${claimed.state==='completed'?'Assignment completed.':'Your attention is needed: '+claimed.state.replaceAll('_',' ')}\nTask: ${claimed.task_id}\n${link}`;
    const receipt=deliver?await deliver(message):await telegram('sendMessage',{chat_id:chatId,text:message,link_preview_options:{is_disabled:true}});
    if(!/^[\w.:-]{1,160}$/.test(String(receipt.message_id||'')))throw Error('Telegram returned no usable delivery receipt.');
    const record={id:claimed.id,claim_id:claimed.claim_id,delivery_id:String(receipt.message_id),acknowledged:false};
    await writeReceipt(record);await api('/events/'+claimed.id+'/ack',record);record.acknowledged=true;await writeReceipt(record);delivered++;
   }
   return {delivered};
  }finally{busy=false;}
 }
 async function writeReceipt(value){const file=path.join(stateDir,value.id+'.json');await writeFile(file+'.tmp',JSON.stringify(value),{mode:0o600});await rename(file+'.tmp',file);}
 return {tick};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const e=process.env,deliver=e.GSN_MIRA_TRANSPORT==='telegram-api'?undefined:createHermesDelivery({command:e.GSN_HERMES_COMMAND||'hermes',profile:e.GSN_MIRA_PROFILE||'default',target:e.GSN_MIRA_TARGET,stateDir:e.GSN_MIRA_RECEIPT_DIR});
 const bridge=createMiraBridge({gsnUrl:e.GSN_URL||'http://127.0.0.1:4188',gsnToken:e.GSN_AGENT_TOKEN,telegramToken:e.GSN_MIRA_TELEGRAM_TOKEN,chatId:e.GSN_MIRA_CHAT_ID,expectedBotId:e.GSN_MIRA_BOT_ID,publicUrl:e.GSN_PUBLIC_URL,stateDir:e.GSN_MIRA_RECEIPT_DIR,deliver,...(e.GSN_MIRA_TASK_IDS?{taskIds:e.GSN_MIRA_TASK_IDS.split(',')}: {})});
 const once=process.argv.includes('--once');let stop=false;for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stop=true;});
 do{try{console.log(JSON.stringify({at:new Date().toISOString(),...await bridge.tick()}));}catch(e){console.error(e.message);if(once)process.exitCode=1;}if(!once&&!stop)await new Promise(r=>setTimeout(r,3000));}while(!once&&!stop);
}
