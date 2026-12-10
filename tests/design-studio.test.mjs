import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {createV1} from '../v1-api.mjs';
import {compose,LAYOUTS,FONT_PAIRS,SIZES} from '../premium-layouts.mjs';
import {settleConcepts,pictureprompt} from '../design-studio.mjs';
import {sanitizeDesign} from '../designs-api.mjs';
import {templateCatalog} from '../template-engine.mjs';

const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(`http://127.0.0.1:${s.address().port}`)));
const until=async(fn,ms=8000)=>{const t=Date.now();for(;;){const v=await fn();if(v)return v;if(Date.now()-t>ms)throw new Error('timed out');await new Promise(r=>setTimeout(r,50))}};
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const pic='data:image/png;base64,'+PNG.toString('base64');

test('every premium layout, font pair and size makes a valid, editable design',()=>{
 const templateCount=templateCatalog().length;
 for(const L of LAYOUTS)for(const s of SIZES)for(const people of [null,{src:pic,w:600,h:900},{src:pic,w:1024,h:1536,fullPage:true}]){
  const d=compose({layout:L.id,fonts:FONT_PAIRS[(L.id.length+s.w)%FONT_PAIRS.length].id,size:s.id,copy:{kicker:'New course',headline:'Know your numbers before you grow',support:'Track cash | Price with profit | Pay yourself first',cta:'Join the class',handle:'@gsnworld'},picture:pic,person:people});
  assert.equal(d.platform,s.id);
  const p=d.pages[0];
  assert.ok(p.texts.length>=1&&p.texts.length<=24,`${L.id} ${s.id} text count`);
  assert.ok(p.shapes.length<=40,`${L.id} ${s.id} shapes`);
  for(const t of p.texts){assert.ok(t.size>=1&&t.size<=30&&t.boxWidth>=8&&t.boxWidth<=150,`${L.id} ${s.id} text bounds`);assert.ok(t.top>-5&&t.top<100,`${L.id} ${s.id} "${t.text}" top ${t.top}`)}
  assert.ok(p.texts.some(t=>/Know your numbers/i.test(t.text)),'headline kept word for word');
  assert.doesNotThrow(()=>sanitizeDesign(structuredClone(d),{templateCount}),`${L.id} ${s.id} passes the design rules`);
 }
});

test('the person steps in front of the title on the cover and title-behind layouts',()=>{
 for(const layout of ['cover','behind']){
  const p=compose({layout,fonts:'bodoni',size:'instagram-post',copy:{headline:'Bold move'},picture:pic,person:{src:pic,w:1024,h:1536,fullPage:true}}).pages[0];
  const title=p.texts.findIndex(t=>t.text==='Bold move'),person=p.shapes.findIndex(s=>s.src&&s.w===100);
  assert.ok(p.layerOrder.indexOf('shape:'+person)>p.layerOrder.indexOf('text:'+title),layout);
 }
});

test('the art director\'s answer always becomes 3 different, fresh concepts, keeping the owner\'s words',()=>{
 const raw={concepts:[{layout:'cover',fonts:'bodoni',picture_prompt:'A tailor in a Lagos studio',headline:'AI headline',cta:'Buy'},{layout:'cover',fonts:'bodoni'},{layout:'nonsense',fonts:'??'}]};
 const c=settleConcepts(raw,{copy:{headline:'My own headline',cta:''},history:[{layout:'giant',fonts:'anton'}],random:()=>0});
 assert.equal(c.length,3);
 assert.equal(new Set(c.map(x=>x.layout)).size,3);assert.equal(new Set(c.map(x=>x.fonts)).size,3);
 assert.ok(c.every(x=>x.headline==='My own headline'));
 assert.equal(c[0].cta,'Buy');
 assert.ok(!c.slice(1).some(x=>x.layout==='giant'),'recently used looks are skipped');
 const mine=settleConcepts({concepts:[{layout:'lesson'},{layout:'luxury'},{layout:'editorial'}]},{people:'mine'});
 assert.ok(mine.every(x=>['cover','behind','thumbnail','giant','corner'].includes(x.layout)),'own photo needs a layout that can hold a person');
 const prompt=pictureprompt({...c[0],picture_prompt:'x'.repeat(900)},'instagram-post','none');
 assert.ok(prompt.length<=800&&/No text/.test(prompt)&&/No people/.test(prompt));
});

