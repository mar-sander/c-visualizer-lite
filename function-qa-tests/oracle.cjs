'use strict';
const strict=require('node:assert/strict');
function checks(){
  let assertions=0;
  const wrap=fn=>(...args)=>{assertions++;return fn(...args);};
  const assert=wrap(strict);
  for(const attr of ['equal','deepEqual','notEqual','notDeepEqual','match','throws']) assert[attr]=wrap(strict[attr]);
  return {assert,count:()=>assertions};
}
function captureChecks(assert,reply,input=''){
  const {result:r,probe:p}=reply;
  const terminal=['error','safety-stop'].includes(r.steps.at(-1)?.functionEvent);
  const prefix=terminal?r.steps.slice(0,-1):r.steps;
  const previous=prefix.at(-1);
  assert.equal(r.output,previous?.outputAtStep||'','stdout must be the last commit');
  assert.deepEqual(r.variables,previous?.scopesAtStep[0].variables||[],'public main must be the last commit');
  if(terminal){
    assert.deepEqual(r.steps.at(-1).scopesAtStep,previous?.scopesAtStep||
      [{functionName:'main',scopeId:'main',callId:0,variables:[]}],'terminal frame must be the last commit');
    assert.equal(r.steps.at(-1).scopeId,previous?.activeScopeId||'main');
    assert.equal(r.steps.at(-1).outputAtStep,r.output);
    assert.equal(r.steps.at(-1).diagnosticCode,r.diagnostics[0].code);
  }
  assert.deepEqual(r.steps.map(s=>s.step),r.steps.map((_,i)=>i+1));
  const measurements=r.steps.reduce((sum,s)=>[
    sum[0]+s.scopesAtStep.reduce((n,frame)=>n+frame.variables.length,0),
    sum[1]+s.outputAtStep.length
  ],[0,0]);
  assert.deepEqual([r.metrics.snapshotCells,r.metrics.outputSnapshotCharacters],measurements);
  assert.equal(r.metrics.steps,r.steps.length);
  const capture=r.steps.filter(s=>s.functionEvent==='scanf');
  const inputParts=input.replace(/\r\n/g,'\n').split('\n');
  let index=0;
  for(const s of capture){
    while(inputParts[index]?.trim()==='') index++;
    assert.equal(s.scanfInput.rawInput,inputParts[index++]);
  }
  if(p){
    const stripFrames=frames=>frames.map(({scopeId,variables})=>({scopeId,
      variables:variables.map(({name,type,initialized,value})=>({name,type,initialized,value}))}));
    assert.deepEqual(p.scopes,stripFrames(previous?.scopesAtStep||[{scopeId:'main',variables:[]}]),'live tables equal committed state');
    assert.equal(p.active,previous?.activeScopeId||'main');
    assert.equal(p.output,r.output);
    assert.equal(p.inputIndex,index,'live cursor advances only with a committed scanf');
    assert.equal(p.successfulScanfCount,capture.length);
    assert.deepEqual(p.inputRequest,r.inputRequest||null);
    assert.equal(p.callCount,r.metrics.calls);
    assert.equal(p.statementsExecuted,r.metrics.statementsExecuted);
  }
}
function demandAt(steps,index){
  const reached=steps.slice(0,index+1);
  return {
    steps:reached.length+1,
    snapshotCells:reached.reduce((total,s)=>total+s.scopesAtStep.reduce((n,scope)=>n+scope.variables.length,0),0),
    outputSnapshotCharacters:reached.reduce((total,s)=>total+s.outputAtStep.length,0)
  };
}
function stopIndex(steps,limits){
  let cells=0,out=0;
  for(const [i,s] of steps.entries()){
    cells+=s.scopesAtStep.reduce((n,scope)=>n+scope.variables.length,0);
    out+=s.outputAtStep.length;
    if(i+1>=limits.steps || cells>limits.snapshotCells || out>limits.outputSnapshotCharacters) return i;
  }
  return -1;
}
function assertBudget(assert,reply,reference,limits,input=''){
  const {result:r}=reply;
  captureChecks(assert,reply,input);
  const first=stopIndex(reference.steps,limits);
  if(first===-1){
    assert.deepEqual(r,{...reference,limits:{...reference.limits,...limits}});
    return;
  }
  const rejected=reference.steps[first];
  const prefix=reference.steps.slice(0,first);
  assert.equal(r.status,'safety-stop');
  assert.equal(r.ok,false);
  assert.equal(r.inputRequired,undefined);
  assert.deepEqual(r.steps.slice(0,-1),prefix,'committed records must match the unlimited baseline');
  assert.equal(r.steps.at(-1).functionEvent,'safety-stop');
  assert.equal(r.diagnostics.length,1);
  assert.equal(r.diagnostics[0].code,'RECORD_LIMIT');
  assert.equal(r.diagnostics[0].phase,'runtime');
  const argumentsFromCall=rejected.functionEvent==='arguments'?prefix.findLast(s=>s.functionEvent==='call'):null;
  assert.equal(r.diagnostics[0].lineNo,argumentsFromCall?.lineNo||rejected.lineNo);
  const attempted=prefix.filter(s=>s.functionEvent==='call').length+Number(rejected.functionEvent==='call');
  assert.equal(r.metrics.calls,attempted);
  assert(r.metrics.statementsExecuted<=reference.metrics.statementsExecuted);
}
module.exports={checks,captureChecks,demandAt,assertBudget};
