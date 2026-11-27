import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {createV1} from '../v1-api.mjs';
import {createAgentTasks} from '../agent-tasks.mjs';
import {createNativeWorkers} from '../native-workers.mjs';
import {createMiraBridge,createHermesDelivery} from '../integrations/hermes/mira-bridge.mjs';

async function setup({env={},upstreamFetch}={}){
 const directory=await mkdtemp(path.join(process.cwd(),'.gsn-test-')),token=randomBytes(24).toString('hex'),upstream=[];
 const api=createV1({dataDir:directory,token,publishEnv:env,fetchImpl:async(u,o)=>{upstream.push(String(u));if(upstreamFetch)return upstreamFetch(u,o);throw Error('No upstream configured in this test.');}});
 const server=http.createServer((q,s)=>api.handle(q,s,new URL(q.url,'http://localhost')));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 async function call(route,body,agent=false,key){const r=await fetch(base+'/api/v1'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(agent?{Authorization:'Bearer '+token}:{Origin:base}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};}
 return {api,call,upstream,base,directory,async close(){api.close();await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true});}};
}

test('real native assignments create editable designs, animated assets and review-only schedules',async()=>{
 const s=await setup();try{
  const assign=async(agent,input)=>{const a=await s.call('/agents/tasks',{agent,title:'Local acceptance '+agent,input},false,randomUUID());assert.equal(a.status,202);await s.api.agentTasks.tick();const t=await s.call('/agents/tasks/'+a.data.id);assert.equal(t.data.state,'completed',t.data.message);return t.data;};
  const copy=await assign('Seline',{headline:'Plan your next campaign',facts:'GSN Media creates editable social posts.\nEvery post needs owner approval.',cta:'Review the draft in your studio.'});
  assert.match(copy.result.caption,/Every post needs owner approval/);assert.deepEqual(copy.result.hashtags,[]);
  const design=await assign('Spectra',{template:'flyer-bold',fields:{title:copy.result.headline,details:copy.result.caption}});
  const saved=await s.call('/designs/'+design.result.design_id);assert.equal(saved.data.status,'draft');assert.ok(saved.data.pages[0].texts.some(t=>t.text===copy.result.headline));
  const flux=await assign('Flux',{headline:'Plan <script>alert(1)</script>',subtitle:'Review your campaign'});
  const asset=await fetch(s.base+'/api/v1/agents/tasks/'+flux.id+'/asset',{headers:{Origin:s.base}});assert.equal(asset.status,200);const svg=await asset.text();assert.ok(svg.includes('<animate'));assert.ok(!svg.includes('<script>'));assert.match(asset.headers.get('content-security-policy'),/sandbox/);
  const relay=await assign('Relay',{items:[{channel_id:'local-review-channel',identifier:'linkedin',platform:'linkedin',caption:copy.result.caption,scheduled_at:new Date(Date.now()+86400000).toISOString()}]});
  const batch=await s.call('/schedule/batches/'+relay.result.batch_id);assert.equal(batch.data.posts.length,1);assert.equal(batch.data.posts[0].status,'review');assert.equal(s.api.publisher.settings.live,false);assert.deepEqual(s.upstream,[]);
  const status=await s.call('/agents/status');assert.equal(status.data.mira.connected,false);assert.equal(status.data.mira.pending_alerts,4);assert.equal(status.data.workers.find(w=>w.name==='Lyra').ready,false);
 }finally{await s.close();}
});