test('studio API: art director, quality check, 3 pictures, history, and clear refusals',async()=>{
 const dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));const calls=[];
 const aiServer=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;const body=JSON.parse(b);calls.push(body);
  const sys=body.messages[0].content;
  const content=/art director/.test(sys)?JSON.stringify({concepts:[{layout:'cover',fonts:'bodoni',mood:'quiet power',picture_prompt:'A seamstress at dawn in a Lagos atelier, window light',kicker:'New',headline:'Should not be used',support:'Made by hand',cta:'Shop now',why:'Feels like a fashion cover.'},{layout:'giant',fonts:'anton',picture_prompt:'A market at dusk'},{layout:'lesson',fonts:'fraunces',picture_prompt:'A desk with ledgers'}]}):JSON.stringify({reviews:[{index:1,score:6,picture_prompt:'A tailor measuring fabric on a long wooden table, late golden light through tall windows, 50mm lens, quiet focus, dust in the air, real textures of linen and wood',note:'Made the market scene more specific.'}]});
  s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({choices:[{message:{content}}],usage:{prompt_tokens:900,completion_tokens:300},model:'claude/sonnet'}))});
 const aiUrl=(await listen(aiServer))+'/v1';
 const pics=[];
 const fakeFetch=async(url,o)=>{if(String(url).startsWith('https://image.pollinations.ai/')){pics.push(decodeURIComponent(String(url)));return new Response(PNG,{status:200,headers:{'content-type':'image/png'}})}return fetch(url,o)};
 const api=createV1({dataDir:dir,token:'agent-token-abc',fetchImpl:fakeFetch,publishEnv:{AGENT_AI_URL:aiUrl,AGENT_AI_KEY:'k',AGENT_AI_MODELS:'claude/sonnet:0:0',AGENT_AI_BILLING:'subscription'}});
 const server=http.createServer((q,s)=>api.handle(q,s,new URL(q.url,'http://localhost')));const base=(await listen(server))+'/api/v1';
 const h={'content-type':'application/json',authorization:'Bearer agent-token-abc'};
 const post=(p,b)=>fetch(base+p,{method:'POST',headers:h,body:JSON.stringify(b)});
 try{
  const opt=await (await fetch(base+'/studio/options',{headers:h})).json();
  assert.equal(opt.layouts.length,8);assert.ok(opt.brain.on);assert.deepEqual(opt.picture_services,['pollinations']);
  assert.equal((await post('/studio/jobs',{brief:'',size:'instagram-post'})).status,400);
  assert.equal((await post('/studio/jobs',{brief:'Launch',size:'nope'})).status,400);
  assert.match((await (await post('/studio/jobs',{brief:'Launch',size:'instagram-post',picture:{provider:'openai'}})).json()).error,/not set up/);
  const r=await post('/studio/jobs',{brief:'Launch post for a tailoring course',headline:'Cut with confidence',size:'instagram-post',picture:{provider:'pollinations'}});
  assert.equal(r.status,202);const job=await r.json();
  const done=await until(async()=>{const j=await (await fetch(base+'/studio/jobs/'+job.id,{headers:h})).json();return ['done','failed'].includes(j.status)&&j});
  assert.equal(done.status,'done',done.error);
  assert.equal(done.concepts.length,3);
  assert.ok(done.concepts.every(c=>c.headline==='Cut with confidence'),'owner headline kept');
  assert.match(done.concepts[1].picture_prompt,/tailor measuring fabric/,'quality check rewrote a weak picture idea');
  assert.equal(pics.length,3);assert.ok(pics.every(u=>/No text/.test(u)&&u.includes('width=1024&height=1536')));
  const img=await fetch(base+done.pictures[0].url.replace('/api/v1',''),{headers:h});assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/png');
  assert.equal(calls.length,2,'one art-director call and one quality-check call');
  const act=await (await fetch(base+'/activity?agent=spectra',{headers:h})).json();assert.ok(act.activity.some(a=>/Design studio/.test(a.task)));
  const again=await (await fetch(base+'/studio/options',{headers:h})).json();assert.equal(again.recent.length,3);
  assert.equal((await fetch(base+'/studio/jobs/'+job.id,{method:'DELETE',headers:h})).status,200);
  assert.equal((await fetch(base+'/studio/jobs/'+job.id,{headers:h})).status,404);
  assert.equal((await fetch(base+'/magic/catalog',{headers:h})).status,404,'Magic stick is gone');
 }finally{server.close();aiServer.close();api.close?.();await rm(dir,{recursive:true,force:true})}
});

