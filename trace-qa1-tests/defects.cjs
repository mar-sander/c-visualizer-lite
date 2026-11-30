'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createEngine,main} = require('../trace-tests/engine.cjs');

const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const destination = process.argv[3];
const core = require(path.join(root,'trace-core.js'));
const recorder = require(path.join(root,'trace-recorder.js'));
const engine = createEngine(root);
const identity = {runId:1, revision:0, codeGeneration:0, inputGeneration:0};
function capture(body,input='',limits) {
  const {log} = engine.run({code:main(body),input},recorder.create(identity,limits));
  assert(core.isRecord(log));
  return log;
}
function encoded(log,edit) {
  const doc=structuredClone(log);
  edit(doc);
  doc.budget.bytes=doc.events.reduce((sum,event)=>sum+core.bytes(JSON.stringify(event)),0);
  return JSON.stringify(doc);
}
const rows=[];
function test(id,fn) {
  try{fn();rows.push({id,status:'PASS'});}
  catch(error){rows.push({id,status:'FAIL',diagnostic:error.message});}
}
const wait=capture('int a;\nscanf("%d",&a);');
const scanned=capture('int a;\nscanf("%d",&a);','+4');
const array=capture('int a[2]={1,2};\na[0]=a[0]+a[1];');
const branched=capture('int a=1;\nif(a){\na=2;\n}');
const falseLoop=capture('int a=0;\nwhile(a){\na++;\n}');
const loopBody='int i;\nfor(i=0;i<2;i++){\nprintf("%d",i);\n}';
const loop=capture(loopBody);
const compressed=capture('int i;\nfor(i=0;i<8;i++){\nprintf("%d",i);\n}');
const rejects=(id,log,edit)=>test(id,()=>assert.throws(()=>core.parse(encoded(log,edit)),/Invalid TRACE/));
rejects('wait/cannot-claim-error',wait,d=>d.execution={state:'error',reason:'input-error',line:5});
rejects('wait/cannot-change-line',wait,d=>d.execution.line++);
rejects('wait/cannot-claim-warning-continuation',wait,d=>d.execution={state:'warning-continued'});
rejects('scanf/raw-disagrees-with-write',scanned,d=>d.events.find(e=>e.kind==='scanf').input.raw='-19');
rejects('scanf/raw-is-not-one-row',scanned,d=>d.events.find(e=>e.kind==='scanf').input.raw='\n+4');
rejects('array/write-without-access',array,d=>{const e=d.events.find(e=>e.kind==='array-write');delete e.accesses;delete e.accessOrder;});
rejects('branch/true-claiming-else',branched,d=>d.events.find(e=>e.kind==='branch-condition').decision.selected='else');
rejects('loop/false-followed-by-error-unwind',falseLoop,d=>{
  const exit=d.events.find(e=>e.kind==='loop-exit');
  exit.reason='runtime-error';
  d.execution={state:'error',reason:'runtime-error',line:exit.line};
});
rejects('flow/cannot-repeat-an-omission-for-the-same-completed-visit',compressed,d=>{
  const index=d.flow.findIndex(link=>link.omission);
  d.flow.splice(index,0,structuredClone(d.flow[index]));
  for(const [i,link] of d.flow.entries()) link.display=i+1;
});
test('finish/already-frozen-ancestor-cannot-hide-mutable-rows',()=>{
  const doc=structuredClone(array);
  Object.freeze(doc);
  core.finish(doc);
  assert(Object.isFrozen(doc.events[0].writes[0].after));
  assert.throws(()=>doc.events[0].writes[0].after.value=99,TypeError);
});
test('range/truncated-true-before-body-is-unrecorded',()=>{
  const seq=loop.events.find(e=>e.kind==='loop-condition').seq;
  const partial=capture(loopBody,'',{...core.LIMITS,events:seq});
  const row=core.project(partial,{table:'loops'}).rows[0];
  assert.equal(row.bodyBefore.state,'not-recorded');
  assert.equal(row.bodyAfter.state,'not-recorded');
  assert.equal(row.updateAfter.state,'not-recorded');
});
test('range/truncated-for-before-update-is-unrecorded',()=>{
  const seq=loop.events.find(e=>e.kind==='body-end').seq;
  const partial=capture(loopBody,'',{...core.LIMITS,events:seq});
  const row=core.project(partial,{table:'loops'}).rows[0];
  assert.equal(row.bodyAfter.state,undefined); // A recorded empty selection has no state marker.
  assert.equal(row.updateAfter.state,'not-recorded');
});
test('range/false-and-break-never-imply-an-update',()=>{
  assert.equal(core.project(falseLoop,{table:'loops'}).rows[0].updateAfter.state,'not-evaluated');
  const doc=capture('int i;\nfor(i=0;i<4;i++){\nbreak;\n}');
  assert.equal(core.project(doc,{table:'loops'}).rows[0].updateAfter.state,'not-evaluated');
});
for(const [i,doc] of [wait,scanned,array,branched,falseLoop,loop].entries()){
  test('control/record-roundtrip-'+i,()=>assert.deepEqual(core.parse(JSON.stringify(doc)),doc));
}
const summary=Object.fromEntries(['PASS','FAIL'].map(s=>[s,rows.filter(r=>r.status===s).length]));
if(destination){
  fs.mkdirSync(destination,{recursive:true});
  fs.writeFileSync(path.join(destination,'defects.json'),JSON.stringify({summary,rows},null,2)+'\n');
}
console.log(JSON.stringify({summary,failures:rows.filter(r=>r.status==='FAIL')}));
if(summary.FAIL) process.exitCode=1;
