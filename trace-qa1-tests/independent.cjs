'use strict';
const fs=require('node:fs'),path=require('node:path'),strict=require('node:assert/strict');
const {createEngine}=require('../trace-tests/engine.cjs'),{SEED,generate}=require('./generated.cjs');
const core=require('../trace-core.js'),Recorder=require('../trace-recorder.js');
const [base,trace1,funcQa,destination]=process.argv.slice(2);
if(!destination) throw Error('Usage: node independent.cjs BASE TRACE1 FUNC_QA EVIDENCE');
const reference=createEngine(base),normalReference=createEngine(trace1),functionReference=createEngine(funcQa);
const candidate=createEngine(path.resolve(__dirname,'..'));
let checks=0;
function eq(actual,expected,description){
  checks++;
  strict.deepEqual(structuredClone(actual),structuredClone(expected),description);
}
function cell(data){return data?.state==='uninitialized' ? null : data?.value?.$traceNumber==='-0' ? -0 : data?.value;}
function observe(test,engine,seq=1){
  const identity={runId:seq,revision:0,codeGeneration:0,inputGeneration:0};
  return engine.run(test,Recorder.create(identity));
}
function expectedFacts(test,result,log){
  eq(log.coverage.complete,true,'complete log');
  eq(log.execution.state,test.execution||'completed','independent execution state');
  const selector=Object.keys(test.values);
  const columns=selector.map(name=>'main:'+name);
  const document=core.parse(JSON.stringify(log));
  const rows=core.project(document,{columns}).rows;
  eq(rows.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),test.output,'trace stdout');
  eq(columns.map(id=>cell(rows.at(-1)?.after[id])),Object.values(test.values),'trace typed final state');
  const allWrites=rows.flatMap(row=>row.writes||[]);
  for(const {id,values} of test.writes||[]){
    eq(allWrites.filter(write=>write.id===id).map(write=>cell(write.after)),values,id+' write sequence');
  }
  if(test.reads){
    eq(rows.filter(row=>row.kind==='scanf').map(row=>[row.input.raw,row.input.lineIndex,row.input.ordinal]),
      test.reads,'raw input and ordinal');
  }
  if(test.access){
    const written=rows.find(row=>row.kind==='array-write');
    eq(written.accessOrder,'evaluation','explicit access ordering');
    eq(written.accesses.map(a=>[a.name,a.index,a.mode].join(':')),test.access,'array access sequence');
  }
  if(test.decisions) eq(rows.filter(row=>row.kind==='branch-condition').map(row=>row.decision.result),test.decisions,'branch choices');
  for(const row of rows){
    if(row.flow.state==='visible'){
      const step=result.steps[row.flow.step-1];
      eq(step?.lineNo,row.line,'actual FLOW step maps to own source line');
      if(row.kind==='printf') eq(step?.printfOutput?.text,row.stdout,'visible stdout');
    }
  }
  if(test.loops||test.loopCount!==undefined){
    const id='main:'+test.loopColumn;
    const table=core.project(document,{table:'loops',columns:[id]}).rows;
    eq(table.length,test.loops?.length??test.loopCount,'loop condition count');
    if(test.exit) eq(table.at(-1).end,test.exit,'loop ending');
    if(test.loops){
      eq(table.map(row=>[cell(row.conditionAt[id]),cell(row.bodyBefore[id]),cell(row.bodyAfter[id]),cell(row.updateAfter[id])]),
         test.loops.map(row=>[row.at,row.after===undefined?undefined:row.at,row.after,row.update]),'four loop observation points');
    }
  }
}
const rows=generate().map((fixture,i)=>{
  const t=fixture.requiresMath?{...fixture,code:'#include <math.h>\n'+fixture.code}:fixture;
  try{
    const ref=(t.route==='function'?functionReference:reference).run(t).result;
    const disabled=candidate.run(t);
    eq(disabled.result,ref,'entire existing engine result when disabled');
    const {result,log}=observe(t,candidate,i+1);
    eq(result,ref,'entire engine result when observed');
    eq(result.output,t.output,'independent stdout');
    if(t.route==='function'){
      eq(log,undefined,'Function Assist never produces normal TRACE');
      eq(result.status,t.execution||'completed','independent Function Assist state');
      eq(Object.fromEntries(result.variables.map(v=>[v.name,v.value])),t.values,'independent function final state');
    }else{
      eq(normalReference.run(t).result,ref,'L-TRACE1 alone retains normal result');
      expectedFacts(t,result,log);
    }
    return {id:t.id,route:t.route||'normal',status:'PASS'};
  }catch(error){
    return {id:t.id,route:t.route||'normal',status:'FAIL',reason:error.message,code:t.code,input:t.input};
  }
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(destination,{recursive:true});
fs.writeFileSync(path.join(destination,'independent.json'),JSON.stringify({seed:SEED,checks,counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,checks,firstFailures:rows.filter(r=>r.status==='FAIL').slice(0,6)},null,2));
if(counts.FAIL)process.exitCode=1;