test('fal pictures: right model, shape and key; price shown; unknown models refused',async()=>{
 const {createImageTools}=await import('../image-tools.mjs');
 class InputError extends Error{constructor(m,s=400){super(m);this.status=s}}
 const sent=[];
 const fetchImpl=async(url,o)=>{
  if(String(url).startsWith('https://fal.run/')){sent.push({url:String(url),auth:o.headers.Authorization,body:JSON.parse(o.body)});return new Response(JSON.stringify({images:[{url:'https://v3.fal.media/x.png'}]}),{status:200})}
  if(String(url)==='https://v3.fal.media/x.png')return new Response(PNG,{status:200});
  throw new Error('unexpected '+url);
 };
 const t=createImageTools({fetchImpl,env:{FAL_KEY:'fk',IMAGE_GEN_FREE:'off'},InputError,json:()=>{},body:async()=>({})});
 assert.deepEqual(t.available(),['fal']);
 const a=await t.generate({prompt:'a quiet atelier at dawn',purpose:'picture',aspect:'portrait'},{ws:'main'});
 assert.equal(sent[0].url,'https://fal.run/fal-ai/bytedance/seedream/v4.5/text-to-image');
 assert.equal(sent[0].auth,'Key fk');assert.deepEqual(sent[0].body.image_size,{width:1664,height:2496});
 assert.match(a.cost,/\$0\.04 per picture/);assert.ok(a.image.startsWith('data:image/png;base64,'));
 await t.generate({prompt:'a quiet atelier at dawn',purpose:'picture',aspect:'landscape',provider:'fal',model:'flux-ultra'},{ws:'main'});
 assert.equal(sent[1].body.aspect_ratio,'3:2');assert.equal(sent[1].body.raw,true);
 const n=await t.generate({prompt:'a quiet atelier at dawn',purpose:'picture',provider:'fal',model:'nano-banana-pro'},{ws:'main'});
 assert.match(n.cost,/\$0\.15/);
 await assert.rejects(t.generate({prompt:'x y z',provider:'fal',model:'dalle'},{ws:'main'}),/model must be one of/);
});

