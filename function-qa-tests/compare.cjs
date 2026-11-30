'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createEngine}=require('./engine.cjs');
const {checks,captureChecks,demandAt,assertBudget}=require('./oracle.cjs');
const {SEED,generate}=require('./generated.cjs');
const {assert,count}=checks();
const [base,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node function-qa-tests/compare.cjs BASELINE EVIDENCE');
const root=path.resolve(__dirname,'..'),baseline=createEngine(base),product=createEngine(root,{probe:true});
const states=['arguments','declare','assign','return','return-assign','call'];
const capCheck=(test,s)=>test.family==='capOutput'
  ? s.outputAtStep.includes('v=') && s.functionEvent==='printf'
  : s.functionEvent===states[test.index%states.length] &&
      (!['declare','assign'].includes(s.functionEvent) || s.functionName==='f');
const rows=[];
const byLimits=new Map();
let previousRuns=0,candidateRuns=0;
for(const test of generate()){
  const {id,family,code,input}=test;
  try{
    previousRuns++;
    const baseResult=baseline.run(code,input).result;
    candidateRuns++;
    const reply=product.run(code,input),r=reply.result;
    assert.deepEqual(r,baseResult,'unlimited result is byte-equivalent by field, including -0');
    assert.equal(r.status,test.status);
    assert.equal(r.output,test.answer);
    for(const [name,value] of Object.entries(test.final)){
      const found=r.variables.find(v=>v.name===name);
      assert.equal(found?.initialized,value!==null);
      assert.equal(found?.value,value);
    }
    if(test.branch!==undefined) assert.equal(r.steps.find(s=>s.functionEvent==='branch-decision').branchDecision.conditionMet,test.branch);
    if(test.calls) assert.equal(r.metrics.calls,test.calls);
    if(test.wait) assert.equal(r.inputRequest.ordinal,test.wait);
    if(test.consumed!==undefined) assert.equal(r.steps.filter(s=>s.functionEvent==='scanf').length,test.consumed);
    if(test.diagnostic){
      assert.equal(r.diagnostics[0].code,test.diagnostic);
      assert.equal(r.steps.at(-1).scopeId,'f#1');
      assert.equal(r.steps.at(-1).scopesAtStep[1].variables.find(v=>v.name==='v').value,test.local);
    }
    captureChecks(assert,reply,input);
    if(test.cap){
      const index=baseResult.steps.findIndex(s=>capCheck(test,s));
      assert(index>=0,'expected target event in independent ordered reference');
      const [resource,demand]=Object.entries(demandAt(baseResult.steps,index))[test.index%3];
      const limits={[resource]:demand-1},key=JSON.stringify(limits);
      if(!byLimits.has(key)) byLimits.set(key,createEngine(root,{probe:true,limits}));
      candidateRuns++;
      const stopped=byLimits.get(key).run(code,input);
      assertBudget(assert,stopped,baseResult,limits,input);
      assert.equal(stopped.result.status,'safety-stop');
    }
    rows.push({id,family,status:'PASS',outcome:test.cap?'budget-stop':test.status});
  }catch(error){
    rows.push({id,family,status:'FAIL',error:error.stack,source:code,input});
  }
}
const byFamily=Object.fromEntries([...new Set(rows.map(r=>r.family))].map(name=>[name,{
  pass:rows.filter(r=>r.family===name&&r.status==='PASS').length,
  fail:rows.filter(r=>r.family===name&&r.status==='FAIL').length
}]));
const failed=rows.filter(r=>r.status==='FAIL').length;
const report={seed:SEED,total:rows.length,passed:rows.length-failed,failed,skipped:0,assertions:count(),
  previousRuns,candidateRuns,byFamily,rows};
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'generated.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({total:report.total,passed:report.passed,failed,assertions:count(),
  representativeFailures:rows.filter(r=>r.status==='FAIL').slice(0,5)}));
if(failed) process.exitCode=1;
