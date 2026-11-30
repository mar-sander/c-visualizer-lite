'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createEngine}=require('./engine.cjs');
const [root,out]=process.argv.slice(2);
const code='#include <stdio.h>\ndouble f(int n){double x=n+0.5;return x;}\nint main(void){\nint n=3;\nint x=7;\nx=f(n);\nprintf("%d",x);\nreturn 0;\n}';
const cases=[];
function verify(id,fn){
  try{fn();cases.push({id,status:'PASS'});}catch(error){cases.push({id,status:'FAIL',error:error.message});}
}
let t,record,product;
verify('new route constructor',()=>{t=require(path.resolve(root,'function-trace.js'));const run=createEngine(root).function({code});({record,product}=run);assert(record);record=t.parse(JSON.stringify(record));});
verify('typed conversions and scoped state',()=>{
  assert.equal(product.output,'3');
  const e=record.events;
  assert.deepEqual(e.map(r=>r.kind),['declare','declare','call','arguments','declare','return','return-assign','printf','program-end']);
  const calls=t.project(record,{table:'calls',columns:['main:x','f#1:x','f#1:n']}).rows;
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].bindings[0].source,['int',3]);
  assert.deepEqual(calls[0].returning.converted,['double',3.5]);
  assert.equal(calls[0].final['f#1:x'].value,3.5);
  assert.equal(calls[0].restore.write.after.value,3);
  assert.equal(t.project(record,{columns:['f#1:x']}).rows.at(-1).after['f#1:x'].state,'ended-scope');
});
verify('call cutoff at matched prefix',()=>{
  const r=createEngine(root).function({code},{events:3});
  assert.deepEqual(structuredClone(r.record.coverage),{complete:false,afterSeq:3,reason:'event-cap'});
  assert.equal(t.project(t.parse(JSON.stringify(r.record)),{table:'calls'}).rows[0].status,'not-recorded');
  assert.deepEqual(r.product,product);
});
verify('reader rejects forged flow and writes',()=>{
  assert.throws(()=>t.project(structuredClone(record)),/parse/);
  const bad=JSON.parse(JSON.stringify(record));
  bad.events[6].writes[0].before.value=9;
  bad.budget.bytes=bad.events.reduce((n,e)=>n+Buffer.byteLength(JSON.stringify(e)),0);
  assert.throws(()=>t.parse(JSON.stringify(bad)),/before/);
});
const failed=cases.filter(c=>c.status==='FAIL').length;
if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'contract.json'),JSON.stringify({cases,failed},null,2)+'\n');}
console.log(JSON.stringify({passed:cases.length-failed,failed}));
if(failed)process.exitCode=1;