test('pictures are kept: reused for free in a new run, survive deleting the run, and own photos can be added',async()=>{
 const dir=await mkdtemp(path.join(process.cwd(),'.gsn-test-'));let calls=0;
 const aiServer=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;calls++;const sys=JSON.parse(b).messages[0].content;
  const content=/art director/.test(sys)?JSON.stringify({concepts:[{layout:'cover',fonts:'bodoni',picture_prompt:'A calm studio with long window light and linen textures on a wooden table'},{layout:'giant',fonts:'anton'},{layout:'luxury',fonts:'cinzel'}]}):JSON.stringify({reviews:[]});
  s.writeHead(200,{'content-type':'application/json'});s.end(JSON.stringify({choices:[{message:{content}}],usage:{prompt_tokens:10,completion_tokens:10}}))});
 const aiUrl=(await listen(aiServer))+'/v1';let painted=0;
 const fakeFetch=async(url,o)=>{if(String(url).startsWith('https://image.pollinations.ai/')){painted++;return new Response(PNG,{status:200})}return fetch(url,o)};
 const api=createV1({dataDir:dir,token:'agent-token-abc',fetchImpl:fakeFetch,publishEnv:{AGENT_AI_URL:aiUrl,AGENT_AI_KEY:'k',AGENT_AI_MODELS:'m:0:0',AGENT_AI_BILLING:'subscription'}});
 const server=http.createServer((q,s)=>api.handle(q,s,new URL(q.url,'http://localhost')));const base=(await listen(server))+'/api/v1';
 const h={'content-type':'application/json',authorization:'Bearer agent-token-abc'};
 const post=(p,b)=>fetch(base+p,{method:'POST',headers:h,body:JSON.stringify(b)});
 const wait=id=>until(async()=>{const j=await (await fetch(base+'/studio/jobs/'+id,{headers:h})).json();return ['done','failed'].includes(j.status)&&j});
 try{
  const first=await (await post('/studio/jobs',{brief:'Launch',size:'instagram-post',picture:{provider:'pollinations'}})).json();
  assert.equal((await wait(first.id)).status,'done');assert.equal(painted,3);
  let kept=(await (await fetch(base+'/pictures',{headers:h})).json()).pictures;assert.equal(kept.length,3);
  assert.equal((await fetch(base+'/studio/jobs/'+first.id,{method:'DELETE',headers:h})).status,200);
  kept=(await (await fetch(base+'/pictures',{headers:h})).json()).pictures;assert.equal(kept.length,3,'deleting a run keeps its pictures');
  assert.equal((await fetch(base+kept[0].url.replace('/api/v1',''),{headers:h})).status,200);
  const opt=await (await fetch(base+'/studio/options',{headers:h})).json();assert.equal(opt.kept,3);
  const before=calls;
  const again=await (await post('/studio/jobs',{brief:'Second post',size:'instagram-square',picture:{provider:'kept',ids:[kept[1].id]}})).json();
  const done=await wait(again.id);assert.equal(done.status,'done',done.error);
  assert.equal(painted,3,'no new pictures painted');assert.equal(calls-before,1,'only the art director runs');
  assert.ok(done.pictures.every(p=>p.provider==='kept'&&/Free/.test(p.cost)));
  assert.equal((await post('/studio/jobs',{brief:'x',size:'instagram-post',picture:{provider:'kept',ids:[]}})).status,400);
  const own=await post('/pictures',{image:'data:image/png;base64,'+PNG.toString('base64'),name:'me.png'});assert.equal(own.status,201);
  assert.equal((await fetch(base+'/pictures/'+kept[2].id,{method:'DELETE',headers:h})).status,200);
  assert.equal((await (await fetch(base+'/pictures',{headers:h})).json()).pictures.length,3);
 }finally{server.close();aiServer.close();api.close?.();await rm(dir,{recursive:true,force:true})}
});

test('three full-picture posters are never all you get: one becomes an editorial or lesson page',()=>{
 const c=settleConcepts({concepts:[{layout:'cover'},{layout:'giant'},{layout:'luxury'}]},{copy:{}});
 assert.equal(c[2].layout,'editorial');
 const l=settleConcepts({concepts:[{layout:'cover'},{layout:'giant'},{layout:'luxury',support:'One | Two | Three'}]},{copy:{}});
 assert.equal(l[2].layout,'lesson');
 assert.equal(new Set(c.map(x=>x.layout)).size,3);
});

test('carousels: 1, 3, 5 or 7 pages, every page valid and nothing runs off, points fill missing pages',async()=>{
 const {composeCarousel,carouselIssues}=await import('../premium-layouts.mjs');
 const templateCount=templateCatalog().length;
 for(const L of LAYOUTS)for(const s of SIZES)for(const n of [3,5,7]){
  const o={layout:L.id,fonts:'playfair',size:s.id,pages:n,copy:{headline:'Know your numbers',cta:'Join the class',handle:'@gsnworld'},ctaTitle:'Ready to grow with confidence?',slides:Array.from({length:n-2},(_,i)=>({title:'Track every naira that comes in '+i,body:'Write down every sale and every cost for 30 days. You will see exactly where money leaks and what to fix first.'})),picture:pic,pool:[{src:pic},{src:pic}]};
  const d=composeCarousel(o);
  assert.equal(d.pages.length,s.id==='youtube-thumbnail'?1:n,`${L.id} ${s.id} ${n}`);
  assert.deepEqual(carouselIssues(o),[],`${L.id} ${s.id} ${n}`);
  assert.doesNotThrow(()=>sanitizeDesign(structuredClone(d),{templateCount}));
 }
 const c=settleConcepts({concepts:[{layout:'cover',slides:[{title:'From the AI',body:'Body'}]}]},{copy:{support:'One | Two | Three'},pages:5});
 assert.deepEqual(c[0].slides.map(x=>x.title),['From the AI','Two','Three']);
 assert.equal(settleConcepts({},{pages:1})[0].slides.length,0);
});
