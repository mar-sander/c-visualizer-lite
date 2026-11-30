'use strict';
const fs=require('node:fs'),path=require('node:path');
const {assert,count}=require('./research/tests/counted-checks.cjs').countedChecks();
const {createEngine}=require('./engine.cjs');
const {createEngine:createB}=require('./research/tests/engine.cjs');
const {manual,checkExpected}=require('./research/tests/fixtures.cjs');
const {generate,SEED}=require('./research/tests/generated.cjs');
const core=require('../trace-core.js'), recorder=require('../trace-recorder.js');
const oldCore=require('./research/prototype/trace-core.cjs');
const [baseline,reference,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node trace-tests/compare.cjs BASELINE RESEARCH_B_COPY EVIDENCE');
const source=path.resolve(__dirname,'..');
const base=createEngine(baseline), current=createEngine(source), fullState=createB(reference);
const serialize=value=>JSON.stringify(value,(_,v)=>Object.is(v,-0)?{$auditNumber:'-0'}:v);
const normalize=row=>({
  candidate:row.candidate,iteration:row.iteration,condition:row.condition,
  before:row.bodyBefore,after:row.bodyAfter,update:row.updateAfter,end:row.end,
});
const {shape}=require('./shape.cjs');
const results=[];
let executions=0, bCount=0;
for(const [index,test] of [...manual,...generate()].entries()){
  const route=test.route||'normal', origin=test.id.startsWith('generated/')?'generated':'manual';
  if(route==='function'){
    results.push({id:test.id,status:'SKIP',reason:'Function-only research case',origin});
    continue;
  }
  try {
    executions++;
    const expected=base.run(test).result;
    executions++;
    const disabled=current.run(test);
    assert.equal(disabled.log,undefined);
    assert.equal(serialize(disabled.result),serialize(expected),'disabled product output differs');
    executions++;
    const {result,log}=current.run(test,recorder.create({runId:index+1,revision:0,codeGeneration:0,inputGeneration:0}));
    assert.equal(serialize(result),serialize(expected),'enabled product output differs');
    assert(log?.coverage.complete,'TRACE coverage '+JSON.stringify(log?.coverage));
    const received=core.parse(JSON.stringify(log));
    const view=shape(core,received,test.selection||[]);
    checkExpected(test,view,assert);
    executions++;
    const b=fullState.run(test,'B');
    assert(b.log.coverage.complete,'B full reference did not complete');
    assert.equal(serialize(b.result),serialize(expected),'B result differs');
    const fromB=oldCore.project(b.log,test.selection||[]);
    checkExpected(test,fromB,assert);
    assert.deepEqual(view.iterations.map(normalize),fromB.iterations.map(normalize),'C/B iteration data differs');
    assert.deepEqual(view.finalCells.map(({id,state,value})=>({id,state,...(state==='value'?{value}:{})})).sort((a,b)=>a.id.localeCompare(b.id)),
      fromB.finalCells.map(({id,state,value})=>({id,state,...(state==='value'?{value}:{})})).sort((a,b)=>a.id.localeCompare(b.id)));
    const statementCheck = s => ({kind:s.kind,line:s.line,writes:s.writes?.map(w=>[w.id,w.before,w.after]),stdout:s.stdout,
      condition:s.decision?.result,originalStep:s.originalStep,flow:s.flow});
    assert.deepEqual(view.statements.map(statementCheck),fromB.statements.map(statementCheck),'C/B commit sequence differs');
    bCount++;
    if(test.id==='loop/sum-1-to-5' || test.id==='array/compressed'){
      const file=test.id.replaceAll('/','-');
      fs.mkdirSync(out,{recursive:true});
      fs.writeFileSync(path.join(out,file+'.trace.json'),JSON.stringify(received,null,2)+'\n');
      fs.writeFileSync(path.join(out,file+'.loop-table.json'),JSON.stringify(core.project(received,{table:'loops',columns:test.selection}),null,2)+'\n');
    }
    results.push({id:test.id,status:'PASS',origin,events:log.events.length});
  }catch(error){
    results.push({id:test.id,status:'FAIL',origin,error:error.stack,source:test.code,input:test.input});
  }
}
const totals=Object.fromEntries(['manual','generated'].map(origin=>[origin,Object.fromEntries(
  ['PASS','FAIL','SKIP'].map(s=>[s,results.filter(r=>r.origin===origin&&r.status===s).length]))]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'compare.json'),JSON.stringify({seed:SEED,totals,bCount,executions,assertions:count(),results},null,2)+'\n');
console.log(JSON.stringify({totals,bCount,executions,assertions:count(),failures:results.filter(r=>r.status==='FAIL').slice(0,8)},null,2));
if(results.some(x=>x.status==='FAIL')) process.exitCode=1;
