/* Reads an agent's answer for the Ideas tab: finds the JSON in the reply (even inside a code fence or with extra words),
   keeps 1 to 5 ideas, trims every field to the studio's limits and keeps only real http(s) links.
   If research was on but no real sources came back, the result is honestly marked as not researched. */
const LIMITS={title:120,angle:500,hook:240,why_it_works:500,format:60,review_note:300};
const cut=(v,n)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
const goodUrl=u=>typeof u==='string'&&/^https?:\/\/[^\s]+$/i.test(u)&&u.length<=500;

/** Finds the JSON object in the agent's reply (it may wrap it in a code fence or add a sentence). */
export function extractJson(text){
 const s=String(text??'').trim();
 const fenced=s.match(/```(?:json)?\s*([\s\S]*?)```/i);
 const body=fenced?fenced[1]:s;
 const start=body.indexOf('{'),end=body.lastIndexOf('}');
 if(start<0||end<=start)throw new Error('The agent did not reply with JSON.');
 return JSON.parse(body.slice(start,end+1));
}

/** Turns the agent's reply into the exact result the studio accepts: 1 to 5 ideas, fields within limits, real links only. */
export function toResult(reply,request){
 const data=typeof reply==='string'?extractJson(reply):reply;
 if(data?.status==='failed')return {status:'failed',error:cut(data.error||'The agent could not finish.',500)};
 const list=Array.isArray(data?.ideas)?data.ideas:[];
 const ideas=list.filter(i=>i&&i.title&&i.angle&&i.hook).slice(0,5).map(i=>({
  title:cut(i.title,LIMITS.title),angle:cut(i.angle,LIMITS.angle),hook:cut(i.hook,LIMITS.hook),
  why_it_works:cut(i.why_it_works,LIMITS.why_it_works),format:cut(i.format,LIMITS.format),review_note:cut(i.review_note,LIMITS.review_note),
  sources:(Array.isArray(i.sources)?i.sources:[]).filter(x=>goodUrl(x?.url)).slice(0,6).map(x=>({title:cut(x.title||x.url,200),url:x.url}))
 }));
 if(!ideas.length)throw new Error('The agent replied without any usable ideas.');
 const hasSources=ideas.some(i=>i.sources.length);
 // Deep research on but no real sources came back: say so honestly instead of pretending it was researched.
 const searched=!!request?.perplexity&&hasSources&&data.searched!==false;
 if(!searched)for(const i of ideas)i.sources=[];
 return {ideas,searched};
}