test('idempotency, task validation and authenticated Mira alert receipts are enforced',async()=>{
 const s=await setup();try{
  const payload={agent:'Seline',title:'Same work',input:{headline:'Hello',facts:'Approved fact'}};
  assert.equal((await s.call('/agents/tasks',payload)).status,400);
  const first=await s.call('/agents/tasks',payload,false,'one-request'),again=await s.call('/agents/tasks',payload,false,'one-request');assert.equal(first.data.id,again.data.id);
  assert.equal((await s.call('/agents/tasks',{...payload,title:'Different'},false,'one-request')).status,409);
  assert.equal((await s.call('/agents/tasks',{...payload,agent:'Mira'},false,'bad-agent')).status,400);
  assert.equal((await s.call('/agents/tasks',{...payload,input:{api_key:'not-a-real-key'}},false,'bad-fields')).status,400);
  assert.equal((await s.call('/agents/tasks',{...payload,input:{fields:{password:'not-a-real-password'}}},false,'bad-nested-fields')).status,400);
  await s.api.agentTasks.tick();assert.equal((await s.call('/agents/mira/events')).status,403);
  assert.equal((await s.call('/agents/tasks')).data.tasks[0].input,undefined,'polling does not echo large assignment inputs');
  const events=await s.call('/agents/mira/events',null,true),id=events.data.events[0].id;
  const claim=await s.call('/agents/mira/events/'+id+'/claim',{},true);assert.equal(claim.status,200);
  assert.equal((await s.call('/agents/mira/events/'+id+'/claim',{},true)).status,409);
  assert.equal((await s.call('/agents/mira/events/'+id+'/ack',{delivery_id:'123'},true)).status,409);
  assert.equal((await s.call('/agents/mira/events/'+id+'/ack',{delivery_id:'123',claim_id:claim.data.claim_id},true)).status,200);
  assert.equal((await s.call('/agents/mira/events',null,true)).data.events.length,0);
  const approval=await s.call('/schedule/batches/'+randomUUID()+'/approve',{},true);assert.equal(approval.status,403);
 }finally{await s.close();}
});

