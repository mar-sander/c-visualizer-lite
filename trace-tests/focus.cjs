'use strict';
const fs=require('node:fs'),path=require('node:path');
const {assert,count}=require('./research/tests/counted-checks.cjs').countedChecks();
const {createEngine,main,fnMain}=require('./engine.cjs');
const {loop,branch,fmt}=require('./research/tests/fixtures.cjs');
const {fromFlow}=require('./research/prototype/trace-core.cjs');
const core=require('../trace-core.js'), {LIMITS:DEFAULT}=core;
const capture=require('../trace-recorder.js');
const {shape}=require('./shape.cjs');
const {TextDecoder}=require('node:util');
const [base,out]=process.argv.slice(2), obs=path.resolve(__dirname,'..');
if(!out) throw Error('Usage: node focus.cjs BASELINE EVIDENCE');
const baseline=createEngine(base), observed=createEngine(obs), results=[];
let differentialPairs=0;
const serialized=value=>JSON.stringify(value,(_,v)=>Object.is(v,-0)?{$number:'-0'}:v);
const run=(test,options={},change={})=>{
  const a=Object.keys(change).length?createEngine(base,change):baseline;
  const b=Object.keys(change).length?createEngine(obs,change):observed;
  differentialPairs++;
  const expected=a.run(test).result;
  const {limits,runId=1,revision=0}=options;
  const observer=capture.create({runId,revision,codeGeneration:0,inputGeneration:revision},limits);
  const {result,log}=b.run(test,observer);
  assert.equal(serialized(result),serialized(expected),'baseline/observed result differs');
  return {result,log,table:shape(core,core.parse(JSON.stringify(log)),test.selection)};
};
function check(id,test) {
  try {test();results.push({id,status:'PASS'});}
  catch(error){results.push({id,status:'FAIL',error:error.stack});}
}
const get=(table,id)=>table.finalCells.find(x=>x.id===id);
const term=(table,state,reason)=>{assert.equal(table.execution.state,state);if(reason) assert.equal(table.execution.reason,reason);};
const flatten=table=>table.statements.map(x=>x.kind);
const scalar={code:main('int x=1;\nx=2;\nprintf("%d",x);')};
const io={code:main('int x;\nscanf("%d",&x);\nprintf("p=%d\\n",x);\nscanf("%d",&x);\nprintf("q=%d",x);')};
const fc={code:fnMain('int f(int x){return x+1;}','int x,y;\nscanf("%d",&x);\nprintf("%d:",x);\nscanf("%d",&x);\ny=f(x);\nprintf("%d",y);'),route:'function'};
const compressed={code:main('int i,x=0;\n'+loop('for(i=0;i<8;i++)','x++;')+'\n'+fmt('x'))};
for(const [key,source,exact] of [
  ['steps',scalar,4],['outputCharacters',{code:main('printf("abcd");')},4],
  ['outputSnapshotCharacters',{code:main('printf("abcd");')},8],['snapshotCells',scalar,4],
  ['metadataCharacters',scalar,baseline.run(scalar).result.recordingBudget.used.metadataCharacters],
  ['sourceCharacters',scalar,scalar.code.length],['sourceLines',scalar,scalar.code.split('\n').length],
  ['inputCharacters',{...io,input:'1\n2'},3]
]) for(const shift of [-1,0,1]) check('budget/normal/'+key+'/'+shift,()=>{
  const {table,result}=run(source,{}, {limits:{[key]:exact+shift}});
  if(shift<0) {
    term(table,'safety-stop','recording-budget');
    assert.equal(result.executionStop.resource,key);
    assert(result.executionStop.attempted>result.executionStop.limit);
    assert.equal(table.stdoutPrefix,result.output);
  } else {
    term(table,'completed');assert.equal(table.stdoutPrefix,baseline.run(source).result.output);
  }
  assert(!table.statements.some(x=>x.kind==='safety-stop'));
});
check('budget/rollback-scalar',()=>{
  const {table}=run(scalar,{}, {limits:{steps:1}});
  assert.equal(get(table,'main:x').value,1);
  assert.equal(table.statements.filter(e=>e.writes).length,1);
});
check('budget/rollback-array',()=>{
  const {table}=run({code:main('int a[3]={9,2,3};\na[0]=7;')},{}, {limits:{steps:1}});
  assert.equal(get(table,'main:a[0]').value,9);
  assert(!flatten(table).includes('array-write'));
});
check('budget/rollback-stdout',()=>{
  const {table}=run({code:main('printf("a");\nprintf("xyz");')},{}, {limits:{outputSnapshotCharacters:3}});
  assert.equal(table.stdoutPrefix,'a');
});
check('budget/rollback-scanf',()=>{
  const {table}=run({...io,input:'1\n2'},{}, {limits:{steps:1}});
  assert.equal(get(table,'main:x').state,'uninitialized');
  assert(!flatten(table).includes('scanf'));
});
check('budget/declarations-commit-per-declarator',()=>{
  const {table}=run({code:main('int a=1,b=2,c=3;')},{}, {limits:{steps:2}});
  assert.deepEqual(table.finalCells.map(v=>[v.id,v.value]),[['main:a',1],['main:b',2]]);
});
for(const kind of ['for','while']) for(const n of [499,500,501]) check('loop/'+kind+'-boundary/'+n,()=>{
  const header=kind==='for'?'for(i=0;i<'+n+';i++)':'while(i<'+n+')';
  const code=main('int i=0,s=0;\n'+loop(header,kind==='for'?'s++;':'s++;\ni++;')+'\n'+fmt('s'));
  const {table}=run({code});
  const limit=n>500, actual=Math.min(n,500);
  term(table,limit?'safety-stop':'completed',limit?'safety-limit':null);
  assert.equal(table.iterations.filter(r=>r.entered).length,actual);
  assert.equal(table.iterations.at(-1).end,limit?'safety-limit':'condition-false');
  assert.equal(table.iterations.at(-1).entered,false);
  assert.equal(get(table,'main:i').value,actual);
  assert.equal(table.stdoutPrefix,limit?'':String(n));
});
for(const count of [3,6,7,8,12]) check('flow/exact-omission/'+count,()=>{
  const code=main('int i;\n'+loop('for(i=0;i<'+count+';i++)',fmt('i','%d,')));
  const {table,log,result}=run({code});
  const shown=fromFlow(result).rows;
  const omissions=log.flow.filter(x=>x.omission);
  const trace=table.statements.filter(e=>e.kind==='printf');
  assert.equal(trace.length,count);
  assert.equal(omissions.length,Number(count>=7));
  if(count>=7){
    assert.deepEqual([omissions[0].omission.first,omissions[0].omission.last],[4,count-1]);
    assert.deepEqual(trace.filter(e=>e.flow.state==='omitted-from-flow').map(e=>e.stdout),
      Array.from({length:count-4},(_,i)=>(i+3)+','));
    assert.equal(shown.find(e=>e.kind==='omission').outputSnapshot,
      Array.from({length:count-1},(_,i)=>i+',').join(''));
  }
});
check('flow/nested-original-id-exact',()=>{
  const code=main('int i,j;\n'+loop('for(i=0;i<8;i++)',loop('for(j=0;j<8;j++)','printf("%d:%d;",i,j);')));
  const {table,result,log}=run({code});
  assert.equal(table.loops.length,9);
  assert.equal(table.iterations.filter(r=>r.source==='for:5'&&r.entered).length,64);
  const out=table.statements.filter(e=>e.kind==='printf');
  assert.equal(out.length,64);
  for(const [index,event] of out.entries()){
    assert.equal(event.stdout,Math.floor(index/8)+':'+index%8+';');
    if(event.flow.state==='visible') assert.equal(result.steps[event.flow.step-1].printfOutput.text,event.stdout);
  }
  assert(log.flow.some(x=>x.omission));
});
check('loop/nested-cumulative-for-limit',()=>{
  const code=main('int i,j,x=0;\n'+loop('for(i=0;i<12;i++)',loop('for(j=0;j<50;j++)','x++;')));
  const {table}=run({code});
  term(table,'safety-stop','safety-limit');
  assert.equal(table.iterations.filter(r=>r.source==='for:5'&&r.entered).length,500);
  const limit=table.iterations.findLast(r=>r.source==='for:5');
  assert.deepEqual([limit.candidate,limit.iteration,limit.entered,limit.end],[1,null,false,'safety-limit']);
});
check('loop/body-error-no-update',()=>{
  const code=main('int i,a[2]={1,2};\n'+loop('for(i=0;i<5;i++)',fmt('a[i]')));
  const {table}=run({code});
  term(table,'error');
  assert.equal(table.iterations.at(-1).entered,true);
  assert.equal(table.iterations.at(-1).bodyEndSeq,null);
  assert.equal(table.iterations.at(-1).updateSeq,null);
  assert.equal(table.stdoutPrefix,'12');
});
check('loop/update-error-keeps-body-end',()=>{
  const code=main('int i,s=0;\n'+loop('for(i=0;i<2;i=i+1/0)','s++;'));
  const {table}=run({code});
  term(table,'error');
  assert(table.iterations.at(-1).bodyEndSeq>0);
  assert.equal(table.iterations.at(-1).updateSeq,null);
  assert.equal(get(table,'main:s').value,1);
});
for(const [t,route] of [[io,'normal']]) {
  for(const [index,input] of ['','4','4\n4','4\nq','\r\n 4 \r\n\r\n 9 '].entries()) check('resume/'+route+'/'+index,()=>{
    const {table,log}=run({...t,input},{runId:10,revision:index});
    assert.equal(log.revision,index);
    const consumed=table.statements.filter(e=>e.kind==='scanf');
    assert.equal(consumed.length,[0,1,2,1,2][index]);
    assert.deepEqual(consumed.map(s=>s.input.ordinal),Array.from({length:consumed.length},(_,i)=>i+1));
    if(index===4) assert.deepEqual(consumed.map(s=>s.input.inputLineIndex),[1,3]);
    term(table,index<2?'waiting-input':index===3?'error':'completed');
    assert.equal(table.stdoutPrefix,['','p=4\n','p=4\nq=4','p=4\n','p=4\nq=9'][index]);
    assert.equal(flatten(table).filter(k=>k==='input-wait').length,Number(index<2));
  });
}
check('resume/atomic-replacement-no-mutation',()=>{
  const first=run({...io,input:'4'},{runId:11,revision:1});
  const frozen=serialized(first.log);
  let current=first;
  current=run({...io,input:'4\n9'},{runId:11,revision:2});
  assert.equal(serialized(first.log),frozen);
  assert.equal(current.table.stdoutPrefix,'p=4\nq=9');
  const prefix=first.log.events.filter(e=>e.kind!=='input-wait');
  assert.deepEqual(current.log.events.slice(0,prefix.length),prefix);
  const another=run(scalar,{runId:12,revision:0});
  assert.equal(another.log.events[0].seq,1);
  assert.equal(another.table.stdoutPrefix,'2');
});
check('scope/no-global-block-shadowing-in-normal',()=>{
  const {table}=run({code:main('int x=1;\n'+branch('x>0','int x=9;')+'\n'+fmt('x'))});
  term(table,'warning-continued');
  assert.equal(table.stdoutPrefix,'1');
  assert.equal(table.finalCells.filter(v=>v.name==='x').length,1);
});
check('syntax/ordinary-warning-skips-failed-statement-and-continues',()=>{
  const {result,table}=run({code:main('int x=3;\nx=9/0;\nprintf("%d",x);')});
  term(table,'warning-continued');
  assert.equal(result.hasWarnings,true);
  assert.equal(table.stdoutPrefix,'3');
  assert(!flatten(table).includes('assign'));
});
for(const [resource,limit,reason] of [['events',0,'event-cap'],['events',7,'event-cap'],
  ['bytes',50,'byte-cap'],['bytes',800,'byte-cap'],['cells',0,'cell-cap'],['cells',3,'cell-cap']]) {
  check('observer/cutoff/'+resource+'/'+limit,()=>{
    const {result,table,log}=run(compressed,{limits:{...DEFAULT,[resource]:limit}});
    assert.equal(result.output,'8');
    term(table,'completed');
    assert.equal(log.coverage.reason,reason);
    assert.equal(log.coverage.afterSeq,log.events.length);
    assert(log.budget[resource]<=limit);
    if(resource==='events') assert.equal(log.events.length,limit);
  });
}
check('observer/cutoff-and-engine-stop-can-coexist',()=>{
  const {table}=run(scalar,{limits:{...DEFAULT,events:1}},{limits:{steps:2}});
  term(table,'safety-stop','recording-budget');
  assert.equal(table.coverage.reason,'event-cap');
});
check('observer/cap-does-not-restart-on-next-loop',()=>{
  const {log,table}=run({code:main('int i,x=0;\n'+loop('for(i=0;i<8;i++)','x++;')+'\n'+loop('while(x>0)','x--;'))},
    {limits:{...DEFAULT,events:13}});
  assert.equal(log.events.length,13);
  assert.equal(table.execution.state,'completed');
});
check('routing/normals-remain-normal',()=>assert.equal(observed.classify(scalar.code).route,'NORMAL'));
check('routing/assist-requires-confirm',()=>assert.equal(observed.classify(fc.code).route,'CONFIRM'));
check('routing/unknown-callee-refused-before-observation',()=>{
  assert.equal(observed.classify(main('int x;\nx=notKnown(1);')).route,'DIAGNOSTIC');
});
check('routing/unsupported-function-declaration-cannot-fall-through',()=>{
  assert.equal(observed.classify('void f(void);\n'+main('printf("fail");')).route,'DIAGNOSTIC');
});
const sample=run(compressed).log;
const edit=(mutate,from=sample)=>{
  const doc=JSON.parse(JSON.stringify(from));
  mutate(doc);
  doc.budget.bytes=doc.events.reduce((n,e)=>n+Buffer.byteLength(JSON.stringify(e)),0);
  return JSON.stringify(doc);
};
const declaration=d=>d.events.find(e=>e.kind==='declare');
const setDeclaration=(doc,value)=>{
  const e=declaration(doc);
  e.writes[0].after={state:'value',value};
  e.delta[0].cell=e.writes[0].after;
};
for(const [label,mutate,pattern] of [
  ['schema',d=>d.schema='lite-trace/0.1',/envelope/],['seq',d=>d.events[1].seq=5,/event shape/],
  ['terminal',d=>d.execution.state='guessed',/execution/],['kind',d=>d.events[1].kind='eval',/event shape/],
  ['forged-coverage',d=>d.coverage.afterSeq=0,/coverage/],
  ['unknown-cell-drop',d=>{d.events[0].delta=[{drop:'main:nope'}];},/delta disagrees/],
  ['array-index',d=>{d.events[0].writes[0].index=999;},/typed write/],
  ['untyped-number',d=>setDeclaration(d,null),/typed write/],
  ['fractional-int',d=>setDeclaration(d,0.5),/typed write/],
  ['unsafe-int',d=>setDeclaration(d,9007199254740992),/typed write/],
  ['int-negative-zero',d=>setDeclaration(d,{$traceNumber:'-0'}),/typed write/],
  ['forged-nonfinite',d=>setDeclaration(d,{$traceNumber:'Infinity'}),/typed write/],
  ['char-range',d=>{declaration(d).writes[0].type='char';setDeclaration(d,128);},/typed write/],
  ['float-precision',d=>{declaration(d).writes[0].type='float';setDeclaration(d,0.1);},/typed write/],
  ['forged-uninitialized',d=>{declaration(d).writes[0].after.value=0;},/typed write/],
  ['forged-before',d=>{d.events.find(e=>e.kind==='update').writes[0].before.value=99;},/write before/],
  ['forged-delta',d=>{d.events.find(e=>e.kind==='update').delta[0].cell.value=50;},/delta disagrees/],
  ['bad-budget',d=>{d.budget.limits.bytes=5;},/budget/],
  ['self-raised-budget',d=>{d.budget.limits.bytes=2*1024*1024;},/limits/],
  ['fake-cells',d=>{d.budget.cells--;},/inconsistent/],
  ['flow-duplicate',d=>{d.flow[1].display=d.flow[0].display;},/FLOW display/],
  ['flow-fake-original',d=>{d.flow[0].original=4999;},/FLOW origin/],
  ['flow-fake-omission',d=>{d.flow.find(x=>x.omission).omission.last=499;},/FLOW omission/],
  ['loop-ancestry',d=>{d.events.find(e=>e.kind==='body-enter').path[0].id=999;},/loop path/],
  ['loop-entered-index',d=>{d.events.find(e=>e.kind==='body-enter').iteration=9;},/loop path|body entry/],
  ['loop-false-decision',d=>{d.events.find(e=>e.kind==='loop-condition').decision.result=false;},/condition value/],
  ['loop-fake-update',d=>{d.events.find(e=>e.kind==='for-update').path[0].iteration=100;},/loop path/],
  ['loop-false-exit',d=>{d.events.find(e=>e.kind==='loop-exit').reason='break';},/loop exit/],
  ['loop-parented-to-self',d=>{d.events.find(e=>e.kind==='loop-enter').loop.parent=1;},/loop parent/]
]) check('corruption/'+label,()=>assert.throws(()=>core.parse(edit(mutate)),pattern));
check('corruption/huge-file-before-parse',()=>assert.throws(()=>core.parse('x'.repeat(core.MAX_DOCUMENT_BYTES+1)),/document limit/));
check('corruption/multibyte-file-before-parse',()=>assert.throws(()=>core.parse('界'.repeat(core.MAX_DOCUMENT_BYTES/2)),/document limit/));
check('corruption/truncated-json',()=>assert.throws(()=>core.parse('{"schema":')));
check('corruption/invalid-utf8',()=>assert.throws(()=>core.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array([0xc0,0x80])))));
check('corruption/oversize-selector',()=>assert.throws(()=>core.project(sample,{columns:Array.from({length:65},(_,i)=>'main:x'+i)}),/projection options/));
check('corruption/no-prototype-pollution',()=>{
  for(const key of ['__proto__','prototype','constructor']){
    const poisoned=edit(d=>Object.defineProperty(d.events[0],key,{value:{polluted:true},enumerable:true}));
    assert.throws(()=>core.parse(poisoned),/reserved JSON key/);
  }
  assert.equal({}.polluted,undefined);
  assert.throws(()=>core.project(sample,{columns:['__proto__']}),/projection options/);
});
check('corruption/raw-object-has-no-trust',()=>{
  const object={get events(){throw Error('getter');}};
  assert.throws(()=>core.project(object),/use parse/);
});
check('corruption/deep-tree',()=>{
  let nested='a';
  for(let i=0;i<17;i++) nested={meta:nested};
  assert.throws(()=>core.parse(edit(d=>d.events[0].initialization=nested)),/structure limit/);
});
for(const table of ['statements','loops']) check('project/equal-slice/'+table,()=>{
  const doc=run({code:main('int i,j,s=0;\n'+loop('for(i=0;i<5;i++)',
    loop('for(j=0;j<6;j++)','s=s+i+j;'))+'\n'+fmt('s'))}).log;
  const columns=['main:i','main:j','main:s'], fromSeq=8,toSeq=50;
  const total=core.project(doc,{table,columns}).rows;
  const segment=core.project(doc,{table,columns,fromSeq,toSeq,limit:4});
  assert.deepEqual(segment.rows,total.filter(x=>x.seq>=fromSeq&&x.seq<=toSeq).slice(0,4));
  assert.equal(segment.range.truncated,true);
});
check('project/out-of-range-and-uninitialized-are-distinct',()=>{
  const doc=run({code:main('int a[2];\na[0]=3;')}).log;
  const row=core.project(doc,{columns:['main:a[0]','main:a[1]','main:a[2]','main:z']}).rows[0];
  assert.equal(row.before['main:a[2]'].state,'not-yet-declared');
  assert.equal(row.after['main:a[0]'].state,'uninitialized');
  assert.equal(row.after['main:a[2]'].state,'out-of-range');
  assert.equal(row.after['main:z'].state,'missing');
});
check('project/recording-prefix-keeps-missing-state',()=>{
  const doc=run(scalar,{limits:{...DEFAULT,events:1}}).log;
  const row=core.project(doc,{columns:['main:late']}).rows[0];
  assert.equal(row.after['main:late'].state,'not-recorded');
});
check('project/immutable-log-and-table',()=>{
  const doc=sample, row=core.project(doc).rows[0];
  assert.throws(()=>{row.writes[0].after.state='forged';},TypeError);
  assert.throws(()=>{doc.events.length=0;},TypeError);
});
check('observer/finish-under-capped-loop-unwind',()=>{
  const {table,log}=run(compressed,{limits:{...DEFAULT,events:5}});
  assert.equal(log.coverage.reason,'event-cap');
  assert.equal(table.execution.state,'completed');
  assert.equal(table.iterations[0].candidate,1);
});
check('observer/empty-printf-is-executed',()=>{
  const {table}=run({code:main('printf("");')});
  assert.equal(table.statements.find(e=>e.kind==='printf').stdout,'');
});
check('observer/real-state-cap-preserves-product',()=>{
  const arrays=Array.from({length:42},(_,i)=>'int a'+i+'[100];').join('\n');
  const {result,table}=run({code:main(arrays+'\n'+fmt('3'))});
  assert.equal(result.arrays.length,42);
  assert.equal(result.output,'3');
  assert.equal(table.coverage.reason,'state-cap');
  assert.equal(table.finalCells.length,4000);
});
check('observer/bounded-identifier-preserves-product',()=>{
  const name='v'+'a'.repeat(512);
  const {result,log}=run({code:main('int '+name+'=4;')});
  assert.equal(result.variableTypes[name],'int');
  assert.equal(log.coverage.reason,'event-size');
});
check('observer/utf8-plan-matches-encoder',()=>{
  for(const string of ['abc','あ😀','\ud800','\udc00','\u0000']){
    assert.equal(core.bytes(string),Buffer.byteLength(string));
  }
});
check('io/decode-negative-zero-without-null',()=>{
  const {table}=run({code:main('double x=-0.0;\n'+fmt('x','%.1f'))});
  assert.equal(table.stdoutPrefix,'-0.0');
  assert.deepEqual(get(table,'main:x').value,{$traceNumber:'-0'});
});
check('io/stdout-no-bracket-input-echo',()=>{
  const {table}=run({...io,input:'4\n4'});
  assert.equal(table.stdoutPrefix,'p=4\nq=4');
  assert(!table.stdoutPrefix.includes('［'));
  assert.deepEqual(table.statements.filter(s=>s.kind==='scanf').map(s=>s.input.rawInput),['4','4']);
});
check('copy/log-independent-of-product-result',()=>{
  const {table,log,result}=run({code:main('int a[2]={1,2};\na[0]=0;\n'+fmt('a[0]'))});
  const saved=serialized(log);
  result.arrays[0].values[0]=777;
  result.steps[0].arrayViews[0].values[0]=888;
  assert.equal(serialized(log),saved);
  assert.equal(get(table,'main:a[0]').value,0);
});
// The standalone outcome of Function Assist is reproduced in the dedicated non-regression script.
for(let i=0;i<5;i++) results.push({id:'resume/function/'+i,status:'SKIP',reason:'Function TRACE excluded'});
for(const id of ['scope/empty-arguments-create-a-frame','scope/error-has-committed-local-uninitialized',
  'safety/core-real-call-limit','safety/core-real-snapshot-limit-tentative-state-excluded',
  'safety/core-real-output-snapshot-limit-tentative-output-excluded','safety/core-rollback-minimal-repro-with-small-step-cap']){
  results.push({id,status:'SKIP',reason:'Function TRACE excluded'});
}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,results.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'focused.json'),JSON.stringify({node:process.version,counts,differentialPairs,assertionCount:count(),results},null,2)+'\n');
console.log(JSON.stringify({counts,failures:results.filter(r=>r.status==='FAIL')},null,2));
if(counts.FAIL) process.exitCode=1;
