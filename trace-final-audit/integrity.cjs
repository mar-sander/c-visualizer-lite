'use strict';

const vm=require('node:vm');
const assert=require('node:assert/strict');
const {api,normal,engines,check,report,main,program,compare}=require('../unified-trace-tests/support.cjs');
const {inventory,verify}=require('../unified-trace-tests/oracle.cjs');
const {fixtures}=require('./cases.cjs');
const out=process.argv[2];
if(!out)throw Error('Usage: node integrity.cjs EVIDENCE');
const engine=engines(),negative=[],contract=[],manual=[];
const invalid=(id,assertion)=>negative.push(check(id,assertion));
const inspect=(id,assertion)=>contract.push(check(id,assertion));
const test=(id,assertion)=>manual.push(check(id,assertion));
const throws=fn=>assert.throws(fn,TypeError);

function withMutatedEvent(doc,index,mutate){
  const copy=structuredClone(doc);
  mutate(copy.events[index]);
  // Recalculate byte charge so regular shape, lifetime and state checks get exercised.
  copy.budget.bytes=copy.events.reduce((total,event)=>total+normal.bytes(JSON.stringify(event)),0);
  return JSON.stringify(copy);
}

const covered=new Set();
for(const fixture of fixtures()){
  if(covered.has(fixture.family))continue;
  covered.add(fixture.family);
  const {record}=engine.run(fixture);
  for(const [index,event] of record.events.entries()){
    const alterations={
      sequence:e=>{e.seq+=1;}, line:e=>{e.line=0;}, kind:e=>{e.kind='fake-step';},
      prototype:e=>{Object.defineProperty(e,'constructor',{enumerable:true,value:{}});},
      ...(event.writes?.length?{state:e=>{e.writes[0].before={state:'value',value:31337};}}:{}),
      ...(event.scopeId?{scope:e=>{e.scopeId='audit_f#0';}}:{}),
      ...(event.decision?{decision:e=>{e.decision.result='true';}}:{})
    };
    for(const [kind,alter] of Object.entries(alterations)){
      invalid(fixture.family+'/'+event.seq+'/'+kind,()=>{
        throws(()=>api.parseTrace(withMutatedEvent(record,index,alter)));
      });
    }
  }
}

const basePrograms=[
  {id:'partial-array',code:main('int a[100]={3};\nint b[100];\nint c[100];\na[99]=a[0];\nb[0]=a[99];\nprintf("%d",b[0]);')},
  {id:'long-while',code:main('int i=0,s=3;\nwhile(i<30){\ni++;\ns=s+i;\n}\nprintf("%d",s);')},
  {id:'short-for',code:main('int i,s=7;\nfor(i=0;i<9;i++){\ns=s-i;\n}\nprintf("%d",s);')},
  {id:'continue-break',code:main('int i=0,s=0;\nwhile(i<8){\nif(i==4){\nbreak;\n}\ni++;\ns=s+i;\n}\nprintf("%d",s);')},
  {id:'input-ready',input:'\n +3 \n\n+9', code:main('int x,y;\nprintf("見る\\t");\nscanf("%d",&x);\nprintf("");\nscanf("%d",&y);\nprintf(" %d\\n",x+y);')},
  {id:'input-wait',input:'\n +3 ', code:main('int x,y;\nprintf("日本語𠮷");\nscanf("%d",&x);\nprintf("");\nscanf("%d",&y);')},
  {id:'zero-typed',code:main('double a=-0.0;\nfloat b=0.5f;\nchar c=65;\nint z=0;\nprintf("%g:%c:%d",a,c,z);')},
  {id:'call-twice',route:'function',code:program('int f(int p,int q){int x=p+q;return x;}','int x=3,y;\ny=f(x,5);\nx=f(y,1);\nprintf("%d",x);')},
  {id:'convert-fails',route:'function',code:program('double f(double p){double x=p;return x;}','int x=4;\nx=f(9007199254740992.0);')},
  {id:'function-input',route:'function',input:'3',code:program('int f(int p){return p+1;}','int x,y;\nscanf("%d",&x);\nx=f(x);\nprintf("%d",x);\nscanf("%d",&y);')},
  {id:'function-locals',route:'function',code:program('int f(int p){int x;return x;}','int x=4;\nx=f(3);')}
];

