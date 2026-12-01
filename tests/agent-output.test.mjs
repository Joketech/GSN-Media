import test from 'node:test';
import assert from 'node:assert/strict';
import {extractJson,toResult} from '../agent-output.mjs';

const idea=(n,url)=>({title:'Idea '+n,angle:'Angle '+n,hook:'Hook '+n,why_it_works:'Because',format:'carousel',sources:url?[{title:'Source '+n,url}]:[]});

test('reads JSON even inside a code fence or with extra words',()=>{
 assert.deepEqual(extractJson('Here you go:\n```json\n{"a":1}\n```'),{a:1});
 assert.deepEqual(extractJson('Sure! {"ideas":[]} hope it helps'),{ideas:[]});
 assert.throws(()=>extractJson('no json here'),/did not reply with JSON/);
});

test('result is trimmed to the studio limits and keeps only real links',()=>{
 const long='x'.repeat(900);
 const r=toResult({searched:true,ideas:[{...idea(1),title:long,sources:[{title:'ok',url:'https://a.com'},{title:'bad',url:'javascript:alert(1)'}]},idea(2),idea(3),idea(4),idea(5),idea(6)]},{perplexity:true});
 assert.equal(r.ideas.length,5);assert.equal(r.ideas[0].title.length,120);assert.deepEqual(r.ideas[0].sources,[{title:'ok',url:'https://a.com'}]);assert.equal(r.searched,true);
 assert.equal(toResult({ideas:[idea(1)]},{perplexity:true}).searched,false,'research on but no sources: honestly not searched');
 const off=toResult({searched:true,ideas:[idea(1,'https://a.com')]},{perplexity:false});assert.equal(off.searched,false);assert.deepEqual(off.ideas[0].sources,[]);
 assert.deepEqual(toResult('{"status":"failed","error":"Search down"}',{}),{status:'failed',error:'Search down'});
 assert.throws(()=>toResult({ideas:[]},{}),/without any usable ideas/);
});