test('restart marks active assignments interrupted and keeps each workspace private',async()=>{
 const directory=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));try{
  const task={id:randomUUID(),workspace_id:'private-a',agent:'Seline',title:'Private work',state:'running',created_at:new Date().toISOString()};
  await writeFile(path.join(directory,'tasks.json'),JSON.stringify({tasks:[task],events:[],mira:{}}));
  const q=createAgentTasks({directory,workers:{readiness:()=>[],run:async()=>({})},autostart:false});await q.ready;
  const state=await q.snapshot();assert.equal(state.tasks[0].state,'interrupted');assert.equal(state.events.length,1);
  let response;const res={};const io={json:(_r,status,data)=>response={status,data},body:async()=>({})};
  await q.handle({method:'GET',headers:{}},res,new URL('http://local/api/v1/agents/tasks'),{ws:'private-b',who:'owner'},io);assert.equal(response.data.tasks.length,0);
  await q.handle({method:'GET',headers:{authorization:'Bearer fixture'}},res,new URL('http://local/api/v1/agents/mira/events'),{ws:'private-b',who:'agent'},io);assert.equal(response.data.events.length,0);
  q.close();
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('Lyra reads actual search results through the configured extraction adapter',async()=>{
 const seen=[];const w=createNativeWorkers({env:{GSN_SEARXNG_URL:'http://search.local',GSN_FIRECRAWL_URL:'http://extract.local'},getConfig:async()=>({}),fetchImpl:async(url,o)=>{seen.push(String(url));return new Response(JSON.stringify(String(url).includes('/search')?{results:[{url:'https://example.org/research',title:'A source'}]}:{data:{markdown:'A primary source excerpt. '.repeat(12),metadata:{title:'Read source'}}}),{status:200});}});
 const r=await w.run({agent:'Lyra',workspace_id:'main',input:{query:'test research'}});assert.equal(r.sources.length,1);assert.equal(r.sources[0].title,'Read source');assert.equal(seen.length,2);assert.equal(r.sources[0].kind,'source excerpt');
});

test('Mira bridge uses the existing bot, persists receipts, and never resends after an ack failure',async()=>{
 const dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));try{
  const id=randomUUID(),claim=randomUUID();let sends=0,ackFails=true,claimed=false;
  const fetchImpl=async(url,o)=>{const u=String(url);let value;
   if(u.endsWith('/getMe'))value={ok:true,result:{id:123}};
   else if(u.endsWith('/sendMessage')){sends++;const p=JSON.parse(o.body);assert.equal(p.chat_id,'owner-chat');assert.match(p.text,/Mira · GSN Media/);value={ok:true,result:{message_id:456}};}
   else if(u.endsWith('/heartbeat'))value={ok:true};
   else if(u.endsWith('/ack')){if(ackFails){ackFails=false;return new Response('{}',{status:503});}value={ok:true};}
   else if(u.endsWith('/claim')){assert.equal(claimed,false);claimed=true;value={id,claim_id:claim,agent:'Spectra',title:'Acceptance assignment',state:'completed',task_id:randomUUID()};}
   else value={events:claimed?[]:[{id}]};
   return new Response(JSON.stringify(value),{status:200});
  };
  const config={gsnUrl:'http://127.0.0.1:4188',gsnToken:randomBytes(16).toString('hex'),telegramToken:randomBytes(16).toString('hex'),chatId:'owner-chat',expectedBotId:'123',publicUrl:'https://studio.example.org',stateDir:dir,fetchImpl};
  await assert.rejects(createMiraBridge(config).tick(),/503/);assert.equal(sends,1);
  const next=await createMiraBridge(config).tick();assert.equal(next.delivered,0);assert.equal(sends,1);
  assert.equal(JSON.parse(await readFile(path.join(dir,id+'.json'),'utf8')).acknowledged,true);
  await assert.rejects(createMiraBridge({...config,expectedBotId:'789'}).tick(),/expected existing Mira/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('Hermes CLI notifications use verified numeric destinations and real receipts without a shell',async()=>{
 const dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));try{
  assert.throws(()=>createHermesDelivery({target:'telegram',stateDir:dir}),/verified/);
  const calls=[];const send=createHermesDelivery({profile:'default',target:'telegram:-12345:1',stateDir:dir,execFileImpl:async(cmd,args,opts)=>{calls.push({cmd,args,opts});assert.equal(await readFile(args[6],'utf8'),'Assignment finished.');return {stdout:JSON.stringify({success:true,message_id:'901'})};}});
  assert.deepEqual(await send('Assignment finished.'),{message_id:'901'});assert.equal(calls[0].cmd,'hermes');assert.equal(calls[0].opts.shell,undefined);assert.ok(calls[0].args.includes('--json'));
  const skip=createHermesDelivery({target:'telegram:-12345:1',stateDir:dir,execFileImpl:async()=>({stdout:JSON.stringify({success:true,skipped:true})})});await assert.rejects(skip('Test'),/confirmed Telegram/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('private writing validates structured output and cannot switch to a paid/public endpoint',async()=>{
 let requests=0;const config={env:{GSN_LOCAL_MODEL_URL:'http://127.0.0.1:11435/v1',GSN_LOCAL_MODEL:'local-test-model'},getConfig:async()=>({brand_name:'Test',voice:'Clear'}),fetchImpl:async()=>{requests++;return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({caption:'An approved fact.',slides:[{title:'A draft',body:'An approved fact.'}]})}}]}),{status:200});}};
 const worker=createNativeWorkers(config),task={workspace_id:'main',agent:'Seline',input:{headline:'A draft',facts:'An approved fact.',generate:true}};
 const result=await worker.run(task);assert.equal(result.model,'local-test-model');assert.equal(result.mode,'private-model draft');assert.equal(requests,1);
 const publicWorker=createNativeWorkers({...config,env:{...config.env,GSN_LOCAL_MODEL_URL:'https://paid.example.org/v1'}});await assert.rejects(publicWorker.run(task),/private-network/);assert.equal(requests,1);
});

test('Lyra skips malformed search redirects and unreadable pages without fabricating sources',async()=>{
 let scrapes=0;const worker=createNativeWorkers({env:{GSN_SEARXNG_URL:'http://search.local',GSN_FIRECRAWL_URL:'http://extract.local'},getConfig:async()=>({}),fetchImpl:async(url,o)=>{
  if(String(url).includes('/search'))return new Response(JSON.stringify({results:[{url:'http:///go/v1/not-an-external-source'},{url:'http://127.0.0.1/private'},{url:'https://example.org/unreadable'},{url:'https://example.org/usable'}]}));
  scrapes++;const target=JSON.parse(o.body).url;return target.endsWith('/unreadable')?new Response('{}',{status:400}):new Response(JSON.stringify({data:{markdown:'Readable primary source. '.repeat(12)}}));
 }});
 const result=await worker.run({agent:'Lyra',workspace_id:'main',input:{query:'A topic',ideas:false}});assert.equal(scrapes,2);assert.equal(result.sources.length,1);assert.equal(result.sources[0].url,'https://example.org/usable');
});

