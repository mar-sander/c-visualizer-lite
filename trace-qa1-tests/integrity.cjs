'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createEngine,main}=require('../trace-tests/engine.cjs');
const core=require('../trace-core.js'),recorder=require('../trace-recorder.js');
const root=path.resolve(__dirname,'..'),engine=createEngine(root),out=process.argv[2];
if(!out) throw Error('Usage: node integrity.cjs EVIDENCE');
const cases=[];
const add=(group,id,fn)=>cases.push({group,id,fn});
const identity=(runId=1)=>({runId,revision:0,codeGeneration:0,inputGeneration:0});
const positive=(fixture,limits=core.LIMITS)=>{
  const run=engine.run(fixture,recorder.create(identity(),limits));
  assert(core.isRecord(run.log),'expected a checked log');
  return run;
};
function budget(doc) {
  const {events}=doc;
  doc.budget.events=events.length;
  doc.coverage.afterSeq=events.length;
  doc.budget.cells=events.reduce((sum,event)=>sum+(event.writes?.length||0),0);
  doc.budget.bytes=events.reduce((sum,event)=>sum+core.bytes(JSON.stringify(event)),0);
  return doc;
}
function edit(doc,change){const draft=structuredClone(doc);change(draft);return JSON.stringify(budget(draft));}
const fixtures={
  typed:{code:main('int i=-2;\nchar c=65;\nfloat f=0.1f;\ndouble n=-0.0;\ni=i;\nprintf("%c",c);')},
  array:{code:main('int a[4]={3,2};\nint i=1;\na[i]=a[0]+a[i];\nprintf("%d",a[1]);')},
  io:{code:main('int x,y;\nscanf("%d",&x);\nprintf("%d",x);\nscanf("%d",&y);'),input:'\n+2'},
  scanned:{code:main('char c;\nfloat f;\nscanf("%c",&c);\nscanf("%f",&f);\nprintf("%.2f",f);'),input:'\t\n-0.25'},
  control:{code:main('int x=0,i;\nfor(i=0;i<7;i++){\nif(i>3){\nx=x+i;\n}\n}\nprintf("%d",x);')},
  nested:{code:main('int i,j,n=0;\nfor(i=0;i<2;i++){\nfor(j=0;j<4;j++){\nif(j==2){\nbreak;\n}\nn++;\n}\n}\nprintf("%d",n);')},
  while:{code:main('int i=7;\nwhile(i>0){\ni--;\n}\nprintf("%d",i);')},
  warning:{code:main('int x=2;\nx=2/0;\nprintf("%d",x);')}
};
const mutations={
  'unknown-schema':d=>{d.schema='lite-trace/42';},
  'route-function':d=>{d.route='function';},
  'fractional-run':d=>{d.runId=1.5;},
  'unsafe-revision':d=>{d.revision=9007199254740992;},
  'string-input-generation':d=>{d.inputGeneration='0';},
  'negative-code-generation':d=>{d.codeGeneration=-1;},
  'host-data-key':d=>{d.events[0].host={};},
  'missing-event-line':d=>{delete d.events[0].line;},
  'wrong-event-kind':d=>{d.events[0].kind='read';},
  'duplicate-event-id':d=>{d.events[1].seq=d.events[0].seq;},
  'linked-to-unrecorded-step':d=>{d.flow[0].original=4999;},
  'backward-step-order':d=>{const indexed=d.events.filter(e=>e.originalStep);indexed[1].originalStep=indexed[0].originalStep;},
  'unknown-execution-key':d=>{d.execution.description='text';},
  'false-coverage-reason':d=>{d.coverage.reason='byte-cap';},
  'unsafe-limit':d=>{d.budget.limits.events=4501;},
  'duplicate-write-id':d=>{const e=d.events.find(x=>x.writes);e.writes.push(e.writes[0]);},
  'invalid-write-id':d=>{d.events.find(x=>x.writes).writes[0].id='main:foreign';},
  'invalid-before':d=>{d.events.find(x=>x.writes).writes[0].before={state:'uninitialized'};},
  'removed-delta':d=>{delete d.events.find(x=>x.writes).delta;},
  'type-lost':d=>{d.events.find(x=>x.writes).writes[0].type='long';},
  'reserved-prototype':d=>{Object.defineProperty(d.events[0],'__proto__',{value:{unrelated:true},enumerable:true});}
};
const badOptions={
  table:{table:'iter'},
  'duplicate-columns':{columns:['main:x','main:x']},
  'column-injection':{columns:['__proto__']},
  'maximum-columns':{columns:Array.from({length:65},(_,i)=>'main:x'+i)},
  'negative-from':{fromSeq:-1},'positive-fraction-from':{fromSeq:1.5},
  'reversed-range':{fromSeq:3,toSeq:2},
  'upper-range':{toSeq:4502},
  'invalid-limit':{limit:4501}
};
for(const [name,fixture] of Object.entries(fixtures)){
  const {log}=positive(fixture);
  for(const [id,change] of Object.entries(mutations)){
    add('malformed',name+'/'+id,()=>assert.throws(()=>core.parse(edit(log,change)),/Invalid TRACE/));
  }
  for(const [id,option] of Object.entries(badOptions)){
    add('projection-invalid',name+'/'+id,()=>assert.throws(()=>core.project(log,option),/projection options/));
  }
  add('projection-valid',name+'/all-slices-nondestructive',()=>{
    const original=JSON.stringify(log);
    assert.throws(()=>core.project(structuredClone(log)),/use parse/);
    for(const table of ['statements','loops']){
      const columns=['main:x','main:i','main:a[0]','main:a[120]'];
      const full=core.project(log,{table,columns});
      for(let fromSeq=1;fromSeq<log.events.length;fromSeq+=3){
        const toSeq=fromSeq+2;
        const pick=full.rows.filter(row=>row.seq>=fromSeq&&row.seq<=toSeq);
        const result=core.project(log,{table,columns,fromSeq,toSeq,limit:1});
        assert.deepEqual(result.rows,pick.slice(0,1));
        assert.equal(result.range.truncated,pick.length>1);
        assert(Object.isFrozen(result.rows));
      }
      assert.equal(core.project(log,{table,limit:0}).rows.length,0);
      assert.equal(core.project(log,{table,fromSeq:4501,toSeq:4501}).rows.length,0);
    }
    assert.equal(JSON.stringify(log),original);
  });
}
function synth(events){
  return budget({schema:core.SCHEMA,...identity(),route:'normal',events,flow:[],execution:{state:'completed'},
    coverage:{complete:true,reason:null,afterSeq:0},budget:{limits:{...core.LIMITS},bytes:0,events:0,cells:0}});
}
function silent(seq) {return {seq,kind:'printf',line:2,originalStep:seq,path:[],stdout:''};}
const parse=d=>core.parse(JSON.stringify(d));
const shifts=[-1,0,1];
for(const shift of shifts){
  add('bounds','events-4500/'+shift,()=>{
    const count=4500+shift,r=recorder.create(identity());
    for(let seq=1;seq<=count;seq++)r.normalStep({step:seq,lineNo:2,printfOutput:{text:''}},{});
    const result=r.finish({hasMain:true});
    assert.equal(result.events.length,Math.min(count,4500));
    assert.equal(result.coverage.reason,shift>0?'event-cap':null);
  });
  add('bounds','document-1572864/'+shift,()=>{
    const content=JSON.stringify(synth([silent(1)]));
    const padded=content+' '.repeat(1572864+shift-content.length);
    if(shift>0) assert.throws(()=>core.parse(padded),/UTF-8 document/);
    else assert.equal(core.parse(padded).events.length,1);
  });
  add('bounds','event-262144/'+shift,()=>{
    const event=silent(1);
    event.math=[''];
    event.math[0]='A'.repeat(262144+shift-core.bytes(JSON.stringify(event)));
    const doc=synth([event]);
    if(shift>0) assert.throws(()=>parse(doc),/actual recording budget/);
    else assert.equal(parse(doc).budget.bytes,262144+shift);
  });
  add('bounds','event-utf8-1048576/'+shift,()=>{
    const events=Array.from({length:5},(_,i)=>({...silent(i+1),math:['']}));
    const total=events.reduce((n,e)=>n+core.bytes(JSON.stringify(e)),0);
    const more=1048576+shift-total;
    for(const [i,e] of events.entries()){
      const count=Math.floor(more/5)+(i<more%5?1:0);
      e.math[0]='漢'.repeat(Math.floor(count/3))+'a'.repeat(count%3);
    }
    const doc=synth(events);
    if(shift>0) assert.throws(()=>parse(doc),/budget/);
    else assert.equal(parse(doc).budget.bytes,1048576+shift);
  });
  add('bounds','depth-15/'+shift,()=>{
    const e=silent(1);
    const nested=Array.from({length:12+shift}).reduce(previous=>({level:previous}),0);
    e.math=nested; // root/events/event/math = depth 3
    if(shift>0) assert.throws(()=>parse(synth([e])),/structure limit/);
    else assert.equal(parse(synth([e])).events.length,1);
  });
  add('bounds','nodes-180000/'+shift,()=>{
    const count=x=>x&&typeof x==='object'?1+Object.values(x).reduce((n,v)=>n+count(v),0):1;
    const events=Array.from({length:40},(_,i)=>({...silent(i+1),math:[]}));
    const doc=synth(events);
    const more=180000+shift-count(doc);
    for(const [i,e] of events.entries())e.math=Array(Math.floor(more/40)+(i<more%40?1:0)).fill(0);
    budget(doc);
    assert.equal(count(doc),180000+shift);
    if(shift>0) assert.throws(()=>parse(doc),/structure limit/);
    else assert.equal(parse(doc).events.length,40);
  });
  add('bounds','projection-statements-200000/'+shift,()=>{
    const count=3125+shift;
    const log=parse(synth(Array.from({length:count},(_,i)=>silent(i+1))));
    const opts={columns:Array.from({length:32},(_,i)=>'main:a'+i)};
    if(shift>0) assert.throws(()=>core.project(log,opts),/projection cells/);
    else assert.equal(core.project(log,opts).rows.length,count);
  });
  add('bounds','projection-loops-200000/'+shift,()=>{
    const count=1250+shift;
    const events=Array.from({length:count},(_,i)=>{
      const id=i+1,line=i+2,seq=i*3+1,p=[{id,iteration:null}];
      return [{seq,kind:'loop-enter',line,path:p,loop:{id,kind:'while',header:line,end:line+1,parent:null,parentIteration:null}},
        {seq:seq+1,kind:'loop-condition',line,path:p,originalStep:id,iteration:1,decision:{expression:'0',result:false,value:0,type:'int',next:'exit'}},
        {seq:seq+2,kind:'loop-exit',line,path:p,reason:'condition-false'}];
    }).flat();
    const log=parse(synth(events)), opts={table:'loops',columns:Array.from({length:40},(_,i)=>'main:a'+i)};
    if(shift>0) assert.throws(()=>core.project(log,opts),/projection cells/);
    else assert.equal(core.project(log,opts).rows.length,count);
  });
  add('bounds','cells-isolated-4/'+shift,()=>{
    const test={code:main('int a[3];\na[1]=2;')};
    const {log}=positive(test,{...core.LIMITS,cells:4+shift});
    assert.equal(log.budget.cells,shift<0?3:4);
    assert.equal(log.coverage.reason,shift<0?'cell-cap':null);
  });
  add('bounds','live-state-4096/'+shift,()=>{
    const count=4096+shift,events=[];
    for(let offset=0;offset<count;offset+=100){
      const name='a'+events.length,seq=events.length+1;
      const writes=Array.from({length:Math.min(100,count-offset)},(_,index)=>({
        id:'main:'+name+'['+index+']',name,type:'int',index,before:{state:'absent'},after:{state:'uninitialized'}
      }));
      events.push({seq,kind:'array-declare',line:2,originalStep:seq,path:[],writes,
        delta:writes.map(w=>({id:w.id,cell:w.after}))});
    }
    const doc=synth(events);
    if(shift>0) assert.throws(()=>parse(doc),/state or delta size/);
    else assert.equal(parse(doc).budget.cells,count);
  });
  add('bounds','flow-number-5000/'+shift,()=>{
    const doc=synth([silent(1)]);
    doc.flow=[{display:5000+shift,original:1}];
    if(shift>0) assert.throws(()=>parse(doc),/FLOW display order/);
    else assert.equal(core.project(parse(doc)).rows[0].flow.step,5000+shift);
  });
  add('bounds','array-accesses-256/'+shift,()=>{
    const {log}=positive(fixtures.array);
    const corrupted=edit(log,d=>{
      const e=d.events.find(x=>x.kind==='array-write');
      const read=e.accesses[0],write=e.accesses.at(-1);
      e.accesses=[...Array(255+shift).fill(read),write];
    });
    if(shift>0) assert.throws(()=>core.parse(corrupted),/access list/);
    else assert.equal(core.parse(corrupted).events.find(x=>x.kind==='array-write').accesses.length,256+shift);
  });
  add('bounds','observer-journal-4/'+shift,()=>{
    const observer=recorder.create(identity());
    for(let i=0;i<4+shift;i++)observer.touch('x','assign');
    assert.equal(observer.active,shift<=0);
    const log=observer.finish({hasMain:true});
    assert.equal(log.coverage.reason,shift>0?'event-size':null);
  });
  add('bounds','columns-64/'+shift,()=>{
    const doc=parse(synth([silent(1)]));
    const options={columns:Array.from({length:64+shift},(_,i)=>'main:c'+i)};
    if(shift>0) assert.throws(()=>core.project(doc,options),/projection options/);
    else assert.equal(Object.keys(core.project(doc,options).rows[0].after).length,64+shift);
  });
}
for(const [resource,limits,reason] of [
  ['event-first',{events:0,bytes:0,cells:0},'event-cap'],
  ['cell-before-byte',{events:4,bytes:0,cells:0},'cell-cap'],
  ['byte-after-cell',{events:4,bytes:0,cells:4},'byte-cap']
]){
  add('bounds','competing/'+resource,()=>{
    const {log,result}=positive({code:main('int x=1;\nprintf("%d",x);')},{...core.LIMITS,...limits});
    assert.equal(log.coverage.reason,reason);
    assert.equal(log.coverage.afterSeq,0);
    assert.equal(result.output,'1');
  });
}
for(const name of ['factory','active','normalStep','beginLoop','body','endLoop','condition','flow','finish']){
  add('fault',name,()=>{
    const fixture=fixtures.control,expected=engine.run(fixture).result;
    const factory=(id,limits)=>{
      if(name==='factory') throw Error('isolated fault');
      const target=recorder.create(id,limits);
      if(name==='active') Object.defineProperty(target,'active',{get(){throw Error('isolated fault');}});
      else target[name]=()=>{throw Error('isolated fault');};
      return target;
    };
    const session=recorder.createSession({factory});
    const attempt={runId:1,editGeneration:0,inputGeneration:0};
    const scope=session.begin('run',attempt);
    const {log,result}=engine.run(fixture,scope.recorder);
    scope.publish(log);
    assert.deepEqual(structuredClone(result),structuredClone(expected));
    assert.equal(session.read(attempt),null);
  });
}
const rows=cases.map(({group,id,fn})=>{
  try{fn();return {group,id,status:'PASS'};}
  catch(error){return {group,id,status:'FAIL',diagnostic:error.stack};}
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'integrity.json'),JSON.stringify({counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,firstFailures:rows.filter(r=>r.status==='FAIL').slice(0,8)},null,2));
if(counts.FAIL) process.exitCode=1;
