'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {api,normal,functions,recorder,root,main,program}=require('../unified-trace-tests/support.cjs');
const {createEngine}=require('../trace-tests/engine.cjs');
const {createEngine:createFunction}=require('../function-trace-tests/engine.cjs');
const {synthetic}=require('../unified-trace-tests/boundaries.cjs');

const [mainRoot,base,out]=process.argv.slice(2);
if(!out||!global.gc) throw Error('Usage: node --expose-gc performance.cjs MAIN L-TRACE3 EVIDENCE');
const history={main:mainRoot,trace3:base,qa2:root};
const engines=Object.fromEntries(Object.entries(history).map(([name,directory])=>[name,{
  off:createEngine(directory), on:name==='main'?null:createFunction(directory),
  recorder:name==='main'?null:require(path.resolve(directory,'trace-recorder.js'))
}]));
const sampleIdentity=(revision=0)=>({runId:1,revision,codeGeneration:0,inputGeneration:revision});
const workloads=[
  {id:'while500',code:main('int i=0;\nwhile(i<500){\ni++;\n}')},
  {id:'nested-for',code:main('int i,j=0,s=0;\nfor(i=0;i<12;i++){\nfor(j=0;j<12;j++){\ns=s+i+j;\n}\n}')},
  {id:'array100',code:main('int a[100]={5,3,8};\nint i,v=0;\nfor(i=0;i<100;i++){\nv=a[i];\n}')},
  {id:'function100',route:'function',code:program('int f(int x){return x+1;}','int x=0;\n'+'x=f(x);\n'.repeat(100))},
  {id:'multiple-input',inputs:['','3','3\n4'],code:main('int a,b;\nscanf("%d",&a);\nscanf("%d",&b);\nprintf("%d",a+b);')}
];

const warmups=5,rounds=24;
function stats(values){
  const sorted=values.slice().sort((a,b)=>a-b);
  const q=p=>sorted[Math.ceil(p*sorted.length)-1];
  return {median:q(.5),p95:q(.95),max:q(1),min:q(1/sorted.length)};
}

function measure(operations){
  const seq=Object.entries(operations);
  const observed=Object.fromEntries(seq.map(([id])=>[id,[]]));
  for(let i=-warmups;i<rounds;i++){
    const startIndex=(i+warmups)%seq.length;
    const order=[...seq.slice(startIndex),...seq.slice(0,startIndex)];
    if(i%2) order.reverse();
    if(i%4===0)global.gc();
    for(const [id,action] of order){
      const before=process.memoryUsage().heapUsed, start=performance.now();
      const value=action();
      const ms=performance.now()-start, heap=process.memoryUsage().heapUsed-before;
      assert(value!==undefined);
      if(i>=0)observed[id].push({ms,heap,serializedBytes:typeof value==='string'?Buffer.byteLength(value):null});
    }
  }
  return Object.fromEntries(Object.entries(observed).map(([id,samples])=>[id,{
    samples,ms:stats(samples.map(s=>s.ms)),heap:stats(samples.map(s=>s.heap))
  }]));
}

function observed(handle,fixture,input,revision){
  if(!handle.on)return handle.off.run({...fixture,input}).result;
  if(fixture.route==='function'){
    const result=handle.on.function({...fixture,input},undefined,undefined,sampleIdentity(revision));
    assert(result.record);
    return result.product;
  }
  const result=handle.off.run({...fixture,input},handle.recorder.create(sampleIdentity(revision)));
  assert(result.log);
  return result.result;
}

const execution=[];
for(const fixture of workloads){
  const inputs=fixture.inputs??[''];
  const ops={};
  for(const [name,handle] of Object.entries(engines)){
    ops[name+'-off']=()=>inputs.map(input=>handle.off.run({...fixture,input}).result);
    if(handle.on)ops[name+'-on']=()=>inputs.map((input,i)=>observed(handle,fixture,input,i));
  }
  const standard=structuredClone(ops['main-off']());
  for(const op of Object.values(ops))assert.deepEqual(structuredClone(op()),standard);
  execution.push({id:fixture.id,inputs,stats:measure(ops)});
  console.log('execution: '+fixture.id);
}

const shapes=[];
for(const route of ['normal','function']){
  const file=synthetic(route,4500,'一𠮷😀');
  const {schema,...rest}=file;
  const pad=text=>text+' '.repeat(normal.MAX_DOCUMENT_BYTES-Buffer.byteLength(text));
  const canonical=pad(JSON.stringify(file)), reordered=pad(JSON.stringify({...rest,schema}));
  const columns=Array.from({length:25},(_,i)=>'main:probe'+i);
  const long=route==='normal'?'main:'+'n'.repeat(520):'f'.repeat(128)+'#100:'+'v'.repeat(128);
  const project=options=>api.projectTrace(file,options);
  const full={columns,limit:4000};
  const ops={
    canonical:()=>api.parseTrace(canonical),
    reordered:()=>api.parseTrace(reordered),
    page64:()=>api.listColumns(file),
    page256:()=>api.listColumns(file,{limit:256}),
    part12:()=>project({columns,fromSeq:3000,toSeq:3500,limit:12}),
    zeroCols:()=>project({columns:[]}),
    longId:()=>project({columns:[long],limit:12}),
    afterEnd:()=>project({fromSeq:4501,toSeq:4501}),
    full200k:()=>project(full),
    rejectCells:()=>{
      try{project({columns,limit:4001});}catch(e){assert.match(e.message,/projection cells/);return true;}
      throw Error('cell rejection expected');
    }
  };
  const ready=project(full);
  const stats=measure({...ops,serializeFull:()=>JSON.stringify(ready)});
  const reader=route==='normal'?normal:functions;
  assert.deepEqual(ready.data,reader.project(file,full));
  shapes.push({route,origin:'validated synthetic fixture',cells:200000,stats});
  console.log('projection: '+route);
}

const wide=engines.qa2.off.run({code:main('int a[100],b[100],c[100];')},recorder.create(sampleIdentity())).log;
assert.equal(api.listColumns(wide).total,300);
const pages=measure({
  page64:()=>api.listColumns(wide,{limit:64}),
  page256:()=>api.listColumns(wide,{limit:256})
});
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'performance-final.json'),JSON.stringify({
  warmups,rounds,order:'rotated, alternating forward and reverse',gc:'between groups every four rounds',
  node:process.version,cpu:os.cpus()[0].model,parallelism:os.availableParallelism(),
  maxRssKiB:process.resourceUsage().maxRSS,execution,shapes,pages
},null,2)+'\n');
