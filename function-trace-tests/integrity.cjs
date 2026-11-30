'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createEngine,program}=require('./engine.cjs'),{generate}=require('./fixtures.cjs'),{verify}=require('./oracle.cjs');
const t=require('../function-trace.js'),v1=require('../trace-core.js');
const out=process.argv[2], engine=createEngine(path.resolve(__dirname,'..'));
if(!out)throw Error('Usage: node integrity.cjs EVIDENCE');
const rows=[];
function check(id,fn){
  try{fn();rows.push({id,status:'PASS'});}catch(error){rows.push({id,status:'FAIL',error:error.stack});}
}
const profile=Object.values(Object.groupBy(generate(),r=>r.family)).map(rows=>rows[0]);
const trial=profile.find(r=>r.family==='four-mixed');
const cutoffSample=profile.find(r=>r.family==='same-name');
const realize=(fixture,limits,factory)=>{const run=engine.function(fixture,limits,factory);assert(run.record);return structuredClone(run.record);};
function edit(log,change){
  const doc=structuredClone(log);change(doc);
  doc.budget.bytes=doc.events.reduce((sum,e)=>sum+Buffer.byteLength(JSON.stringify(e)),0);
  return JSON.stringify(doc);
}
const mutation={
  version:o=>{o.schema='lite-trace/9';},
  route:o=>{o.route='normal';},
  'run-id-unsafe':o=>{o.runId=Number.MAX_SAFE_INTEGER+1;},
  'revision-negative':o=>{o.revision=-1;},
  'input-generation-type':o=>{o.inputGeneration='1';},
  'code-generation-fractional':o=>{o.codeGeneration=0.5;},
  'unexpected-key':o=>{o.rootNote='extra';},
  'wrong-seq':o=>{o.events[1].seq=o.events[0].seq;},
  'wrong-kind':o=>{o.events[0].kind='while';},
  'wrong-event-line':o=>{o.events[0].line=0;},
  'wrong-scope':o=>{o.events[0].scopeId='f#1';},
  'wrong-before':o=>{o.events[0].writes[0].before={state:'uninitialized'};},
  'wrong-after':o=>{o.events[0].writes[0].after={state:'value',value:{$traceNumber:'NaN'}};},
  'wrong-caption':o=>{o.events[0].writes[0].type='pointer';},
  'wrong-delta-order':o=>{o.events[0].delta=[{id:'main:fake',cell:o.events[0].delta[0].cell}];},
  'wrong-budget-events':o=>{o.budget.events--;},
  'wrong-budget-scopes':o=>{o.budget.scopes++;},
  'wrong-budget-cells':o=>{o.budget.cells++;},
  'raised-budget':o=>{o.budget.limits.bytes=1048577;},
  'wrong-prefix':o=>{o.coverage.afterSeq--;},
  'reserved-json-key':o=>{Object.defineProperty(o.events[0],'__proto__',{value:{unused:true},enumerable:true});},
  'forged-state':o=>{o.execution.status='not-run';},
  'type-route-record':o=>{o.execution.activeScopeId='forged#1';},
  'wrong-attempt-count':o=>{o.execution.attemptedCalls=0;},
  'false-omission':o=>{o.coverage={...o.coverage,complete:false,reason:'scope-cap'};}
};
for(const fixture of profile){
  const full=realize(fixture);
  for(const [label,alter] of Object.entries(mutation)){
    check(fixture.family+'/'+label,()=>assert.throws(()=>t.parse(edit(full,alter)),/Invalid Function TRACE/));
  }
  check(fixture.family+'/v1-mismatch',()=>assert.throws(()=>v1.parse(JSON.stringify(full)),/Invalid TRACE/));
  check(fixture.family+'/immutable-options-and-projections',()=>{
    const raw=JSON.stringify(full),doc=t.parse(raw);
    assert(Object.isFrozen(doc.events[0].writes[0].after));
    assert.throws(()=>t.project(full),/use parse/);
    for(const table of ['statements','calls']){
      const columns=['main:dst','f#1:z','f#2:z','g#2:z','main:nonexistent'];
      const whole=t.project(doc,{table,columns});
      assert(Object.isFrozen(whole.rows));
      assert.equal(t.project(doc,{table,columns,limit:0}).rows.length,0);
      for(const row of whole.rows){
        const short=t.project(doc,{table,columns,fromSeq:row.seq,toSeq:row.seq,limit:1});
        assert.deepEqual(short.rows,[row]);
      }
      assert.equal(t.project(doc,{table,fromSeq:4501,toSeq:4501}).rows.length,0);
    }
    assert.equal(JSON.stringify(doc),raw);
  });
}
const corruptions=[
  ['call-repeat-id','call',e=>{e.call.id=0;}],
  ['call-parent-main','call',e=>{e.call.callee='main';}],
  ['call-unbound-target','call',e=>{e.call.target='absent';}],
  ['call-variable-source-mismatch','call',e=>{e.call.bindings[1].source=['int',11111];e.call.bindings[1].bound=['double',11111];}],
  ['arg-double-to-int-float','call',e=>{e.call.bindings[0].bound=['int',0.25];}],
  ['arg-name-duplicate','call',e=>{e.call.bindings[1].parameter=e.call.bindings[0].parameter;}],
  ['arg-weak-parent','arguments',e=>{e.parent='f#2';}],
  ['arg-call-id','arguments',e=>{e.callId=2;}],
  ['args-reverse','arguments',e=>{e.writes.reverse();e.delta.reverse();}],
  ['return-callee-raw','return',e=>{e.returning.source=['int',200];}],
  ['return-wrong-type','return',e=>{e.returning.converted=['int',1];}],
  ['return-alias','return-assign',e=>{e.writes[0].id='main:q';}],
  ['return-call-id','return-assign',e=>{e.callId=3;}],
  ['wrong-program-end-flow','program-end',e=>{e.originalStep=5000;}]
];
for(const [id,kind,change] of corruptions){
  check(id,()=>{
    const doc=realize(trial);
    assert.throws(()=>t.parse(edit(doc,log=>change(log.events.find(e=>e.kind===kind)))),/Invalid Function TRACE/);
  });
}
const staged=profile.find(r=>r.family==='io-complete');
const waiting=profile.find(r=>r.family==='io-wait');
for(const [fixture,id,change] of [
  [staged,'scanf-false-raw',e=>{e.input.raw='9999';}],
  [staged,'scanf-false-line',e=>{e.input.lineIndex=-1;}],
  [staged,'scanf-false-order',e=>{e.input.ordinal=3;}],
  [staged,'scanf-forged-space-row',e=>{e.input.raw='\n'+e.input.raw;}],
  [staged,'scanf-false-type',e=>{e.input.specifier='%lf';}],
  [waiting,'input-wait-wrong-target',e=>{e.request.target='missing';}],
  [waiting,'input-wait-wrong-ordinal',e=>{e.request.ordinal++;}],
  [waiting,'input-wait-wrong-line',e=>{e.request.lineNo++;}]
]){
  check(id,()=>assert.throws(()=>t.parse(edit(realize(fixture),d=>change(d.events.find(e=>e.kind===(fixture===waiting?'input-wait':'scanf'))))),/Invalid Function TRACE/));
}
const branches=realize(profile.find(r=>r.family==='int-branch'));
for(const [id,change] of [
  ['wrong-result',d=>{d.result=!d.result;}],
  ['wrong-selected',d=>{d.branch='computed guess';}],
  ['wrong-evaluated',d=>{d.evaluated=['double',0.75];d.result=false;d.branch='else';}],
  ['wrong-comparison',d=>{d.comparison.operator='true';}]
]){
  check('branch/'+id,()=>assert.throws(()=>t.parse(edit(branches,d=>change(d.events.find(e=>e.kind==='branch-decision').decision))),/Invalid Function TRACE/));
}
const full=realize(cutoffSample),oracle=engine.disabled(cutoffSample);
for(const e of full.events){
  const until=full.events.slice(0,e.seq);
  const count=until.reduce((n,p)=>n+(p.writes?.length||0),0), bytes=until.reduce((n,p)=>n+Buffer.byteLength(JSON.stringify(p)),0);
  for(const [key,val] of [['events',e.seq],['bytes',bytes],...(e.writes?.length?[['cells',count]]:[])]){
    for(const shift of [-1,0,1]){
      check('request/'+e.kind+'-'+e.seq+'/'+key+'/'+shift,()=>{
        const limits={[key]:val+shift};
        const {record,product}=engine.function(cutoffSample,limits);
        assert.deepEqual(product,oracle);
        const used=structuredClone(record).budget[key];
        assert(used<=limits[key]);
        assert.equal(record.events.some(x=>x.seq===e.seq),shift>=0);
        verify(oracle,structuredClone(record));
      });
    }
  }
}
for(const [id,opts,status] of [
  ['scope-before-entry',{scopes:0},'scope-cap'],
  ['scope-between',{scopes:1},'scope-cap'],
  ['scope-exact',{scopes:2},null],
  ['simultaneous-event',{events:0,cells:0,bytes:0},'event-cap'],
  ['simultaneous-cell',{cells:0,bytes:0},'cell-cap']
]){
  check(id,()=>{const log=realize(cutoffSample,opts);assert.equal(log.coverage.reason,status);verify(oracle,log);});
}
for(const [key,range] of [
  ['table',{table:'loops'}],['lst',{columns:['main:x','main:x']}],['bare',{columns:['__proto__']}],
  ['scope',{columns:['f#101:x']}],['sixty-five',{columns:Array.from({length:65},(_,i)=>'main:a'+i)}],
  ['from',{fromSeq:-1}],['to',{toSeq:4502}],['range',{fromSeq:6,toSeq:4}],['limit',{limit:4501}]
]){
  check('projection-option/'+key,()=>assert.throws(()=>t.project(t.parse(JSON.stringify(full)),range),/projection options/));
}
for(const shift of [-1,0,1]){
  check('utf8-document/'+shift,()=>{
    const json=JSON.stringify(full),needed=1572864+shift-Buffer.byteLength(json);
    const trailing=' '.repeat(needed);
    if(shift>0)assert.throws(()=>t.parse(json+trailing),/UTF-8 document/);
    else assert(t.isRecord(t.parse(json+trailing)));
  });
  check('projection-cells/'+shift,()=>{
    const code=program('int f(void){int x=0;'+'x=x;'.repeat(59)+'return x;}','int x=0;\n'+'x=f();\n'.repeat(70));
    const doc=t.parse(JSON.stringify(realize({code})));
    const opts={columns:Array.from({length:32},(_,i)=>'main:y'+i),limit:3125+shift};
    if(shift>0)assert.throws(()=>t.project(doc,opts),/projection cells/);
    else assert.equal(t.project(doc,opts).rows.length,3125+shift);
  });
}
check('tree-depth',()=>{
  const bad=structuredClone(full);let current=bad;
  for(let i=0;i<17;i++)current=current.nested={};
  assert.throws(()=>t.parse(JSON.stringify(bad)),/tree limit/);
});
check('tree-nodes',()=>{
  const bad=structuredClone(full);bad.data=Array.from({length:40},()=>Array(4600).fill(false));
  assert.throws(()=>t.parse(JSON.stringify(bad)),/tree limit/);
});
check('nonfinite-json-number',()=>{
  assert.throws(()=>t.parse(JSON.stringify(full).replace('"runId":1','"runId":1e999')),/untagged number/);
});
check('record-archive-no-mutation',()=>{
  const parsed=t.parse(JSON.stringify(full)),scope='f#1:dst';
  const calls=t.project(parsed,{table:'calls',columns:[scope]});
  assert.equal(calls.rows[0].status,'resumed');
  assert.equal(t.project(parsed,{columns:[scope]}).rows.at(-1).after[scope].state,'ended-scope');
  assert.throws(()=>calls.rows[0].final[scope].value=1000,TypeError);
});
for(const phase of ['create','event','finish']){
  check('fault/'+phase,()=>{
    const bad=()=>{
      if(phase==='create')throw Error('isolated');
      return {[phase](){throw Error('isolated');}};
    };
    const r=engine.function(cutoffSample,undefined,bad);
    assert.deepEqual(r.product,oracle);assert.equal(r.record,null);
  });
}
check('no-further-event-work-after-cutoff',()=>{
  const calls=[];
  const r=engine.function(cutoffSample,{events:3},()=>({event:e=>calls.push(e.seq)}));
  assert.deepEqual(calls,[1,2,3]);assert.equal(r.record.events.length,3);assert.deepEqual(r.product,oracle);
});
check('no-engine-references-to-diagnostic-hook',()=>{
  const events=[];
  const r=engine.function(cutoffSample,undefined,()=>({event:e=>{
    events.push(e);assert(Object.isFrozen(e));assert.equal(e.scopesAtStep,undefined);
    if(e.writes)assert(Object.isFrozen(e.writes[0]));
  }}));
  assert(events.length>2);assert(r.record);assert.deepEqual(r.product,oracle);
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'integrity.json'),JSON.stringify({counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,first:rows.filter(r=>r.status==='FAIL').slice(0,8)},null,2));
if(counts.FAIL)process.exitCode=1;
