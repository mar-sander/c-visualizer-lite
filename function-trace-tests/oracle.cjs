'use strict';
const assert=require('node:assert/strict');
const t=require('../function-trace.js');
const decode=n=>n && n.$traceNumber==='-0'?-0:n;
const priorCell=variable=>variable?.initialized?{state:'value',value:variable.value}
  : variable?{state:'uninitialized'}:{state:'absent'};
const canonical=c=>c.state==='value'?{state:c.state,value:decode(c.value)}:{state:c.state};
const terminalSet=new Set(['safety-stop','error']);
const tableColumns=(...steps)=>Array.from(new Set(steps.flatMap(s=>s.scopesAtStep.flatMap(f=>f.variables.map(v=>v.key))))).slice(0,64);
function verify(tape,log,rawInput=''){
  let checks=0;
  const eq=(a,b,label)=>{checks++;assert.deepEqual(a,b,label);};
  const terminal=tape.steps.at(-1),hasDiagnostic=terminalSet.has(tape.status);
  const success=tape.steps.filter(s=>!terminalSet.has(s.functionEvent));
  const observed=log.events, count=log.coverage.afterSeq;
  const parser=t.parse(JSON.stringify(log));
  eq(log.schema,'lite-trace/2');eq(log.coverage.afterSeq,observed.length);
  eq(log.execution.status,tape.status);eq(log.execution.attemptedCalls,tape.metrics.calls);
  eq(log.execution.activeScopeId,terminal?.activeScopeId||'main');
  eq(log.execution.terminalStep,hasDiagnostic?terminal.step:null);
  if(hasDiagnostic){
    const d=tape.diagnostics[0];
    eq(log.execution.diagnostic,{code:d.code,phase:d.phase,line:d.lineNo,callLine:d.callLineNo,functionName:d.functionName});
  }
  eq(log.execution.request,tape.inputRequest||null);
  if(log.coverage.complete)eq(count,success.length);
  else eq(count<success.length,true);
  const rawLines=rawInput.replace(/\r\n/g,'\n').split('\n');
  let scan=0,previousLine=-1,previous,callEvents=0;
  for(const [index,e] of observed.entries()){
    const s=success[index],kind=s.functionEvent;
    eq([e.seq,e.kind,e.line,e.scopeId],[s.step,kind,s.lineNo,s.activeScopeId]);
    const oldFrame=previous?.scopesAtStep.find(f=>f.scopeId===s.activeScopeId);
    const frame=s.scopesAtStep.find(f=>f.scopeId===s.activeScopeId);
    const writes=(kind==='arguments')?s.argumentBindings.map(b=>b.parameterName):
      ['declare','assign','return-assign','scanf'].includes(kind)?[s.target]:[];
    eq((e.writes||[]).map(w=>w.id),writes.map(name=>s.activeScopeId+':'+name));
    const changes=[];
    for(const [i,w] of (e.writes||[]).entries()){
      const prior=priorCell(oldFrame?.variables.find(v=>v.name===writes[i]));
      const after=frame.variables.find(v=>v.name===writes[i]);
      eq(w.type,after.type);eq(canonical(w.before),prior);eq(canonical(w.after),priorCell(after));
      if(prior.state!==w.after.state || !Object.is(prior.value,decode(w.after.value)))changes.push(w.id);
    }
    eq((e.delta||[]).map(d=>d.id),changes);
    if(kind==='call'){
      callEvents++;
      eq(e.call.id,s.callId);eq(e.call.callee,s.calleeName);
      eq(e.call.bindings.map(b=>[b.expression,b.source[0],decode(b.source[1]),b.parameter,b.bound[0],decode(b.bound[1])]),
        s.argumentBindings.map(b=>[b.expression,b.sourceType,b.sourceValue,b.parameterName,b.parameterType,b.value]));
    }
    if(kind==='arguments')eq([e.parent,e.callId],['main',s.callId]);
    if(kind==='return-assign')eq([e.callId,decode(e.writes[0].after.value)],[s.callId,s.storedValue]);
    if(kind==='branch-decision'){
      const d=s.branchDecision;
      eq([e.decision.expression,e.decision.result,e.decision.branch],[d.condition,d.conditionMet,d.selectedBranch]);
      eq(e.decision.comparison?.operator,d.comparison?.operator);
    }
    if(kind==='return'){
      eq([e.returning.expression,e.returning.source[0],decode(e.returning.source[1]),e.returning.converted[0],decode(e.returning.converted[1])],
        [s.returnExpression.expression,s.returnExpression.type,s.returnExpression.value,s.returnType,s.returnValue]);
    }
    if(kind==='printf')eq(e.stdout,s.printfOutput.text);
    if(kind==='scanf'){
      while(rawLines[++previousLine].trim()===''){}
      eq(e.input,{raw:rawLines[previousLine],lineIndex:previousLine,ordinal:++scan,target:s.target,specifier:s.scanfInput.specifier});
    }
    if(kind==='input-wait')eq(e.request,s.inputRequest);
    previous=s;
  }
  const columns=tableColumns(...success.slice(0,count));
  const statementColumns=columns.slice(0,Math.floor(200000/(Math.max(1,count)*2)));
  const proj=t.project(parser,{columns:statementColumns});
  eq(proj.rows.length,count);
  if(proj.rows.length){
    const last=proj.rows.at(-1);
    for(const scope of previous.scopesAtStep)for(const variable of scope.variables.filter(v=>statementColumns.includes(v.key))){
      eq(canonical(last.after[variable.key]),priorCell(variable));
    }
    eq(last.flow,tape.status==='completed'?{state:'visible',step:previous.step}:{state:'no-flow-step'});
  }
  eq(observed.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),previous?.outputAtStep||'');
  const calls=t.project(parser,{table:'calls',columns}).rows;
  eq(calls.length,callEvents);
  for(const row of calls){
    const returned=success.find(s=>s.functionEvent==='return-assign'&&s.callId===row.id&&s.step<=count);
    if(returned){
      eq(row.status,'resumed');eq(row.restore.seq,returned.step);
      eq(row.restore.write.id,'main:'+returned.target);eq(decode(row.restore.write.after.value),returned.storedValue);
    }else eq(row.status,log.coverage.complete?'stopped':'not-recorded');
  }
  return {checks,doc:parser,calls};
}
module.exports={verify,decode};
