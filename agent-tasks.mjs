import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {validateAssignment,WorkerError} from './native-workers.mjs';

const uuid=/^[a-f0-9-]{36}$/;
const done=new Set(['completed','failed','needs_attention','interrupted','cancelled']);
class TaskError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function createAgentTasks({directory,workers,clock=Date.now,intervalMs=1500,autostart=true}){
 let db={tasks:[],events:[],mira:{}},chain=Promise.resolve(),closed=false,ticking=false;
 const active=new Set(),file=path.join(directory,'tasks.json');
 const iso=()=>new Date(clock()).toISOString();
 const persist=async()=>{const temp=file+'.tmp';await writeFile(temp,JSON.stringify(db),{mode:0o600});await rename(temp,file);};
 function event(t){if(db.events.some(e=>e.task_id===t.id&&e.state===t.state))return;db.events.push({id:randomUUID(),task_id:t.id,workspace_id:t.workspace_id,agent:t.agent,title:t.title,state:t.state,created_at:iso(),delivery_state:'pending',url:`/#agents`});}
 const ready=(async()=>{await mkdir(directory,{recursive:true,mode:0o700});try{db=JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
  let changed=false;for(const t of db.tasks)if(t.state==='running'){t.state='interrupted';t.message='The server stopped during this assignment. Inspect its outputs before starting another assignment.';t.updated_at=iso();event(t);changed=true;}if(changed)await persist();})();
 const serial=fn=>{const next=chain.then(async()=>{await ready;return fn();});chain=next.catch(()=>{});return next;};
 const publicTask=({fingerprint,key,workspace_id,input,...t})=>t;
 const find=(id,ws)=>{const t=db.tasks.find(t=>t.id===id&&t.workspace_id===ws);if(!t)throw new TaskError('Assignment not found.',404);return t;};
 const cancel=(id,ws)=>serial(async()=>{const t=find(id,ws);if(t.state!=='queued')throw new TaskError('Only queued work can be cancelled.',409);t.state='cancelled';t.updated_at=iso();await persist();return publicTask(t);});
 async function enqueue(p,ctx,key){
  const a=validateAssignment(p);if(typeof key!=='string'||!/^[\w.:-]{1,160}$/.test(key))throw new TaskError('Supply an Idempotency-Key of 1–160 letters, digits, dots, colons, hyphens or underscores.');
  return serial(async()=>{
   const fingerprint=digest(a),previous=db.tasks.find(t=>t.workspace_id===ctx.ws&&t.key===key);
   if(previous){if(previous.fingerprint!==fingerprint)throw new TaskError('This assignment key was already used for different work.',409);return publicTask(previous);}
   if(db.tasks.filter(t=>t.workspace_id===ctx.ws&&!done.has(t.state)).length>=100)throw new TaskError('This workspace has 100 unfinished assignments.',429);
   if(db.tasks.length>=10000)throw new TaskError('Assignment storage reached its limit. Ask the operator to archive old tasks.',409);
   if(Buffer.byteLength(JSON.stringify(db))+Buffer.byteLength(JSON.stringify(a))>64*1024*1024)throw new TaskError('Assignment storage reached 64 MB. Ask the operator to archive old tasks.',409);
   const task={...a,id:randomUUID(),workspace_id:ctx.ws,created_by:ctx.actor||ctx.who,key,fingerprint,state:'queued',created_at:iso(),updated_at:iso(),cost:{currency:'USD',paid_api_fee:0},message:'Waiting for its specialist.'};
   db.tasks.push(task);await persist();return publicTask(task);
  });
 }
 async function execute(id){
  let task;
  await serial(async()=>{const t=db.tasks.find(t=>t.id===id);if(!t||t.state!=='queued'||closed)return;t.state='running';t.started_at=iso();t.updated_at=iso();t.message='The hand-coded worker is processing this assignment.';await persist();task=structuredClone(t);});
  if(!task)return;
  let result,error;try{result=await workers.run(task);}catch(e){error=e;}
  await serial(async()=>{const t=db.tasks.find(t=>t.id===id);t.finished_at=iso();t.updated_at=iso();t.duration_ms=Math.max(0,clock()-Date.parse(t.started_at));
   if(error){t.state=error instanceof WorkerError?error.state:'failed';t.message=error instanceof WorkerError?error.message:'The worker failed. Inspect the service and input before starting a new assignment.';}
   else{t.state='completed';t.result=result;t.message='Finished. Review the result in the dashboard.';}
   event(t);await persist();
  });
 }
 async function tick({wait=true}={}){
  if(ticking||closed)return;ticking=true;try{await ready;
   // One worker per specialist; deterministic FIFO within a specialist.
   const running=[];for(const t of db.tasks){if(t.state!=='queued'||active.has(t.agent))continue;active.add(t.agent);running.push(execute(t.id).finally(()=>active.delete(t.agent)));}
   if(wait)await Promise.allSettled(running);else for(const promise of running)promise.catch(()=>{});
  }finally{ticking=false;}
 }
 const timer=autostart?setInterval(()=>tick({wait:false}).catch(()=>{}),intervalMs):null;timer?.unref();
 async function handle(req,res,url,ctx,{json,body}){
  const route=url.pathname.replace(/^\/api\/v1\/agents/,'');if(!url.pathname.startsWith('/api/v1/agents'))return false;
  try{await ready;
   if(route==='/status'&&req.method==='GET'){
    const mine=db.tasks.filter(t=>t.workspace_id===ctx.ws),mira=db.mira[ctx.ws],online=!!mira&&clock()-Date.parse(mira.at)<90000;
    json(res,200,{workers:workers.readiness().map(w=>{const last=mine.findLast(t=>t.agent===w.name);return {...w,running:mine.some(t=>t.agent===w.name&&t.state==='running'),queued:mine.filter(t=>t.agent===w.name&&t.state==='queued').length,last_task:last?{id:last.id,state:last.state,updated_at:last.updated_at,duration_ms:last.duration_ms}:null};}),mira:{connected:online,last_seen:mira?.at||null,transport:'existing Hermes / Telegram bridge',pending_alerts:db.events.filter(e=>e.workspace_id===ctx.ws&&e.delivery_state!=='delivered').length,uncertain_alerts:db.events.filter(e=>e.workspace_id===ctx.ws&&e.delivery_state==='sending').length,last_delivery:db.events.filter(e=>e.workspace_id===ctx.ws&&e.delivered_at).at(-1)?.delivered_at||null},mode:'hand-coded workers; owner approves publication'});return true;
   }
   if(route==='/tasks'&&req.method==='POST'){json(res,202,await enqueue(await body(req),ctx,req.headers['idempotency-key']));return true;}
   if(route==='/tasks'&&req.method==='GET'){json(res,200,{tasks:db.tasks.filter(t=>t.workspace_id===ctx.ws).slice(-100).reverse().map(publicTask)});return true;}
   const match=route.match(/^\/tasks\/([a-f0-9-]{36})(?:\/(asset|cancel))?$/);
   if(match&&uuid.test(match[1])){
    const t=find(match[1],ctx.ws);
    if(req.method==='GET'&&!match[2]){json(res,200,{...publicTask(t),input:t.input});return true;}
    if(req.method==='POST'&&match[2]==='cancel'){
     if(ctx.who!=='owner')throw new TaskError('Only the owner can cancel waiting work.',403);
     json(res,200,await cancel(t.id,ctx.ws));return true;
    }
    if(req.method==='GET'&&match[2]==='asset'){
     if(t.state!=='completed'||t.result?.kind!=='animation')throw new TaskError('This assignment has no animation output.',404);
     const content=await readFile(path.join(directory,t.id+'.svg'));res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox",'X-Content-Type-Options':'nosniff','Content-Disposition':`inline; filename="${t.id}.svg"`});res.end(content);return true;
    }
   }
   if(route.startsWith('/mira/')){
    if(ctx.who!=='agent'||!req.headers.authorization?.startsWith('Bearer '))throw new TaskError('This endpoint requires a workspace agent Bearer key.',403);
    if(route==='/mira/heartbeat'&&req.method==='POST'){await serial(async()=>{db.mira[ctx.ws]={at:iso()};await persist();});json(res,200,{ok:true});return true;}
    if(route==='/mira/events'&&req.method==='GET'){json(res,200,{events:db.events.filter(e=>e.workspace_id===ctx.ws&&e.delivery_state==='pending').slice(0,30).map(({workspace_id,...e})=>e)});return true;}
    const claim=route.match(/^\/mira\/events\/([a-f0-9-]{36})\/claim$/);
    if(claim&&req.method==='POST'){
     const claimed=await serial(async()=>{const e=db.events.find(e=>e.id===claim[1]&&e.workspace_id===ctx.ws);if(!e)throw new TaskError('Alert not found.',404);if(e.delivery_state!=='pending')throw new TaskError('Alert is already claimed or delivered. Inspect uncertain deliveries before retrying.',409);e.delivery_state='sending';e.claim_id=randomUUID();e.claimed_at=iso();await persist();const {workspace_id,...value}=e;return value;});json(res,200,claimed);return true;
    }
    const ack=route.match(/^\/mira\/events\/([a-f0-9-]{36})\/ack$/);
    if(ack&&req.method==='POST'){
     const p=await body(req);if(typeof p.delivery_id!=='string'||!/^[\w.:-]{1,160}$/.test(p.delivery_id))throw new TaskError('Supply the actual Telegram delivery receipt ID.');
     await serial(async()=>{const e=db.events.find(e=>e.id===ack[1]&&e.workspace_id===ctx.ws);if(!e)throw new TaskError('Alert not found.',404);if(e.claim_id!==p.claim_id)throw new TaskError('The alert claim does not match.',409);if(e.delivery_state==='delivered'&&e.delivery_id!==p.delivery_id)throw new TaskError('Alert already acknowledged with a different receipt.',409);e.delivery_state='delivered';e.delivery_id=p.delivery_id;e.delivered_at??=iso();await persist();});json(res,200,{ok:true});return true;
    }
   }
   throw new TaskError('Unknown agent endpoint.',404);
  }catch(e){json(res,e.status||400,{error:e instanceof WorkerError||e instanceof TaskError?e.message:'The assignment store could not complete this request.'});return true;}
 }
 return {handle,tick,ready,enqueue,cancel,async read(id,ws){await ready;await chain;return structuredClone(find(id,ws));},close(){closed=true;if(timer)clearInterval(timer);},async snapshot(){await ready;await chain;return structuredClone(db);}};
}
