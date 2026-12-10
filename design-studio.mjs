/* Design studio (replaces Magic stick). An art-director agent turns a brief into 3 different premium concepts,
   a quality-check agent reviews them, then the picture maker paints one cinematic picture per concept.
   The browser composes the final editable designs from the shared premium layouts (premium-layouts.mjs).
   Rules kept in code: 3 different layouts and font pairs every time, no look repeated for the same workspace
   until all have been used, the owner's own words are never rewritten, and every paid picture shows its cost first. */
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {LAYOUTS,FONT_PAIRS,SIZES,COMPOSITION,sizeOf} from './premium-layouts.mjs';
import {extractJson} from './agent-output.mjs';
import {costOf} from './agent-brain.mjs';

export const STUDIO_AGENT='Spectra';
const LAYOUT_IDS=LAYOUTS.map(l=>l.id),PAIR_IDS=FONT_PAIRS.map(f=>f.id);
const PERSON_LAYOUTS=['cover','behind','thumbnail','giant','corner'];
const HISTORY_KEEP=40;
const cut=(v,n)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

// Words that make pictures look like generic AI art. The picture prompt always ends with the opposite instruction.
const CRAFT='Photographed, not illustrated: real lens, real light, natural skin texture with pores, true-to-life colour, subtle film grain, shallow depth of field.';
const AVOID='No text, letters, numbers, logos or watermarks. No frames, borders or collage. Avoid: plastic or airbrushed skin, oversaturated colours, HDR glow, sparkles, neon fantasy, floating objects, stock-photo smiles, extra fingers, warped hands.';

export function pictureprompt(concept,size,people){
 const who=people==='ai'?'':people==='mine'?' No people in the scene: an empty setting where a person will be added later.':' No people.';
 const head=`${COMPOSITION[concept.layout]||''} ${cut(concept.picture_prompt,520)}`.trim();
 const tail=`${who} ${CRAFT} ${AVOID}`;
 return (head.slice(0,800-tail.length-1).replace(/\s+\S*$/,'')+' '+tail.trim()).trim();
}

function directorPrompt(){
 return [
  'You are Spectra, the art director of GSN Media, a premium design studio. You design social media posts, thumbnails and posters for businesses.',
  'Your taste: cinematic, editorial, expensive and calm. Think magazine covers, film posters and luxury campaigns. Never generic, never clip-art, never "AI art".',
  'You write ONLY the art direction. Real lettering is set later by the studio, so pictures must never contain words.',
  'Give exactly 3 concepts that are clearly different from each other: different layout, different font pair, different mood, different scene.',
  'Layouts you may use (id: what it is):',
  ...LAYOUTS.map(l=>`- ${l.id}: ${l.note}`),
  'Font pairs (id: look):',
  ...FONT_PAIRS.map(f=>`- ${f.id}: ${f.name}`),
  'For each concept write a picture_prompt of 40 to 90 words describing ONE photograph: the subject, the setting, the light (time of day, direction, colour), the lens and framing, the textures and the mood. Use specific real-world detail, not adjectives like "stunning" or "beautiful".',
  'Keep the brand colours as accents in the scene (a garment, a light, an object), never as a colour wash over everything.',
  'Copy rules: if the owner wrote a headline, call to action or supporting line, keep it word for word. Only write copy for empty fields. A kicker is 1 to 4 words. A supporting line is at most 18 words; for the "lesson" layout write up to 3 short points separated by " | ".',
  'Reply with ONLY one JSON object:',
  '{"concepts":[{"layout":"","fonts":"","mood":"3 to 6 words","picture_prompt":"","overlay":"light | medium | strong","side":"left | right | center","kicker":"","headline":"","support":"","cta":"","why":"one sentence on why this works for this brand","slides":[{"title":"","body":""}],"cta_title":""}]}'
 ].join('\n');
}

