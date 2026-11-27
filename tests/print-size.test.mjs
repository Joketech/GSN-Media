import test from 'node:test';
import assert from 'node:assert/strict';
import {pdfPageSize} from '../print-size.mjs';

test('paper exports use physical sizes regardless of raster resolution',()=>{
 for(const [platform,expected]of [['print-a4',[595.2756,841.8898]],['print-a4-landscape',[841.8898,595.2756]],['print-a5',[419.5276,595.2756]],['print-letter',[612,792]],['print-invite',[360,504]]]){
  for(const scale of [1,2,3]){
   const actual=pdfPageSize({platform,size:{w:1240*scale,h:1754*scale}});
   actual.forEach((n,i)=>assert.ok(Math.abs(n-expected[i])<.001,platform+' physical page dimensions'));
  }
 }
});
test('digital page sizes stay compatible and invalid dimensions fail clearly',()=>{
 assert.deepEqual(pdfPageSize({platform:'instagram-post',size:{w:1080,h:1350}}),[405,506.25]);
 assert.throws(()=>pdfPageSize({platform:'unknown',size:{w:0,h:200}}),/valid design size/);
 const a=pdfPageSize({platform:'print-a4'});a[0]=0;assert.ok(pdfPageSize({platform:'print-a4'})[0]>595);
});