test('native Ideas tab requests run without Hermes and external agents cannot claim them',async()=>{
 const s=await setup({env:{GSN_NATIVE_IDEAS:'1',GSN_LOCAL_MODEL_URL:'http://127.0.0.1:11435/v1',GSN_LOCAL_MODEL:'private-test-model'},upstreamFetch:async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({ideas:Array.from({length:5},(_,i)=>({title:'Idea '+i,angle:'A creative angle',hook:'A short hook',source_indices:[]}))})}}]}))});
 try{
  const created=await s.call('/ideas/requests',{mode:'own',prompt:'Editable studio workflows',perplexity:false,steroid:false});assert.equal(created.status,201);
  assert.equal((await s.call('/ideas/requests/'+created.data.id+'/claim',{},true)).status,409);
  await s.api.agentTasks.tick();await new Promise(r=>setTimeout(r,2200));
  const result=await s.call('/ideas/requests/'+created.data.id);assert.equal(result.data.status,'done');assert.equal(result.data.model,'private-test-model');assert.equal(result.data.ideas.length,5);assert.equal(result.data.searched,false);
  assert.ok(s.upstream.every(url=>url.includes('11435')),'no Hermes API was contacted');
 }finally{await s.close();}
});

test('Ollama private adapter bounds CPU context and output through the native chat API',async()=>{
 let seen;const worker=createNativeWorkers({env:{GSN_LOCAL_MODEL_URL:'http://127.0.0.1:11435/v1',GSN_LOCAL_MODEL:'qwen2.5:3b',GSN_LOCAL_MODEL_PROTOCOL:'ollama'},getConfig:async()=>({brand_name:'Test'}),fetchImpl:async(url,o)=>{seen={url:String(url),body:JSON.parse(o.body)};return new Response(JSON.stringify({message:{content:JSON.stringify({caption:'An approved fact.',slides:[{title:'Draft',body:'An approved fact.'}]})}}));}});
 const result=await worker.run({agent:'Seline',workspace_id:'main',input:{headline:'Draft',facts:'An approved fact.',generate:true}});assert.ok(seen.url.endsWith('/api/chat'));assert.equal(seen.body.options.num_ctx,1024);assert.equal(seen.body.options.num_predict,128);assert.deepEqual(seen.body.format.required,['caption']);assert.equal(result.caption,'An approved fact.');
});

test('short writing retains caption-only responses and rejects missing or truncated captions',async()=>{
 const task={agent:'Seline',workspace_id:'main',input:{headline:'Draft',facts:'Only approved wording.',generate:true}};
 for(const content of ['{}','{"caption":']){
  const worker=createNativeWorkers({env:{GSN_LOCAL_MODEL_URL:'http://127.0.0.1:11435/v1',GSN_LOCAL_MODEL:'test'},getConfig:async()=>({}),fetchImpl:async()=>new Response(JSON.stringify({choices:[{message:{content}}]}))});
  await assert.rejects(worker.run(task),/Caption is required|valid structured writing/);
 }
 const worker=createNativeWorkers({env:{GSN_LOCAL_MODEL_URL:'http://127.0.0.1:11435/v1',GSN_LOCAL_MODEL:'test'},getConfig:async()=>({}),fetchImpl:async()=>new Response(JSON.stringify({choices:[{message:{content:'{"caption":"Only approved wording."}'}}]}))});
 const r=await worker.run(task);assert.equal(r.caption,'Only approved wording.');assert.deepEqual(r.slides,[{title:'Draft',body:'Only approved wording.'}]);
});