function reviewerPrompt(){
 return [
  'You are the quality checker of GSN Media, a premium design studio. You protect the studio from generic, cheap or "AI-looking" work.',
  'Check each concept: Is the picture idea specific, cinematic and believable as a real photograph? Does it fit the brand and the brief? Would the headline be readable on it with the chosen layout? Is anything cliché (handshakes, light bulbs, glowing brains, robots, rocket ships, generic laptops on desks, stock smiles)?',
  'Fix what is weak by rewriting the picture_prompt (40 to 90 words, one photograph, no words in the picture). Never change the owner\'s own headline, call to action or supporting line.',
  'Reply with ONLY one JSON object: {"reviews":[{"index":0,"score":1-10,"picture_prompt":"only if you rewrote it","note":"one short sentence"}]}'
 ].join('\n');
}

/** Makes the art director's answer safe and complete: 3 concepts, all different, using looks this workspace has not used lately. */
export function settleConcepts(raw,{copy={},people='none',history=[],size='instagram-post',pages=1,random=Math.random}={}){
 const middle=Math.max(0,(Number(pages)||1)-2),points=String(copy.support||'').split(/\s*\|\s*/).map(x=>x.trim()).filter(Boolean);
 const list=Array.isArray(raw?.concepts)?raw.concepts:[];
 const recentLayouts=history.slice(0,LAYOUT_IDS.length-3).map(h=>h.layout),recentPairs=history.slice(0,PAIR_IDS.length-3).map(h=>h.fonts);
 // The bold thumbnail only suits wide pages (YouTube, LinkedIn).
 const wideSize=sizeOf(size).w/sizeOf(size).h>1.4;
 const allowed=(people==='mine'?PERSON_LAYOUTS:LAYOUT_IDS).filter(l=>l!=='thumbnail'||wideSize);
 const usedL=new Set(),usedF=new Set();
 const pickFresh=(want,ids,used,recent)=>{
  if(ids.includes(want)&&!used.has(want))return want;
  const fresh=ids.filter(i=>!used.has(i)&&!recent.includes(i)),any=ids.filter(i=>!used.has(i));
  const pool=fresh.length?fresh:any;return pool[Math.floor(random()*pool.length)];
 };
 const out=[];
 for(let i=0;i<3;i++){
  const c=list[i]&&typeof list[i]==='object'?list[i]:{};
  const layout=pickFresh(String(c.layout||''),allowed,usedL,recentLayouts);usedL.add(layout);
  const fonts=pickFresh(String(c.fonts||''),PAIR_IDS,usedF,recentPairs);usedF.add(fonts);
  const prompt=cut(c.picture_prompt,700)||`A quiet, cinematic photograph for ${cut(copy.brief||copy.headline,200)}, natural window light, real textures, calm negative space.`;
  out.push({
   layout,fonts,
   mood:cut(c.mood,60),
   picture_prompt:prompt,
   overlay:['light','medium','strong'].includes(c.overlay)?c.overlay:'medium',
   side:['left','right','center'].includes(c.side)?c.side:(i%2?'left':'right'),
   kicker:copy.kicker||cut(c.kicker,40),
   headline:copy.headline||cut(c.headline,110)||'Your headline',
   support:copy.support||cut(c.support,layout==='lesson'?240:160),
   cta:copy.cta||cut(c.cta,30),
   why:cut(c.why,220),
   // Carousel pages: the art director's points, filled from the owner's own points when it wrote too few.
   slides:Array.from({length:middle},(_,k)=>{const sl=Array.isArray(c.slides)?c.slides[k]:null;return {title:cut(sl?.title,90)||points[k]||`Point ${k+1}`,body:cut(sl?.body,240)}}),
   cta_title:cut(c.cta_title,90)
  });
 }
 // Real variety: if all three are full-picture posters, the last one becomes a different kind of page
 // (an editorial magazine page, or a lesson post when there are points to teach).
 const POSTER=['cover','giant','behind','corner','luxury','thumbnail'];
 if(people!=='mine'&&out.every(c=>POSTER.includes(c.layout))){
  const want=/\|/.test(out[2].support)?'lesson':'editorial';
  out[2].layout=allowed.includes(want)?want:out[2].layout;
 }
 return out;
}

