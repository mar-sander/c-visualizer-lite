'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createEngine,program}=require('./engine.cjs'),{verify}=require('./oracle.cjs');
const {originals}=require('../function-qa-tests/research-cases.cjs');
const t=require('../function-trace.js');
const [base,out]=process.argv.slice(2),root=path.resolve(__dirname,'..');
if(!out)throw Error('Usage: node boundaries.cjs QA1 EVIDENCE');
const prior=createEngine(base),active=createEngine(root);
const sample=(id,fn,body,input,expected)=>({id,code:program(fn,body),input,expected});
const f='int f(int x){int y; y=x; y=y; return y;}';
const cases=[
  sample('single-int',f,'int x=3,y;\ny=f(x);\nprintf("%d",y);',undefined,'completed'),
  sample('double-bound', 'double f(double x,int x2){double y;x=x+x2;y=x/2.0;return y;}',
    'double x=4.75,result;\nint x2=7;\nresult=f(x,x2);\nprintf("%.3f",result);',undefined,'completed'),
  sample('source-conversion','int f(int a,int b){int t;t=a+b;return t;}','double a=-3.5,b=4.75;\nint r=1;\nr=f(a,b);',undefined,'completed'),
  sample('return-conversion','int f(double a){double t;t=a+0.5;return t;}','int r=9;\nr=f(4.25);',undefined,'completed'),
  sample('caller-conversion','double f(int a){double t;t=a+0.25;return t;}','int r=9;\nr=f(4);',undefined,'completed'),
  sample('all-conversions','double f(int p){int y=2; double v=p-y+0.5;return v;}',
    'double src=-7.75;\nint y=8;\ny=f(src);\nprintf("%d",y);',undefined,'completed'),
  sample('zero-arg-constant','int f(void){int z=5;return z;}','int q=9;\nq=f();',undefined,'completed'),
  sample('four-args','int f(int a,int b,int c,int d){int q=a+b-c+d;return q;}',
    'int r,x=3;\nr=f(1,x,-4,7);\nprintf("%d",r);',undefined,'completed'),
  sample('shadow-scopes','int f(int p){int x=p+1;return x;}','int p=5,x=9,y=7;\ny=f(p);\nx=f(y);\nprintf("%d:%d",x,y);',undefined,'completed'),
  sample('distinct-callees','int f(int a){return a+1;}\nint g(int a){int q=a-1;return q;}',
    'int a=5,b;\nb=f(a);\na=g(b);\nb=f(a);\nprintf("%d",b);',undefined,'completed'),
  sample('branch-if','int f(int x){int b=x-2; if(b<0){return x+2;}else{return 4;}}',
    'int r=0;\nr=f(0);\nprintf("%d",r);',undefined,'completed'),
  sample('branch-else','int f(int x){int b=x-2; if(b<0){return x+2;}else{return 4;}}',
    'int r=0;\nr=f(5);\nprintf("%d",r);',undefined,'completed'),
  sample('typed-main','double f(int x){return x-0.5;}',
    'int x=1;\nchar c=65;\nfloat f2=0.1f;\ndouble r=-0.0;\nr=f(x);\nprintf("%c %.2f %.2f",c,f2,r);',undefined,'completed'),
  sample('negative-zero','double f(double p){double x=-0.0;return x;}',
    'double r=0.0;\nr=f(-0.0);\nprintf("%.2f",r);',undefined,'completed'),
  sample('progressive-ready','int f(int a,int b){int t=a+b;return t;}', 'int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf(" B ");\nscanf("%d",&y);\nx=f(x,y);\nprintf("%d",x);','\n +8 \n\n9','completed'),
  sample('progressive-wait',f,'int x,y;\nscanf("%d",&x);\nx=f(x);\nprintf("X=%d ",x);\nscanf("%d",&y);\nprintf("BAD");','8','waiting-input'),
  sample('progressive-error',f,'int x,y;\nscanf("%d",&x);\nx=f(x);\nprintf("X=%d ",x);\nscanf("%d",&y);\nprintf("BAD");','8\n bad','error'),
  sample('empty-output',f,'int x=1;\nprintf("");\nx=f(x);\nprintf("  X\\t文😀\\n");',undefined,'completed'),
  sample('early-return-type-fault','double f(double p){double q=p;return q;}',
    'double p=9007199254740992.0;\nint x=123;\nx=f(p);\nprintf("BAD");',undefined,'error'),
  sample('uninitialized-local','int f(void){int q;return q;}', 'int x=35;\nx=f();\nprintf("BAD");',undefined,'error'),
  sample('diagnostic-preflight','int f(int x){return f(x);}', 'int x;\nx=f(2);',undefined,'error'),
  sample('independent-branch-math','int f(double x){if(cos(x)>0.0){return 1;}else{return -1;}}',
    'int x;\nx=f(0.0);\nprintf("%d",x);',undefined,'completed')
];
cases.at(-1).code='#include <math.h>\n'+cases.at(-1).code;
const stepsPair=new Map(),rows=[];
function check(id,fn){
  try{rows.push({id,status:'PASS',...fn()});}
  catch(error){rows.push({id,status:'FAIL',error:error.message});}
}
function tryCase(test,engine=active,baseline=prior,limits){
  const orig=baseline.disabled(test),got=engine.function(test,limits);
  assert.deepEqual(got.product,orig);
  assert(got.record,'missing record');
  const record=structuredClone(got.record);
  const audit=verify(orig,record,test.input);
  return {product:got.product,record,audit};
}
for(const c of cases){
  check(c.id+'/unlimited',()=>{
    const {product,record,audit}=tryCase(c);
    assert.equal(product.status,c.expected);
    assert(record.coverage.complete);
    if(c.id==='early-return-type-fault'){
      assert.equal(product.diagnostics[0].code,'VALUE_RANGE');
      assert.equal(product.variables.find(v=>v.name==='x').value,123);
      assert.equal(record.execution.activeScopeId,'f#1');
      assert.equal(audit.calls[0].returning.converted[1],9007199254740992);
      assert.equal(audit.calls[0].restore.state,'not-evaluated');
    }
    if(c.id==='diagnostic-preflight')assert.equal(record.events.length,0);
    return {statusOfProgram:product.status,events:record.events.length};
  });
  const full=prior.disabled(c);
  const committed=full.steps.filter(s=>!['error','safety-stop'].includes(s.functionEvent));
  for(const step of committed){
    // The engine's reserved terminal slot means steps=N rejects committed STEP N.
    if(!stepsPair.has(step.step))stepsPair.set(step.step,{
      candidate:createEngine(root,{engineLimits:{steps:step.step}}),
      previous:createEngine(base,{engineLimits:{steps:step.step}})
    });
    check(c.id+'/reject-'+step.functionEvent+'-'+step.step,()=>{
      const pair=stepsPair.get(step.step);
      const {product,record}=tryCase(c,pair.candidate,pair.previous);
      assert.equal(product.diagnostics[0].code,'RECORD_LIMIT');
      assert(record.coverage.complete);
      assert.equal(record.events.length,step.step-1);
      return {active:record.execution.activeScopeId,boundary:step.functionEvent};
    });
  }
}
for(const c of originals){
  check('original/'+c.id,()=>{
    const {product,record}=tryCase(c);
    if(c.id==='snapshot-terminal-uncommitted-value'){
      assert.equal(product.variables[0].value,326);assert.equal(record.events.at(-1).writes[0].after.value,326);
    }else if(c.id==='output-terminal-uncommitted-value'){
      assert.equal(product.output,(' '.repeat(63)+'0').repeat(62*16));
      assert.equal(record.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),product.output);
    }else if(c.id==='call-limit')assert.equal(record.execution.attemptedCalls,100);
    else assert.equal(record.execution.request.ordinal,1);
    return {execution:record.execution,events:record.events.length};
  });
}
check('injected-execution-counter',()=>{
  const m=sample('counter',f,'int x=0;\nx=1;\nprintf("%d",x);\nx=f(2);');
  const {product,record}=tryCase(m,createEngine(root,{tickLimit:3}),createEngine(base,{tickLimit:3}));
  assert.equal(product.diagnostics[0].code,'EXECUTION_LIMIT');assert.equal(record.events.length,3);
  return {diagnostic:record.execution.diagnostic.code};
});
for(const shift of [-1,0,1]){
  check('actual-events-limit/'+shift,()=>{
    const code=program('int f(void){int x=0;'+ 'x=x;'.repeat(59)+'return x;}',
      'int x=0;\n'+'x=f();\n'.repeat(70)+'x=x;\n'.repeat(18+shift));
    const {record,product}=tryCase({code});
    assert.equal(product.steps.length,4500+shift);
    assert.equal(record.events.length,Math.min(4500,4500+shift));
    assert.equal(record.coverage.reason,shift>0?'event-cap':null);
    return {events:record.events.length};
  });
  check('actual-scopes-limit/'+shift,()=>{
    const code=program('int f(void){return 5;}','int x=0;\n'+'x=f();\n'.repeat(100+shift));
    const {record,product}=tryCase({code});
    assert.equal(record.budget.scopes,Math.min(100+shift,100));
    assert.equal(record.coverage.complete,true);
    assert.equal(record.execution.diagnostic?.code,shift>0?'CALL_LIMIT':undefined);
    assert.equal(product.variables[0].value,5);
    return {scopes:record.budget.scopes};
  });
}
check('actual-bytes-limit',()=>{
  const name='x'.repeat(126);
  const code=program('int f(void){int '+name+'=1;'+(name+'='+name+';').repeat(120)+'return 1;}',
    'int r;\n'+'r=f();\n'.repeat(35));
  const {record,product}=tryCase({code});
  assert.equal(record.coverage.reason,'byte-cap');
  assert.equal(product.status,'completed');
  return {budget:record.budget};
});
check('actual-output-limit',()=>{
  const p='printf("'+('%64d'.repeat(16))+'",'+Array(16).fill(0).join(',')+');\n';
  const body='int x=0;\nx=f();\nprintf("'+('Q'.repeat(35000))+'");\nprintf("'+('R'.repeat(10000))+'");\n'+p.repeat(25);
  const {record,product}=tryCase({code:program('int f(void){return 1;}',body)});
  assert.equal(product.diagnostics[0].code,'OUTPUT_LIMIT');
  assert.equal(product.output.length,65480);
  assert(record.coverage.complete);
  return {length:product.output.length};
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'boundaries.json'),JSON.stringify({counts,cases,rows},null,2)+'\n');
console.log(JSON.stringify({counts,first:rows.filter(r=>r.status==='FAIL').slice(0,12)},null,2));
if(counts.FAIL)process.exitCode=1;
