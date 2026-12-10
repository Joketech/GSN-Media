'use strict';
/* My pictures tab: every picture the Design studio paid for is kept here (and any photo you add), so it can be
   used again for free: in a new Design studio run, in the editor, or downloaded. */
const MyPictures=(()=>{
 const {esc,api,toast}=App;
 let host=null,pics=[],pick=new Set(),busy=false;
 const html=()=>`<section class="hello"><h1>My pictures</h1><span class="ds-tag">Use again, free</span></section><div id="mpHost"><p class="hint">Loading…</p></div>`;
 async function mount(el){host=el;pick=new Set();try{pics=(await api('/pictures')).pictures}catch(e){host.innerHTML=`<p class="empty">${esc(e.message)}</p>`;return}draw()}
 function stop(){host=null}
 const label=p=>p.provider==='upload'?'Your photo':p.provider==='kept'?'Kept':`Made with ${p.model||p.provider}`;
 function draw(){
  if(!host)return;
  host.innerHTML=`<div class="mp-bar"><p>Every picture you paid for is kept here. Pick 1 to 3 and press <b>Use in Design studio</b>, and nothing is charged again. In the editor, use <b>Uploads → My pictures</b>.</p>
   <div class="ds-actions"><button class="btn-maroon" id="mpUse" ${pick.size?'':'disabled'}>Use in Design studio${pick.size?` (${pick.size})`:''}</button><label class="btn-light mp-add">Add my own photos<input type="file" id="mpFile" accept="image/*" multiple hidden></label></div></div>
   ${pics.length?`<div class="mp-grid">${pics.map(p=>`<figure class="mp-card ${pick.has(p.id)?'on':''}"><button class="mp-img" data-pick="${p.id}" aria-pressed="${pick.has(p.id)}" aria-label="Choose this picture"><img src="${p.url}" alt="${esc(p.name||p.prompt||'Kept picture')}" loading="lazy"></button>
    <figcaption><small>${esc(label(p))} · ${esc(App.ago(p.created_at))}</small><span><a class="btn-light" href="${p.url}" download="gsn-picture-${p.id.slice(0,8)}.${p.url&&p.type==='image/png'?'png':p.type==='image/webp'?'webp':'jpg'}">Download</a><button class="btn-light" data-del="${p.id}">Delete</button></span></figcaption></figure>`).join('')}</div>`
   :`<div class="ds-empty"><b>No pictures yet.</b><p>Pictures made in the Design studio are kept here automatically. You can also add your own photos.</p></div>`}`;
 }
 async function add(files){
  if(busy)return;busy=true;
  for(const f of files){
   try{
    const u=URL.createObjectURL(f);const img=new Image();img.src=u;await img.decode();URL.revokeObjectURL(u);
    const k=Math.min(1,2400/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    let q=.9,d=c.toDataURL('image/jpeg',q);while(d.length>11e6&&q>.5){q-=.1;d=c.toDataURL('image/jpeg',q)}
    pics.unshift(await api('/pictures',{method:'POST',body:{image:d,name:f.name.slice(0,80)}}));
   }catch(e){toast(e.message)}
  }
  busy=false;draw();
 }
 document.addEventListener('click',async e=>{
  if(!host||!host.contains(e.target))return;
  const b=e.target.closest('[data-pick],[data-del],#mpUse');if(!b)return;
  if(b.dataset.pick){const id=b.dataset.pick;if(pick.has(id))pick.delete(id);else if(pick.size<3)pick.add(id);else return toast('Pick up to 3 pictures.');return draw()}
  if(b.dataset.del){if(!confirm('Delete this picture for good? Designs that already use it keep their copy.'))return;try{await api('/pictures/'+b.dataset.del,{method:'DELETE'});pics=pics.filter(p=>p.id!==b.dataset.del);pick.delete(b.dataset.del);draw()}catch(err){toast(err.message)}return}
  if(b.id==='mpUse')DesignStudio.useKept([...pick]);
 });
 document.addEventListener('change',e=>{if(host&&e.target.id==='mpFile'&&e.target.files.length)add([...e.target.files])});
 return {html,mount,stop};
})();