export function createDesignStudio({brain,imageTools,queue,load,save,list,serial,inWs,InputError,json,body,clock=Date.now,getConfig,file,limits={}}){
 const maxUsd=Number(limits.maxUsd)>0?Number(limits.maxUsd):0.5;
 const historyId=ws=>'studio-history-'+String(ws).replace(/[^A-Za-z0-9_-]/g,'_');
 const now=()=>new Date(clock()).toISOString();
 async function history(ws){try{const h=await load(historyId(ws));return Array.isArray(h.looks)?h.looks:[]}catch{return []}}
 async function remember(ws,concepts){
  await serial(async()=>{const looks=[...concepts.map(c=>({layout:c.layout,fonts:c.fonts,mood:c.mood,at:now()})),...await history(ws)].slice(0,HISTORY_KEEP);await save(historyId(ws),{record_type:'studio_history',workspace_id:ws,looks,updated_at:now()})});
 }
 async function activity(ws,task,status,detail,model){
  const rec={record_type:'activity',id:randomUUID(),workspace_id:ws,agent:STUDIO_AGENT,task:cut(task,200),model:cut(model,80),status,detail:cut(detail,500),by:'Spectra (built-in)',created_at:now()};
  await serial(()=>save(rec.id,rec)).catch(()=>{});
 }
 const update=(id,fn)=>serial(async()=>{const j=await load(id);fn(j);j.updated_at=now();await save(id,j);return j});
 const publicJob=({record_type,workspace_id,...j})=>({...j,pictures:(j.pictures||[]).map((p,i)=>p&&p.ext?{url:`/api/v1/studio/jobs/${j.id}/pictures/${i}`,provider:p.provider,model:p.model,quality:p.quality,cost:p.cost}:p)});

 async function chatJson(b,system,user,usage){
  const r=await brain.chat(b,{messages:[{role:'system',content:system},{role:'user',content:user}],maxTokens:7000,timeoutMs:240_000});
  usage.prompt_tokens+=r.usage.prompt_tokens;usage.completion_tokens+=r.usage.completion_tokens;
  try{return {data:extractJson(r.message.content),model:r.model}}
  catch{
   const fix=await brain.chat(b,{messages:[{role:'system',content:'Return ONLY the JSON object from this answer, with nothing else.'},{role:'user',content:String(r.message.content).slice(0,12000)}],maxTokens:3500});
   usage.prompt_tokens+=fix.usage.prompt_tokens;usage.completion_tokens+=fix.usage.completion_tokens;
   return {data:extractJson(fix.message.content),model:r.model};
  }
 }

 async function work(id,ws){
  let j;try{j=await load(id)}catch{return}
  if(j.status!=='queued')return;
  const b=await brain.resolveFor(ws);
  if(!b){await update(id,x=>{x.status='failed';x.error='The AI brain is switched off. Switch it on in Settings, then press Create again.'});return}
  const usage={prompt_tokens:0,completion_tokens:0},t0=clock();let model=b.model;
  try{
   await brain.assertBudget(ws,b,0.05);
   await update(id,x=>{x.status='working';x.step='directing';x.started_at=now()});
   const cfg=await getConfig(ws),looks=await history(ws);
   const brief=[
    `Brand: ${cfg.brand_name} (${cfg.handle}). Voice: ${cfg.voice}. ${cfg.niche?'Business: '+cfg.niche+'.':''} ${cfg.style?'Style notes: '+cfg.style+'.':''}`,
    `Brand colours: main ${cfg.accent}${cfg.palette?.length?', also '+cfg.palette.join(', '):''}.`,
    `Size: ${sizeOf(j.size).name} (${sizeOf(j.size).w} x ${sizeOf(j.size).h}).`,
    (j.pages||1)>1&&j.size!=='youtube-thumbnail'?`Format: a ${j.pages}-page carousel. Page 1 is the cover (your layout and headline). For EACH concept also write "slides": exactly ${j.pages-2} middle pages, each {"title": at most 8 words, "body": 18 to 32 words that actually teach something useful}, building one clear idea per page in a logical order${j.copy.support.includes('|')?' (use the owner\'s points, in order, as the titles)':''}; and "cta_title": the last page's line before the call to action (at most 8 words). The 3 concepts may share the same teaching points, but word them in their own voice.`:'',
    `People: ${j.people==='ai'?'a person should be the hero of the picture':j.people==='mine'?'the owner will add their own photo of a person, so the picture must be an empty setting and the layout must be one of: '+PERSON_LAYOUTS.join(', '):'no people in the picture'}.`,
    `What this design is for: ${j.brief}`,
    `Owner's headline: ${j.copy.headline||'(empty, write one: at most 8 words)'}`,
    `Owner's supporting line: ${j.copy.support||'(empty)'}`,
    `Owner's call to action: ${j.copy.cta||'(empty)'}`,
    `Owner's kicker: ${j.copy.kicker||'(empty)'}`,
    looks.length?`Looks this brand used recently (do not repeat these combinations or moods): ${looks.slice(0,12).map(l=>`${l.layout}/${l.fonts}/${l.mood}`).join('; ')}.`:''
   ].filter(Boolean).join('\n');
   const dir=await chatJson(b,directorPrompt(),brief+(j.picture.provider==='kept'?`\nPictures: the owner chose ${j.picture.ids.length} picture(s) they already have, so pick layouts and fonts that suit any strong photograph; picture_prompt can be one short line.`:''),usage);model=dir.model||model;
   let concepts=settleConcepts(dir.data,{copy:j.copy,people:j.people,history:looks,size:j.size,pages:j.pages});
   await update(id,x=>{x.step='reviewing';x.concepts=concepts});
   if(j.picture.provider!=='kept')try{
    const rev=await chatJson(b,reviewerPrompt(),brief+'\n\nConcepts:\n'+JSON.stringify(concepts.map(({layout,fonts,mood,picture_prompt,headline,support})=>({layout,fonts,mood,picture_prompt,headline,support}))),usage);
    for(const r of Array.isArray(rev.data?.reviews)?rev.data.reviews:[]){
     const c=concepts[Number(r.index)];if(!c)continue;
     const p=cut(r.picture_prompt,700);if(p.length>=40)c.picture_prompt=p;
     c.review=cut(r.note,200);const s=Number(r.score);if(s>=1&&s<=10)c.score=Math.round(s);
    }
   }catch(e){concepts.forEach(c=>{c.review='The quality check could not run this time.'})}
   const spend=costOf(usage,b.price);await brain.record(ws,b,spend);
   await update(id,x=>{x.step='pictures';x.concepts=concepts;x.pictures=[null,null,null]});
   const size=sizeOf(j.size);
   if(j.picture.provider==='kept'){
    // Pictures you already have: nothing is painted and nothing is charged.
    const ids=j.picture.ids;
    for(let i=0;i<concepts.length;i++){const k=ids[i%ids.length];let r=null;try{r=await load(k)}catch{}
     await update(id,x=>{x.pictures[i]=r&&r.record_type==='kept_picture'?{pic:r.id,ext:r.ext,type:r.type,provider:'kept',model:r.model,cost:'Free: a picture you already have.'}:{error:'That kept picture was deleted.'}})}
   }else
   // Pictures one after another, so a slow free service never runs three at once.
   for(let i=0;i<concepts.length;i++){
    try{
     const pic=await imageTools.generate({prompt:pictureprompt(concepts[i],j.size,j.people),aspect:size.picture,provider:j.picture.provider,model:j.picture.model,quality:j.picture.quality,purpose:'picture'},{ws});
     const m=pic.image.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);if(!m)throw new Error('The picture came back in a format the studio cannot use.');
     const ext=m[1]==='jpeg'?'jpg':m[1];
     const kept=await keep(ws,{bytes:Buffer.from(m[2],'base64'),ext,type:'image/'+m[1],provider:pic.provider,model:pic.model,cost:pic.cost,prompt:concepts[i].picture_prompt,job_id:id,aspect:size.picture});
     await update(id,x=>{x.pictures[i]={pic:kept.id,ext,type:'image/'+m[1],provider:pic.provider,model:pic.model,quality:pic.quality,cost:pic.cost}});
    }catch(e){await update(id,x=>{x.pictures[i]={error:cut(e.message,300)}})}
   }
   await remember(ws,concepts);
   const done=await update(id,x=>{const ok=x.pictures.filter(p=>p&&p.ext).length;x.status=ok?'done':'failed';x.step=ok?'done':'pictures';if(!ok)x.error='No picture could be made. '+(x.pictures.find(p=>p?.error)?.error||'Try again, or switch the picture service.');x.seconds=Math.round((clock()-t0)/1000);x.tokens=usage.prompt_tokens+usage.completion_tokens;x.brain=b.label;x.model=model});
   await activity(ws,`Design studio: 3 concepts for "${cut(j.copy.headline||j.brief,80)}"`,done.status==='done'?'done':'failed',concepts.map(c=>`${c.layout}/${c.fonts}`).join(', '),model);
  }catch(e){
   await brain.record(ws,b,costOf(usage,b.price)).catch(()=>{});
   await update(id,x=>{x.status='failed';x.error=cut(e.message,400)+' Press Create to try again.';x.seconds=Math.round((clock()-t0)/1000)}).catch(()=>{});
   await activity(ws,'Design studio run failed','failed',e.message,model);
  }
 }

 // ----- My pictures: every picture you paid for (and photos you add) is kept, so it can be used again for free.
 async function keep(ws,{bytes,ext,type,provider='upload',model='',cost='',prompt='',job_id,aspect,fileKey,name=''}){
  const rec={record_type:'kept_picture',id:randomUUID(),workspace_id:ws,ext,type,provider,model:cut(model,60),cost:cut(cost,200),prompt:cut(prompt,700),name:cut(name,80),job_id,aspect,bytes:bytes?bytes.length:undefined,created_at:now()};
  rec.file=fileKey||rec.id;
  if(bytes)await writeFile(file(rec.file,ext),bytes,{mode:0o600});
  await serial(()=>save(rec.id,rec));return rec;
 }
 const publicPic=({record_type,workspace_id,file:_f,...k})=>({...k,url:`/api/v1/pictures/${k.id}/file`});
 async function picturesApi(req,res,url,ws){
  if(url.pathname==='/api/v1/pictures'&&req.method==='GET'){
   const all=(await list('kept_picture')).filter(k=>inWs(k,ws)).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
   json(res,200,{pictures:all.map(publicPic)});return true;
  }
  if(url.pathname==='/api/v1/pictures'&&req.method==='POST'){
   const p=await body(req);const m=typeof p.image==='string'&&p.image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
   if(!m)throw new InputError('Send a PNG, JPG or WebP picture.');
   const bytes=Buffer.from(m[2],'base64');if(bytes.length>12e6)throw new InputError('That picture is too large (12 MB at most).',413);
   const rec=await keep(ws,{bytes,ext:m[1]==='jpeg'?'jpg':m[1],type:'image/'+m[1],provider:'upload',name:typeof p.name==='string'?p.name:'',cost:'Your own picture.'});
   json(res,201,publicPic(rec));return true;
  }
  const k=url.pathname.match(/^\/api\/v1\/pictures\/([a-f0-9-]{36})(\/file)?$/);
  if(!k)return false;
  let r=null;try{r=await load(k[1])}catch{}
  if(r?.record_type!=='kept_picture'||!inWs(r,ws))throw new InputError('Picture not found.',404);
  if(k[2]&&req.method==='GET'){const bytes=await readFile(file(r.file,r.ext));res.writeHead(200,{'Content-Type':r.type,'Cache-Control':'private, max-age=86400','Content-Length':bytes.length});res.end(bytes);return true}
  if(!k[2]&&req.method==='DELETE'){await unlink(file(r.file,r.ext)).catch(()=>{});await unlink(file(r.id)).catch(()=>{});json(res,200,{deleted:true});return true}
  throw new InputError('Not found.',404);
 }
 // Runs made before My pictures existed: their pictures are added to My pictures once.
 async function adoptOld(){
  for(const j of await list('studio_job')){
   if(j.kept_adopted||!Array.isArray(j.pictures))continue;
   const ids=[];
   for(let i=0;i<j.pictures.length;i++){const p=j.pictures[i];if(p?.ext&&!p.pic){const r=await keep(j.workspace_id||'main',{ext:p.ext,type:p.type,provider:p.provider,model:p.model,cost:p.cost,prompt:j.concepts?.[i]?.picture_prompt,job_id:j.id,fileKey:`${j.id}-pic-${i}`});ids[i]=r.id}}
   await update(j.id,x=>{x.kept_adopted=true;ids.forEach((v,i)=>{if(v)x.pictures[i].pic=v})}).catch(()=>{});
  }
 }

 const inFlight=new Set();
 function submit(id,ws){if(inFlight.has(id))return;inFlight.add(id);queue.add(ws,()=>work(id,ws)).catch(()=>{}).finally(()=>inFlight.delete(id))}
 /** After a restart: closes runs that were cut off, and starts waiting ones. */
 async function resume(){
  await adoptOld().catch(()=>{});
  for(const j of await list('studio_job')){
   if(j.status==='working')await update(j.id,x=>{x.status='failed';x.error='The studio restarted while this was running. Press Create to try again.'}).catch(()=>{});
   else if(j.status==='queued')submit(j.id,j.workspace_id||'main');
  }
 }

 function readJob(p,ws){
  const s=(v,name,max,req=false)=>{if(v===undefined||v===null)v='';if(typeof v!=='string'||v.length>max||(req&&!v.trim()))throw new InputError(`${name} must be ${req?'1':'0'} to ${max} characters.`);return v.trim()};
  const brief=s(p.brief,'What the design is for',600,true);
  const copy={headline:s(p.headline,'Headline',110),support:s(p.support,'Supporting line',240),cta:s(p.cta,'Call to action',30),kicker:s(p.kicker,'Small top line',40)};
  if(!SIZES.some(x=>x.id===p.size))throw new InputError('Choose a size from the list.');
  const pages=p.pages===undefined?1:Number(p.pages);
  if(![1,3,5,7].includes(pages))throw new InputError('pages must be 1, 3, 5 or 7.');
  const people=p.people===undefined?'none':p.people;
  if(!['none','ai','mine'].includes(people))throw new InputError('people must be none, ai or mine.');
  const pic=p.picture&&typeof p.picture==='object'?p.picture:{};
  if(pic.provider==='kept'){
   const ids=Array.isArray(pic.ids)?[...new Set(pic.ids.map(String))]:[];
   if(ids.length<1||ids.length>3||!ids.every(x=>ID.test(x)))throw new InputError('Choose 1 to 3 of your kept pictures.');
   return {record_type:'studio_job',id:randomUUID(),workspace_id:ws,status:'queued',step:'queued',brief,copy,size:p.size,pages,people,picture:{provider:'kept',ids},concepts:[],pictures:[],created_at:now(),updated_at:now()};
  }
  const avail=imageTools.available();
  const provider=pic.provider===undefined?(['fal','openai','pollinations'].find(x=>avail.includes(x))):String(pic.provider);
  if(!provider||!avail.includes(provider))throw new InputError(avail.length?`That picture service is not set up. Choose: ${avail.join(' or ')}.`:'No picture service is set up on this server yet. See docs/IMAGE-GENERATION.md.',400);
  const picture={provider};
  if(provider==='fal'){
   picture.model=pic.model===undefined?undefined:String(pic.model);
   if(picture.model!==undefined&&!imageTools.falModels().includes(picture.model))throw new InputError(`Picture model must be one of: ${imageTools.falModels().join(', ')}.`);
  }
  if(provider==='openai'){
   picture.model=pic.model===undefined?imageTools.models()[0]:String(pic.model);
   picture.quality=pic.quality===undefined?'medium':String(pic.quality);
   if(!imageTools.models().includes(picture.model))throw new InputError(`Picture model must be one of: ${imageTools.models().join(', ')}.`);
   if(!imageTools.qualities().includes(picture.quality))throw new InputError('Picture quality must be low, medium or high.');
  }
  return {record_type:'studio_job',id:randomUUID(),workspace_id:ws,status:'queued',step:'queued',brief,copy,size:p.size,pages,people,picture,concepts:[],pictures:[],created_at:now(),updated_at:now()};
 }

 async function handle(req,res,url,ctx){
  const ws=ctx.ws||'main';
  if(url.pathname==='/api/v1/pictures'||url.pathname.startsWith('/api/v1/pictures/'))return picturesApi(req,res,url,ws);
  if(!url.pathname.startsWith('/api/v1/studio/'))return false;
  if(url.pathname==='/api/v1/studio/options'&&req.method==='GET'){
   const b=await brain.resolveFor(ws);
   json(res,200,{layouts:LAYOUTS,font_pairs:FONT_PAIRS,sizes:SIZES,brain:b?{on:true,label:b.label,subscription:b.billing==='subscription'}:{on:false},picture_services:imageTools.available(),kept:(await list('kept_picture')).filter(k=>inWs(k,ws)).length,brand:await getConfig(ws).then(c=>({accent:c.accent,palette:c.palette,handle:c.handle,brand_name:c.brand_name})),recent:(await history(ws)).slice(0,9)});return true;
  }
  if(url.pathname==='/api/v1/studio/jobs'&&req.method==='POST'){
   const rec=readJob(await body(req),ws);
   if(rec.picture.provider==='kept')for(const k of rec.picture.ids){let r=null;try{r=await load(k)}catch{}if(r?.record_type!=='kept_picture'||!inWs(r,ws))throw new InputError('One of those kept pictures is not in My pictures any more.',404)}
   if(!await brain.resolveFor(ws))throw new InputError('Switch on the AI brain in Settings first. The art director needs it.',400);
   const busy=(await list('studio_job')).filter(j=>inWs(j,ws)&&['queued','working'].includes(j.status)).length;
   if(busy>=3)throw new InputError('Three design runs are already going. Wait for one to finish.',429);
   await serial(()=>save(rec.id,rec));submit(rec.id,ws);
   json(res,202,publicJob(rec));return true;
  }
  if(url.pathname==='/api/v1/studio/jobs'&&req.method==='GET'){
   const all=(await list('studio_job')).filter(j=>inWs(j,ws)).slice(0,20);
   json(res,200,{jobs:all.map(publicJob)});return true;
  }
  const m=url.pathname.match(/^\/api\/v1\/studio\/jobs\/([a-f0-9-]{36})(?:\/pictures\/([0-2]))?$/);
  if(!m||!ID.test(m[1]))throw new InputError('Not found.',404);
  let j;try{j=await load(m[1])}catch{throw new InputError('Design run not found.',404)}
  if(j.record_type!=='studio_job'||!inWs(j,ws))throw new InputError('Design run not found.',404);
  if(m[2]!==undefined&&req.method==='GET'){
   const p=j.pictures?.[Number(m[2])];if(!p?.ext)throw new InputError('That picture is not ready.',404);
   const bytes=await readFile(file(p.pic||`${j.id}-pic-${m[2]}`,p.ext));
   res.writeHead(200,{'Content-Type':p.type,'Cache-Control':'private, max-age=86400','Content-Length':bytes.length});res.end(bytes);return true;
  }
  if(m[2]===undefined&&req.method==='GET'){json(res,200,publicJob(j));return true}
  if(m[2]===undefined&&req.method==='DELETE'){
   if(j.status==='working'||j.status==='queued')throw new InputError('Wait for this run to finish before deleting it.',409);
   // The pictures stay in My pictures; only the run itself is removed.
   await unlink(file(j.id)).catch(()=>{});json(res,200,{deleted:true});return true;
  }
  throw new InputError('Not found.',404);
 }
 return {handle,resume,work};
}
