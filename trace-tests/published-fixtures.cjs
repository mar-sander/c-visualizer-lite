'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createEngine}=require('./engine.cjs');
const core=require('../trace-core.js');
const capture=require('../trace-recorder.js');
const {shape}=require('./shape.cjs');
const [base,out]=process.argv.slice(2),obs=path.resolve(__dirname,'..');
if(!out) throw Error('Usage: node published-fixtures.cjs BASELINE EVIDENCE');
const names={
  'EXAM-01':['tests-loop-break-arrays.cjs','EXAM01'],
  'EXAM-02':['tests-cast-width.cjs','ORIGINAL'],
  'EXAM-03':['tests-loop-break-arrays.cjs','EXAM03'],
  'EXAM-04':['tests-array-index-expressions.cjs','exam'],
  'EXAM-05':['tests-typed-functions.cjs','EXAM05']
};
function readLiteral([file,name]) {
  const raw=fs.readFileSync(path.join(base,file),'utf8');
  const literal=new RegExp('\\b'+name+'=("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')').exec(raw)?.[1];
  assert(literal,'Missing frozen fixture '+name);
  if(literal.startsWith('"')) return JSON.parse(literal);
  const escapes={n:'\n',r:'\r',t:'\t',"'":"'",'"':'"','\\':'\\'};
  return literal.slice(1,-1).replace(/\\(.)/g,(_,key)=>{
    assert(Object.hasOwn(escapes,key),'Unknown source escape');return escapes[key];
  });
}
const {formalCases}=JSON.parse(fs.readFileSync(path.join(base,'math-reference-data.json'),'utf8'));
const engine=createEngine(obs);
const rows=formalCases.map(({case:id,input,sourceSha256,stdout},i)=>{
  try {
    const code=readLiteral(names[id]);
    const sha=createHash('sha256').update(code).digest('hex');
    assert.equal(sha,sourceSha256);
    const route=id==='EXAM-05'?'function':'normal';
    assert.equal(engine.classify(code).route,route==='function'?'CONFIRM':'NORMAL');
    if(route==='function'){
      const result=engine.run({code,route,input}).result;
      assert.equal(result.output,stdout);
      assert.equal(result.status,'completed');
      return {id,input,sourceSha256:sha,status:'SKIP',reason:'Function TRACE excluded; fixture stdout checked on product core'};
    }
    const {log}=engine.run({code,route,input,id},capture.create({runId:i+1,revision:0,codeGeneration:0,inputGeneration:0}));
    const trace=shape(core,log);
    assert(log.coverage.complete);
    assert.equal(trace.stdoutPrefix,stdout);
    assert.equal(trace.execution.state,'completed');
    const vals=new Map(trace.finalCells.map(v=>[v.id,v.value]));
    if(id==='EXAM-01') assert.deepEqual([0,1,2,3,4].map(i=>vals.get('main:a['+i+']')),[1,2,3,4,5]);
    if(id==='EXAM-02') {
      assert.equal(vals.get('main:x'),105);
      assert.equal(trace.iterations.filter(x=>x.entered).length,7);
    }
    if(id==='EXAM-03') assert.equal(vals.get('main:j'),input==='99'?10:[11,12,16,17,25,28,29,30,31,33].indexOf(+input));
    if(id==='EXAM-04') assert(trace.statements.some(e=>e.accesses?.some(a=>a.name==='start'&&a.index===+input.split('\n')[0]-1)));
    return {id,input,sourceSha256:sha,traceEvents:log.events.length,stdoutBytes:Buffer.byteLength(stdout),status:'PASS'};
  } catch(error) {return {id,input,status:'FAIL',error:error.stack};}
});
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'published-fixtures.json'),JSON.stringify(rows,null,2)+'\n');
console.log(JSON.stringify(rows));
if(rows.some(row=>row.status==='FAIL')) process.exitCode=1;
