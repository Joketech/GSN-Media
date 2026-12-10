'use strict';
/* Design studio tab. You describe the design; Spectra (the art director) makes 3 different premium concepts,
   a quality check reviews them, the picture maker paints one cinematic picture for each, and the studio sets
   real, editable lettering on top. Every option opens in the normal editor. */
const DesignStudio=(()=>{
 const {esc,api,toast}=App;
 const PEOPLE_FRONT=['cover','behind','thumbnail'];
 const S={opt:null,pics:null,lib:null,form:{brief:'',headline:'',support:'',cta:'',kicker:'',size:'instagram-post',people:'none',provider:'',model:'',falModel:'',quality:'medium',keptIds:[],pages:5},kept:[],photo:null,job:null,results:[],jobs:[],msg:''};
 let host=null,poll=0,seq=0;

 const sizeOf=id=>S.opt.sizes.find(s=>s.id===id)||S.opt.sizes[0];
 const layoutName=id=>S.opt.layouts.find(l=>l.id===id)?.name||id;
 const pairName=id=>(S.opt.font_pairs.find(f=>f.id===id)?.name||id).replace(/\s*\(.*\)$/,'');

 function html(){
  return `<section class="hello"><h1>Design studio</h1><span class="ds-tag">3 premium options every time</span></section><div id="dsHost" class="ds"><p class="hint">Loading…</p></div>`;
 }
 async function mount(el){
  host=el;
  try{
   [S.opt,S.pics]=await Promise.all([api('/studio/options'),api('/images/status')]);
   S.lib??=await import('/premium-layouts.mjs');
   const f=S.form;
   if(f.provider!=='kept'&&(!f.provider||!S.opt.picture_services.includes(f.provider)))f.provider=['fal','openai','pollinations'].find(x=>S.opt.picture_services.includes(x))||'';
   if(!f.model)f.model=S.pics.openai?.default_model||'';
   if(!f.falModel)f.falModel=S.pics.fal?.default_model||'seedream-4.5';
   [S.jobs,S.kept]=await Promise.all([api('/studio/jobs').then(r=>r.jobs),api('/pictures').then(r=>r.pictures)]);
   f.keptIds=f.keptIds.filter(id=>S.kept.some(k=>k.id===id));if(f.provider==='kept'&&!S.kept.length)f.provider='';
  }catch(e){if(host)host.innerHTML=`<p class="empty">${esc(e.message)}</p>`;return}
  draw();
  const live=S.jobs.find(j=>['queued','working'].includes(j.status));
  if(live&&!S.job){S.job=live;watch()}
  else if(S.job){if(S.job.status==='done'&&!S.results.length)build();else watch()}
  // Coming back to the tab (or after a refresh): your latest finished designs are shown again, free.
  else{const last=S.jobs.find(j=>j.status==='done');if(last){S.job=last;draw();build()}}
 }
 function stop(){clearTimeout(poll);host=null;seq++}

 // ----- What it costs, said plainly before anything is pressed.
 function costLine(){
  const f=S.form;
  if(f.provider==='kept')return f.keptIds.length?`Pictures: free. Uses ${f.keptIds.length===1?'1 picture':f.keptIds.length+' pictures'} you already have${f.keptIds.length<3?', shared across the 3 designs':''}.`:'Pick 1 to 3 of your kept pictures below. Free.';
  if(f.provider==='pollinations')return 'Pictures: free (Pollinations). Quality varies, and your picture description is sent to the Pollinations website.';
  if(f.provider==='fal'){const m=(S.pics.fal?.models||[]).find(x=>x.id===f.falModel);return m?`Pictures: this run makes 3 with ${m.label}. $${(m.price*3).toFixed(2)} in total ($${m.price.toFixed(2)} each), charged to your fal account.`:''}
  if(f.provider==='openai'){const t=S.pics.openai?.costs?.[f.model]?.[f.quality]||'';const each=/gpt-image-1\.5/.test(f.model)?{low:0.013,medium:0.05,high:0.2}[f.quality]:null;return `Pictures: this run makes 3. ${each?`About $${(each*3).toFixed(2)} in total (${'$'+each} each). `:''}${t}`}
  return 'No picture service is set up on this server yet.';
 }
 const brainLine=()=>S.opt.brain.on?(S.opt.brain.subscription?'Art director and quality check: on your Claude subscription, no extra charge.':`Art director and quality check: ${esc(S.opt.brain.label)}.`):'The AI brain is off. Switch it on in Settings first: the art director needs it.';

 function formHtml(){
  const f=S.form,svc=S.opt.picture_services;
  const chips=(name,list,cur)=>list.map(([id,l])=>`<button class="chip" data-${name}="${id}" aria-pressed="${String(id)===String(cur)}">${esc(l)}</button>`).join('');
  return `<div class="ds-form">
   <div class="ds-f"><label for="dsBrief">What is this design for?</label><textarea id="dsBrief" rows="3" maxlength="600" placeholder="e.g. Launch post for our new 6-week bookkeeping course for small business owners. Calm, trustworthy, premium.">${esc(f.brief)}</textarea></div>
   <div class="ds-row">
    <div class="ds-f"><label for="dsHead">Headline <small>(leave empty and the art director writes one)</small></label><input id="dsHead" maxlength="110" value="${esc(f.headline)}" placeholder="e.g. Know your numbers"></div>
    <div class="ds-f"><label for="dsKick">Small top line <small>(optional)</small></label><input id="dsKick" maxlength="40" value="${esc(f.kicker)}" placeholder="e.g. New course"></div>
   </div>
   <div class="ds-row">
    <div class="ds-f"><label for="dsSup">Supporting line or 3 points <small>(separate points with |)</small></label><input id="dsSup" maxlength="240" value="${esc(f.support)}" placeholder="e.g. Track cash | Price with profit | Pay yourself first"></div>
    <div class="ds-f"><label for="dsCta">Call to action <small>(optional)</small></label><input id="dsCta" maxlength="30" value="${esc(f.cta)}" placeholder="e.g. Join the class"></div>
   </div>
   <div class="ds-f"><label>Size</label><div class="ds-chips">${chips('size',S.opt.sizes.map(s=>[s.id,s.name]),f.size)}</div></div>
   ${f.size==='youtube-thumbnail'?'':`<div class="ds-f"><label>Pages <small>(a carousel: cover, one page per point, then your call to action)</small></label><div class="ds-chips">${chips('pages',[[1,'1 page'],[3,'3 pages'],[5,'5 pages'],[7,'7 pages']],f.pages)}</div>${f.pages>1?'<p class="hint">The inside pages reuse this run\'s pictures, so a carousel costs the same as a single post.</p>':''}</div>`}
   <div class="ds-f"><label>People</label><div class="ds-chips">${chips('people',[['none','No people'],['ai','A person made by AI'],['mine','My own photo']],f.people)}</div>
    ${f.people==='mine'?`<div class="ds-photo">${S.photo?`<span class="ds-cut"><img src="${S.photo.src}" alt="Your cut-out photo"></span><button class="btn-light" data-act="nophoto">Remove</button>`:`<input type="file" id="dsPhoto" accept="image/*"><small>The background is removed for you, and you are placed in front of the title.</small>`}</div>`:''}
    ${f.people==='ai'?'<p class="hint">On cover, title-behind and thumbnail layouts the person steps in front of the headline.</p>':''}</div>
   <div class="ds-f"><label>Pictures</label><div class="ds-chips">${S.kept.length?`<button class="chip" data-prov="kept" aria-pressed="${f.provider==='kept'}">My pictures (free)</button>`:''}${svc.includes('fal')?`<button class="chip" data-prov="fal" aria-pressed="${f.provider==='fal'}">Premium (fal)</button>`:''}${svc.includes('openai')?`<button class="chip" data-prov="openai" aria-pressed="${f.provider==='openai'}">Premium (OpenAI)</button>`:''}${svc.includes('pollinations')?`<button class="chip" data-prov="pollinations" aria-pressed="${f.provider==='pollinations'}">Free</button>`:''}</div>
    ${f.provider==='kept'?`<div class="ds-kept">${S.kept.slice(0,30).map(k=>`<button data-kpick="${k.id}" aria-pressed="${f.keptIds.includes(k.id)}" title="${esc(k.name||k.prompt||'Kept picture')}"><img src="${k.url}" alt="" loading="lazy"></button>`).join('')}</div>`:''}
    ${f.provider==='fal'?`<div class="ds-tight"><select id="dsFal" aria-label="Picture model">${(S.pics.fal?.models||[]).map(m=>`<option value="${m.id}" ${m.id===f.falModel?'selected':''}>${esc(m.label)}: $${m.price.toFixed(2)} each · ${esc(m.note)}</option>`).join('')}</select></div>`:''}
    ${f.provider==='openai'?`<div class="ds-row ds-tight"><select id="dsModel" aria-label="Picture model">${S.pics.openai.models.map(m=>`<option ${m===f.model?'selected':''}>${esc(m)}</option>`).join('')}</select><select id="dsQual" aria-label="Picture quality">${S.pics.openai.qualities.map(q=>`<option value="${q}" ${q===f.quality?'selected':''}>${q[0].toUpperCase()+q.slice(1)} quality</option>`).join('')}</select></div>`:''}
    <p class="ds-cost">${esc(costLine())}</p></div>
   <p class="ds-cost">${brainLine()}</p>
   <div class="ds-actions"><button class="btn-maroon" id="dsGo" ${S.opt.brain.on&&(svc.length||S.kept.length)?'':'disabled'}>Create 3 designs</button></div>
   <p class="ds-msg" id="dsMsg" role="status">${esc(S.msg)}</p>
  </div>`;
 }

 const STEPS=[['directing','Art director is planning 3 concepts'],['reviewing','Quality check'],['pictures','Painting the pictures'],['composing','Setting the lettering'],['done','Ready']];
 function progressHtml(){
  const j=S.job;if(!j)return '';
  if(j.status==='failed')return `<div class="ds-progress ds-bad"><b>That run did not finish.</b> ${esc(j.error||'')}</div>`;
  const step=j.status==='done'?(S.results.length?'done':'composing'):j.step==='queued'?'directing':j.step;
  const at=STEPS.findIndex(s=>s[0]===step);
  const pics=(j.pictures||[]).filter(p=>p&&p.url).length;
  return `<ol class="ds-progress">${STEPS.map(([id,l],i)=>`<li class="${i<at?'ok':i===at?'now':''}">${esc(id==='pictures'&&j.picture?.provider==='kept'?'Using your kept pictures':l)}${id==='pictures'&&i===at?` (${pics} of 3)`:''}</li>`).join('')}</ol>`;
 }

 function resultsHtml(){
  if(!S.results.length)return '';
  const paid=S.job?.picture?.provider&&S.job.picture.provider!=='kept';
  return `${paid?'<p class="ds-keep">All 3 pictures are kept in <a href="#pictures">My pictures</a>. Use them again any time for free.</p>':''}<div class="ds-results">${S.results.map((r,i)=>`<article class="ds-opt">
   <div><div class="ds-prev" data-prev="${i}"></div>${r.design&&r.design.pages.length>1?`<div class="ds-pager"><button class="btn-light" data-pg="${i}" data-d="-1" aria-label="Previous page" ${r.page?'':'disabled'}>‹</button><span>Page ${(r.page||0)+1} of ${r.design.pages.length}</span><button class="btn-light" data-pg="${i}" data-d="1" aria-label="Next page" ${(r.page||0)<r.design.pages.length-1?'':'disabled'}>›</button></div>`:''}</div>
   <div class="ds-meta"><b>Option ${i+1} · ${esc(layoutName(r.layout))}</b><small>${esc(pairName(r.fonts))}${r.concept.mood?' · '+esc(r.concept.mood):''}</small>
    ${r.concept.why?`<p>${esc(r.concept.why)}</p>`:''}${r.concept.review?`<p class="ds-rev">Quality check${r.concept.score?` ${r.concept.score}/10`:''}: ${esc(r.concept.review)}</p>`:''}${r.note?`<p class="ds-rev">${esc(r.note)}</p>`:''}
    <div class="ds-actions"><button class="btn-maroon" data-open="${i}">Open in editor</button><button class="btn-light" data-swap="${i}" title="Free: same picture, different layout">Another layout</button><button class="btn-light" data-font="${i}" title="Free: different fonts">Other fonts</button></div></div></article>`).join('')}</div>`;
 }

 function historyHtml(){
  const done=S.jobs.filter(j=>j.status==='done'&&j.id!==S.job?.id).slice(0,8);
  if(!done.length)return '';
  return `<details class="ds-hist" open><summary>Earlier runs (${done.length}): press one to see its 3 designs again, free</summary><ul>${done.map(j=>`<li><button class="linklike" data-load="${j.id}">${esc(j.copy?.headline||j.brief).slice(0,70)}</button><small>${esc(App.ago(j.created_at))}</small><button class="btn-light" data-del="${j.id}" aria-label="Delete this run">Delete</button></li>`).join('')}</ul></details>`;
 }

 function draw(){
  if(!host)return;
  host.innerHTML=`<div class="ds-cols"><div>${formHtml()}${historyHtml()}</div><div class="ds-side" id="dsSide">${progressHtml()}${resultsHtml()}${!S.job&&!S.results.length?`<div class="ds-empty"><b>Three directions, every time.</b><p>A magazine cover, a giant poster, an editorial page, a luxury frame, a lesson post, a bold thumbnail… The art director picks three different ones for your brief and never repeats a look your brand used recently.</p></div>`:''}</div></div>`;
  wire();paintAll();
 }
 const side=()=>{const el=host?.querySelector('#dsSide');if(el){el.innerHTML=progressHtml()+resultsHtml();paintAll()}};

 function wire(){
  host.onclick=async e=>{
   const b=e.target.closest('button');if(!b)return;
   const f=S.form;
   if(b.dataset.size){f.size=b.dataset.size;return draw()}
   if(b.dataset.pages){f.pages=Number(b.dataset.pages);return draw()}
   if(b.dataset.people){f.people=b.dataset.people;return draw()}
   if(b.dataset.prov){f.provider=b.dataset.prov;return draw()}
   if(b.dataset.kpick){const id=b.dataset.kpick,i=f.keptIds.indexOf(id);if(i>=0)f.keptIds.splice(i,1);else if(f.keptIds.length<3)f.keptIds.push(id);else return msg('Pick up to 3 pictures.');msg('');return draw()}
   if(b.dataset.act==='nophoto'){S.photo=null;return draw()}
   if(b.id==='dsGo')return create();
   if(b.dataset.open)return open(Number(b.dataset.open));
   if(b.dataset.pg){const r=S.results[+b.dataset.pg];if(r?.design){r.page=Math.max(0,Math.min(r.design.pages.length-1,(r.page||0)+Number(b.dataset.d)));side()}return}
   if(b.dataset.swap)return swap(Number(b.dataset.swap),'layout');
   if(b.dataset.font)return swap(Number(b.dataset.font),'fonts');
   if(b.dataset.load){S.job=await api('/studio/jobs/'+b.dataset.load);S.results=[];draw();return build()}
   if(b.dataset.del){try{await api('/studio/jobs/'+b.dataset.del,{method:'DELETE'});S.jobs=S.jobs.filter(j=>j.id!==b.dataset.del);draw()}catch(err){toast(err.message)}}
  };
  host.oninput=e=>{const t=e.target,k={dsBrief:'brief',dsHead:'headline',dsSup:'support',dsCta:'cta',dsKick:'kicker'}[t.id];if(k)S.form[k]=t.value};
  host.onchange=async e=>{
   const t=e.target;
   if(t.id==='dsModel'){S.form.model=t.value;return draw()}
   if(t.id==='dsFal'){S.form.falModel=t.value;return draw()}
   if(t.id==='dsQual'){S.form.quality=t.value;return draw()}
   if(t.id==='dsPhoto'&&t.files[0]){msg('Removing the background from your photo…');try{S.photo=await cutPerson(await shrink(t.files[0],1600));msg('')}catch(err){msg(err.message)}draw()}
  };
 }
 const msg=t=>{S.msg=t;const m=host?.querySelector('#dsMsg');if(m)m.textContent=t};

 async function create(){
  const f=S.form;
  if(!f.brief.trim())return msg('Say what the design is for first.');
  if(f.people==='mine'&&!S.photo)return msg('Add your photo, or choose another People option.');
  if(f.provider==='kept'&&!f.keptIds.length)return msg('Pick 1 to 3 of your kept pictures first.');
  const go=host.querySelector('#dsGo');go.disabled=true;msg('');
  try{
   S.job=await api('/studio/jobs',{method:'POST',body:{brief:f.brief,headline:f.headline,support:f.support,cta:f.cta,kicker:f.kicker,size:f.size,pages:f.size==='youtube-thumbnail'?1:f.pages,people:f.people,picture:f.provider==='kept'?{provider:'kept',ids:f.keptIds}:f.provider==='fal'?{provider:'fal',model:f.falModel}:f.provider==='openai'?{provider:'openai',model:f.model,quality:f.quality}:{provider:f.provider}}});
   S.results=[];S.jobs=[S.job,...S.jobs];draw();watch();
  }catch(e){msg(e.message);go.disabled=false}
 }
 function watch(){
  clearTimeout(poll);const my=seq;
  poll=setTimeout(async()=>{
   if(!host||my!==seq||!S.job)return;
   try{S.job=await api('/studio/jobs/'+S.job.id)}catch{}
   if(!host||my!==seq)return;
   if(S.job.status==='done'){S.jobs=S.jobs.map(j=>j.id===S.job.id?S.job:j);side();return build()}
   side();if(S.job.status!=='failed')watch();else{const go=host.querySelector('#dsGo');if(go)go.disabled=false}
  },2500);
 }

 // ----- Pictures: fetched from the studio, then shrunk to the design format's limit (1.3 MB) in the browser.
 const loadImg=src=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(Error('That picture could not be opened.'));i.src=src});
 async function squeeze(img,max=1600,limit=1_300_000){
  for(let m=max,q=.86;m>=320;){
   const k=Math.min(1,m/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
   c.getContext('2d').drawImage(img,0,0,c.width,c.height);
   let out=c.toDataURL('image/webp',q);if(!out.startsWith('data:image/webp'))out=c.toDataURL('image/png');
   if(out.length<limit)return {src:out,w:c.width,h:c.height};
   if(q>.56)q-=.1;else m=Math.round(m*.82);
  }
  throw Error('That picture is too large.');
 }
 async function shrink(file,max){const u=URL.createObjectURL(file);try{return await squeeze(await loadImg(u),max)}finally{URL.revokeObjectURL(u)}}
 // The picture is cropped to the page's exact shape first, so the smooth shading and the person cut-out line up perfectly.
 async function fetchPic(url,ratio){
  const r=await fetch(url,{headers:App.wsHeaders()});if(!r.ok)throw Error('A picture could not be loaded.');
  const u=URL.createObjectURL(await r.blob());
  try{
   const img=await loadImg(u),w=img.width,h=img.height,cw=Math.min(w,h*ratio),ch=Math.min(h,w/ratio),c=document.createElement('canvas');
   c.width=Math.round(cw);c.height=Math.round(ch);c.getContext('2d').drawImage(img,(w-cw)/2,(h-ch)/2,cw,ch,0,0,c.width,c.height);
   return await squeeze(c);
  }finally{URL.revokeObjectURL(u)}
 }
 // Smooth cinematic shading painted into the picture (an even gradient, no visible steps).
 async function bake(pic,fades){
  const img=await loadImg(pic.src),c=document.createElement('canvas');c.width=img.width;c.height=img.height;
  const x=c.getContext('2d');x.drawImage(img,0,0);
  const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)).join(',');
  for(const f of fades){
   const g=x.createLinearGradient(0,f.from/100*c.height,0,f.to/100*c.height);
   for(let i=0;i<=10;i++){const t=i/10;g.addColorStop(t,`rgba(${rgb(f.colour)},${(f.alpha*Math.pow(1-t,1.7)).toFixed(3)})`)}
   x.fillStyle=g;x.fillRect(0,0,c.width,c.height);
  }
  return (await squeeze(c)).src;
 }
 async function cutPerson(pic,fullPage=false){
  const r=await api('/cutout',{method:'POST',body:{image:pic.src,engine:'people'}});
  const c=(r.candidates||[]).find(x=>x.suggested)||(r.candidates||[])[0];
  if(!c?.png_base64)throw Error('No person was found in that picture.');
  const out=await squeeze(await loadImg('data:image/png;base64,'+c.png_base64));
  return {...out,fullPage};
 }

 const brandOf=()=>{const c=S.opt.brand||{},pal=(c.palette||[]).filter(x=>x.toLowerCase()!==String(c.accent).toLowerCase());return {accent:c.accent||'#FA754E',accent2:pal[0]||'#54B77D',handle:c.handle||''}};
 // Smaller copies of this run's pictures for the inside pages, so a 7-page carousel stays well inside the design size limit.
 async function smallOf(r){if(!r.picture)return null;if(!r.small){try{r.small=await squeeze(await loadImg(r.picture.src),1200,420_000)}catch{r.small=null}}return r.small}
 async function render(r,list=S.results){
  const c=r.concept,b=brandOf(),pages=S.job.pages||1,carousel=pages>1&&S.job.size!=='youtube-thumbnail';
  let pool=[];
  if(carousel){const own=list.indexOf(r),all=[];for(const x of list)all.push(await smallOf(x));pool=[...all.slice(Math.max(0,own)),...all.slice(0,Math.max(0,own))].filter(Boolean)}
  // On a carousel the points live on the inside pages, so the cover keeps only a short supporting line.
  const support=carousel&&c.support.includes('|')?'':c.support;
  const d=S.lib.composeCarousel({layout:r.layout,fonts:r.fonts,size:S.job.size,pages:carousel?pages:1,slides:c.slides||[],ctaTitle:c.cta_title,pool,copy:{kicker:c.kicker,headline:c.headline,support,cta:c.cta,handle:b.handle},accent:b.accent,accent2:b.accent2,picture:r.picture?.src||null,person:r.person||null,overlay:c.overlay,side:c.side,bake:true});
  r.page=Math.min(r.page||0,d.pages.length-1);
  if(d.fades&&r.picture&&d.pages[0].pageImage){try{d.pages[0].pageImage=await bake(r.picture,d.fades)}catch{}}
  r.design=d;return d;
 }

 async function build(){
  const j=S.job,my=seq;if(!j||j.status!=='done')return;
  const out=[];
  for(let i=0;i<(j.concepts||[]).length;i++){
   const c=j.concepts[i],p=j.pictures?.[i];
   if(!p?.url){out.push({concept:c,layout:c.layout,fonts:c.fonts,picture:null,note:`No picture for this option: ${p?.error||'the picture service failed'}.`});continue}
   const r={concept:c,layout:c.layout,fonts:c.fonts,picture:null,person:null,cutout:null};
   try{const sz=App.preset(j.size);r.picture=await fetchPic(p.url,sz?sz.w/sz.h:1)}catch(e){r.note=e.message}
   out.push(r);
  }
  if(!host||my!==seq)return;
  for(const r of out)await render(r,out);
  if(!host||my!==seq)return;
  S.results=out;side();
  // People: your own photo, or the AI person cut out of its own picture so they step in front of the title.
  for(const r of out){
   try{
    if(j.people==='mine'&&S.photo)r.person=S.photo;
    else if(j.people==='ai'&&r.picture&&PEOPLE_FRONT.includes(r.layout)){r.cutout=await cutPerson(r.picture,true);r.person=r.cutout}
   }catch(e){r.note='The person could not be lifted in front of the title this time, so the picture is used as it is.'}
   if(!host||my!==seq)return;
  }
  for(const r of out)if(r.person)await render(r,out);
  if(host&&my===seq)side();
 }

 async function paintAll(){
  const my=seq;
  for(const box of host?.querySelectorAll('[data-prev]')||[]){
   const r=S.results[Number(box.dataset.prev)];if(!r)continue;
   if(!r.design)continue;
   const pr=App.preset(r.design.platform);if(!pr)continue;
   const d={...r.design,ratio:pr.ratio,size:{w:pr.w,h:pr.h},brand:{name:'GSN',handle:'GSN'}};
   box.style.aspectRatio=pr.ratio;box.innerHTML='<div class="ds-inner"></div>';
   try{await KitHost.mount(box.firstChild,KitHost.pageHtml(d,r.page||0))}catch{}
   if(my!==seq)return;
  }
 }

 // Free changes: same picture, a fresh layout or font pair the other options are not using.
 async function swap(i,what){
  const r=S.results[i];if(!r)return;
  if(what==='layout'){
   const sz=App.preset(S.job.size),wide=sz&&sz.w/sz.h>1.4;
   const ids=S.opt.layouts.map(l=>l.id).filter(id=>!S.results.some(x=>x.layout===id)&&(id!=='thumbnail'||wide)&&(S.job.people!=='mine'||['cover','behind','thumbnail','giant','corner'].includes(id)));
   if(!ids.length)return;r.layout=ids[Math.floor(Math.random()*ids.length)];
   if(S.job.people==='ai'&&!r.cutout&&PEOPLE_FRONT.includes(r.layout)&&r.picture){cutPerson(r.picture,true).then(async c=>{r.cutout=c;r.person=c;await render(r);side()}).catch(()=>{})}
   r.person=S.job.people==='mine'?S.photo:PEOPLE_FRONT.includes(r.layout)?r.cutout:null;
  }else{
   const ids=S.opt.font_pairs.map(f=>f.id).filter(id=>!S.results.some(x=>x.fonts===id));
   r.fonts=ids[Math.floor(Math.random()*ids.length)];
  }
  render(r).then(side);
 }

 async function open(i){
  const r=S.results[i];if(!r?.design)return;
  try{const d=await api('/designs',{method:'POST',body:r.design});toast('Saved to My designs. Opening the editor.');location.hash='#editor/'+d.id}
  catch(e){toast(e.message)}
 }

 // From the My pictures tab: start a design with pictures you already have.
 function useKept(ids){S.form.provider='kept';S.form.keptIds=ids.slice(0,3);location.hash='#design'}
 return {html,mount,stop,useKept};
})();