test('a scoped Mira review sends only selected tasks and records actual delivery receipts',async()=>{
 const s=await setup(),dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));
 try{
  const a=await s.call('/agents/tasks',{agent:'Seline',title:'Earlier assignment',input:{headline:'Earlier',facts:'Approved fact.'}},false,randomUUID());
  const b=await s.call('/agents/tasks',{agent:'Seline',title:'Selected assignment',input:{headline:'Selected',facts:'Approved fact.'}},false,randomUUID());
  await s.api.agentTasks.tick();await s.api.agentTasks.tick();
  let sent=0;const tokenConfig={gsnUrl:s.base,gsnToken:'test',publicUrl:s.base,stateDir:dir,taskIds:[b.data.id],deliver:async text=>{sent++;assert.match(text,/Selected assignment/);return {message_id:'verified-test-receipt'};},fetchImpl:async(u,o)=>{
   // Requests use the test fixture's authenticated client below.
   const route=new URL(u).pathname.replace('/api/v1','');const r=await s.call(route,o.body?JSON.parse(o.body):undefined,true);return new Response(JSON.stringify(r.data),{status:r.status});
  }};
  const result=await createMiraBridge(tokenConfig).tick();assert.equal(result.delivered,1);assert.equal(sent,1);
  const db=await s.api.agentTasks.snapshot();assert.equal(db.events.find(e=>e.task_id===a.data.id).delivery_state,'pending');assert.equal(db.events.find(e=>e.task_id===b.data.id).delivery_id,'verified-test-receipt');
 }finally{await s.close();await rm(dir,{recursive:true,force:true});}
});

test('research does not count a bot verification screen as a readable source',async()=>{
 const worker=createNativeWorkers({env:{GSN_SEARXNG_URL:'http://search.local',GSN_FIRECRAWL_URL:'http://extract.local'},getConfig:async()=>({}),fetchImpl:async url=>String(url).includes('/search')?new Response(JSON.stringify({results:[{url:'https://example.org/challenge'}]})):new Response(JSON.stringify({data:{metadata:{title:'Just a moment...'},markdown:'Performing security verification. '.repeat(8)}}))});
 await assert.rejects(worker.run({agent:'Lyra',workspace_id:'main',input:{query:'A topic',ideas:false}}),/no readable sources/);
});

test('sourced Lyra ideas constrain numeric citations to sources actually read',async()=>{
 let writing;const env={GSN_LOCAL_MODEL_URL:'http://model.local/v1',GSN_LOCAL_MODEL:'private',GSN_LOCAL_MODEL_PROTOCOL:'ollama',GSN_SEARXNG_URL:'http://search.local',GSN_FIRECRAWL_URL:'http://extract.local'};
 const fetchImpl=async(url,o)=>{
  if(String(url).includes('/search'))return new Response(JSON.stringify({results:[{url:'https://example.org/guidance',title:'Guidance'}]}));
  if(String(url).includes('/scrape'))return new Response(JSON.stringify({data:{markdown:'Use accurate alternative text to explain an informative image. '.repeat(5)}}));
  writing=JSON.parse(o.body);return new Response(JSON.stringify({model:'private',message:{content:JSON.stringify({ideas:[{title:'Accessible images',angle:'Describe the image',hook:'Make images understandable',source_indices:[0]}]})}}));
 };
 const result=await createNativeWorkers({env,getConfig:async()=>({}),fetchImpl}).run({agent:'Lyra',workspace_id:'main',input:{query:'Accessible images'}});
 assert.deepEqual(writing.format.properties.ideas.items.properties.source_indices,{type:'array',items:{type:'integer',enum:[0]},minItems:1,maxItems:5});
 assert.equal(JSON.parse(writing.messages[1].content).sources[0].index,0);assert.deepEqual(result.ideas[0].sources,['https://example.org/guidance']);
 const invalid=createNativeWorkers({env,getConfig:async()=>({}),fetchImpl:async(url,o)=>String(url).includes('/api/chat')?new Response(JSON.stringify({message:{content:JSON.stringify({ideas:[{title:'Invalid',angle:'Invalid',hook:'Invalid',source_indices:[9]}]})}})):fetchImpl(url,o)});
 await assert.rejects(invalid.run({agent:'Lyra',workspace_id:'main',input:{query:'Accessible images'}}),/valid citation/);
});