for(const fixture of basePrograms){
  const base=engine.run(fixture);
  const {record}=base;
  const route=record.route;
  const raw=JSON.stringify(record);
  const changedRoute=route==='normal'?'function':'normal';
  inspect(fixture.id+'/record-alternatives',()=>{
    assert.deepEqual(api.parseTrace(raw), record);
    assert.deepEqual(api.parseTrace(vm.runInNewContext('value',{value:raw})),record);
    throws(()=>api.describeTrace(vm.runInNewContext('JSON.parse(value)',{value:raw})));
    throws(()=>api.listColumns(structuredClone(record)));
    assert(Object.isFrozen(api.describeTrace(record).observed));
  });
  inspect(fixture.id+'/duplicates-and-dispatch',()=>{
    const schema=record.schema;
    const other=route==='normal'?'lite-trace/2':'lite-trace/1';
    const {schema:_,...rest}=record;
    const delayed=JSON.stringify(rest);
    assert.deepEqual(api.parseTrace('{"schema":"'+schema+'",'+raw.slice(1)),record);
    assert.deepEqual(api.parseTrace(delayed.slice(0,-1)+',"schema":"'+other+'","schema":"'+schema+'"}'),record);
    throws(()=>api.parseTrace('{"schema":"'+other+'",'+raw.slice(1)));
    assert.deepEqual(api.parseTrace('{"route":"'+changedRoute+'",'+raw.slice(1)),record);
    throws(()=>api.parseTrace(raw.slice(0,-1)+',"route":"'+changedRoute+'"}'));
  });
  inspect(fixture.id+'/bytes-escaped-fallback',()=>{
    const source=raw.replace('"schema"','"\\u0073chema"');
    const n=normal.MAX_DOCUMENT_BYTES-normal.bytes(source);
    const exact=source+' '.repeat(n);
    assert.deepEqual(api.parseTrace(exact),record);
    throws(()=>api.parseTrace(exact+' '));
  });
  const all=[...inventory(record).found.values()];
  for(const step of [0,1,64,256]){
    test(fixture.id+'/pages/'+step,()=>{
      const cols=[];
      let offset=0;
      do{
        const page=api.listColumns(record,{offset,limit:step});
        assert.equal(page.total,all.length);
        assert.deepEqual(page.columns,all.slice(offset,offset+step));
        cols.push(...page.columns);
        offset=page.nextOffset;
      }while(offset!==null);
      assert.deepEqual(cols,step?all:[]);
    });
  }
  test(fixture.id+'/bounded-lookahead',()=>{
    const opts={table:route==='normal'?'loops':'calls',columns:all.slice(-4).map(c=>c.id)};
    const target=record.events.find(e=>e.kind===(route==='normal'?'loop-condition':'call'));
    const seq=target?.seq??1;
    const answer=compare(record,{...opts,fromSeq:seq,toSeq:seq,limit:1});
    verify(record,base.product,answer);
    assert.deepEqual(answer.data.rows.map(row=>row.seq),target?[seq]:[]);
  });
  test(fixture.id+'/zero-row-selection-does-not-cut-record',()=>{
    const envelope=compare(record,{columns:all.slice(-4).map(c=>c.id),limit:0});
    assert.equal(envelope.data.rows.length,0);
    assert.equal(envelope.range.truncated,record.events.length>0);
    assert.strictEqual(envelope.coverage,record.coverage);
    assert(Object.isFrozen(envelope.data.rows));
  });
  const count=record.events.length;
  const cuts=[...new Set([0,1,2,3,4,5,count-1,count,...Array.from({length: Math.min(22,count)},(_,i)=>i+1)])]
    .filter(k=>k>=0&&k<=count);
  for(const cutoff of cuts){
    test(fixture.id+'/commit-boundary/'+cutoff,()=>{
      const {record:prefix,product}=engine.run({...fixture,limits:{events:cutoff}});
      assert.deepEqual(product,base.product);
      assert.deepEqual(prefix.events,record.events.slice(0,cutoff));
      assert.deepEqual(prefix.execution,record.execution);
      assert.equal(prefix.coverage.complete,cutoff===count);
      assert.deepEqual(api.listColumns(prefix).columns,all.filter(c=>c.firstSeq<=cutoff).slice(0,64));
      const columns=all.slice(0,4).map(c=>c.id);
      const opts={columns,fromSeq:Math.max(1,cutoff-3),limit:4};
      verify(prefix,product,api.projectTrace(prefix,opts));
      const after=api.projectTrace(prefix,{...opts,fromSeq:4501,toSeq:4501});
      assert.equal(after.data.rows.length,0);
      assert.equal(after.range.truncated,false);
      return {cutoff,events:count,statusOfProgram:prefix.execution.state??prefix.execution.status};
    });
  }
}

let fired=0;
const source=engine.run({code:main('int x=1;')}).record;
for(const [id,value] of [
  ['limit',Object.defineProperty({},'limit',{get(){fired++;return 10;}})],
  ['column', {columns:Object.defineProperty(['x'],0,{get(){fired++;return 'main:x';}})}],
  ['inherited', Object.create({columns:['main:x']})],
  ['array-named',{columns:Object.assign(['main:x'],{tag:0})}],
  ['array-hole',{columns:new Array(1)}]
]){
  invalid('settings/'+id,()=>throws(()=>api.projectTrace(source,value)));
}
inspect('no-getter-or-prototype-side-effect',()=>{
  assert.equal(fired,0);
  assert.equal(({}).polluted,undefined);
  assert.equal(api.getCurrentTrace(),null);
});
report(out,'reject-final.json',negative,{coverage:'each event position, recomputed legacy byte charge'});
report(out,'contract-final.json',contract);
report(out,'manual-final.json',manual,{baseProgramCount:basePrograms.length});
