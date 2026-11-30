'use strict';
// Pure JSON replay. No source, engine, parser, DOM, or expression evaluator is imported.
const { TextDecoder } = require('node:util');
const MAX_FILE_BYTES=16*1024*1024, MAX_EVENTS=36000, MAX_PROJECT_CELLS=200000;
const MAX_STATE_CELLS=20000, MAX_SCOPED_CELLS=40000;
const kinds=new Set(['declare','assign','update','for-init','for-update','array-declare','array-write',
  'scanf','printf','input-wait','program-end','branch-condition','branch-decision','break','annotation',
  'loop-enter','loop-exit','loop-condition','body-enter','body-end','call','arguments','return','return-assign']);
const types=new Set(['int','float','double','char']);
const allowedTerminal=new Set(['completed','waiting-input','warning-continued','safety-stop','error','diagnostic']);
const outOfScope=Object.freeze({state:'out-of-scope'});
const missing=Object.freeze({state:'missing'});
const notDeclared=Object.freeze({state:'not-yet-declared'});
const notRecorded=Object.freeze({state:'not-recorded'});
const notEvaluated=Object.freeze({state:'not-evaluated'});
const fail=message=>{throw Error('Invalid TRACE: '+message);};
const integer=(value,min=0)=>Number.isSafeInteger(value)&&value>=min;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function numeric(value) {
  return (typeof value==='number'&&Number.isFinite(value)) ||
    (object(value) && Object.keys(value).length===1 &&
      ['-0','NaN','Infinity','-Infinity'].includes(value.$traceNumber));
}
function cellValid(cell) {
  return object(cell) && typeof cell.id==='string' && cell.id.length<=600 &&
    typeof cell.name==='string' && cell.name.length<=500 && typeof cell.frame==='string' && types.has(cell.type) &&
    (cell.index===undefined || (integer(cell.index)&&cell.index<100)) &&
    cell.id===cell.frame+':'+cell.name+(cell.index===undefined?'':'['+cell.index+']') &&
    ((cell.state==='value' && numeric(cell.value)) || (cell.state==='uninitialized' && !('value' in cell)));
}
function parse(buffer) {
  if(typeof buffer==='string' && Buffer.byteLength(buffer)>MAX_FILE_BYTES) fail('file size');
  if(typeof buffer!=='string' && (!ArrayBuffer.isView(buffer) || buffer.byteLength>MAX_FILE_BYTES)) fail('file size');
  const doc=JSON.parse(typeof buffer==='string' ? buffer : new TextDecoder('utf-8',{fatal:true}).decode(buffer));
  validate(doc);
  return doc;
}
function validate(doc) {
  if(!object(doc)||doc.schema!=='lite-trace/0.1'||!['B','C'].includes(doc.mode)||
    !['normal','function'].includes(doc.route)||doc.initialState!=='empty'||
    typeof doc.runId!=='string'||doc.runId.length>128||!integer(doc.revision)||
    !Array.isArray(doc.events)||doc.events.length>MAX_EVENTS||!Array.isArray(doc.flow)||doc.flow.length>5001||
    !object(doc.execution)||!allowedTerminal.has(doc.execution.state)||!object(doc.coverage)||
    doc.coverage.committedPrefixThrough!==doc.events.length||
    !(doc.coverage.complete===true && doc.coverage.cutoff===null ||
      doc.coverage.complete===false && doc.coverage.cutoff?.afterSeq===doc.events.length &&
      ['byte-cap','cell-cap','event-cap','observer-fault'].includes(doc.coverage.cutoff?.reason))) fail('envelope');
  let original=0, stdout=0, recordedCells=0, recordedBytes=0;
  const budget=doc.budget;
  if(!object(budget)||!object(budget.limits)||!['bytes','cells','events'].every(key=>
    integer(budget[key])&&integer(budget.limits[key])&&budget[key]<=budget.limits[key])) fail('budget');
  const validateCells=values=>{
    if(!Array.isArray(values)||values.length>MAX_STATE_CELLS) fail('cells');
    const keys=new Set();
    for(const value of values) {
      if(!cellValid(value)||keys.has(value.id)) fail('cell shape or duplicate key');
      keys.add(value.id);
    }
    return keys;
  };
  for(const [i,e] of doc.events.entries()) {
    if(!object(e)||e.seq!==i+1||!integer(e.line,1)||!kinds.has(e.kind)||typeof e.frame!=='string'||
      !Array.isArray(e.path)||e.path.length>3||
      e.path.some(p=>!object(p)||!integer(p.id,1)||!(p.iteration===null||integer(p.iteration,1)))) fail('event shape or order');
    if(e.originalStep!==undefined) {
      if(!integer(e.originalStep,original+1)) fail('original STEP order');
      original=e.originalStep;
    }
    if(e.stdout!==undefined) {
      if(typeof e.stdout!=='string'||e.kind!=='printf') fail('stdio shape');
      if((stdout+=e.stdout.length)>65536) fail('stdout size');
    }
    if(e.frames!==undefined && (!Array.isArray(e.frames)||e.frames.length<1||e.frames.length>2||
      e.frames.some(f=>typeof f?.id!=='string')||!e.frames.some(f=>f.id===e.frame))) fail('frame shape');
    const truth=e.decision?.result ?? e.decision?.conditionMet;
    if(['loop-condition','branch-condition','branch-decision'].includes(e.kind) &&
       (typeof truth!=='boolean'||typeof e.decision.condition!=='string')) fail('condition');
    if(e.kind==='loop-condition' && (!integer(e.iterationCandidate,1)||
        !['body','exit','limit'].includes(e.decision.nextAction)||
        (truth===(e.decision.nextAction==='exit')))) fail('loop decision');
    if(doc.mode==='B') {
      validateCells(e.snapshot);
      if(e.delta!==undefined) fail('mixed modes');
      recordedCells+=e.snapshot.length;
    } else {
      if(e.snapshot!==undefined) fail('mixed modes');
      if(e.delta!==undefined) {
        const keys=validateCells(e.delta.set);
        const drop=e.delta.drop;
        if(!Array.isArray(drop)||drop.length>MAX_STATE_CELLS||new Set(drop).size!==drop.length||
          drop.some(key=>typeof key!=='string'||keys.has(key))) fail('delta remove');
        recordedCells+=e.delta.set.length+drop.length;
      }
    }
    recordedBytes+=Buffer.byteLength(JSON.stringify(e));
  }
  if(budget.events!==doc.events.length||budget.cells!==recordedCells||budget.bytes!==recordedBytes) fail('usage totals');
  const originals=new Set(), displayIds=new Set();
  for(const link of doc.flow) {
    if(!object(link)||!integer(link.displayStep,1)||link.displayStep>5001||displayIds.has(link.displayStep)) fail('FLOW link');
    displayIds.add(link.displayStep);
    if(link.omission===undefined) {
      if(!integer(link.originalStep,1)||originals.has(link.originalStep)) fail('FLOW duplicate or missing origin');
      originals.add(link.originalStep);
    } else if(link.originalStep!==undefined||!['for','while'].includes(link.omission?.kind)||
      !integer(link.omission?.first,1)||!integer(link.omission?.last,link.omission.first)||
      !integer(link.omission?.sourceLine,1)) fail('FLOW omission');
  }
}
function project(doc, selection = []) {
  validate(doc);
  if(!Array.isArray(selection) || selection.length>64 || new Set(selection).size!==selection.length ||
     selection.some(id=>typeof id!=='string'||id.length>600) ||
     selection.length*(2*doc.events.length+3*doc.events.length)>MAX_PROJECT_CELLS) fail('projection size');
  const flow=new Map(doc.flow.filter(item=>item.originalStep).map(item=>[item.originalStep,item.displayStep]));
  const known=new Map(), loops=new Map(), open=[], statements=[], iterations=[];
  let state=new Map(), frames=new Set(['main']), output='';
  for(const event of doc.events) for(const value of event.snapshot||event.delta?.set||[]) {
    known.set(value.id,value.frame);
    if(known.size>MAX_SCOPED_CELLS) fail('too many identifiers');
  }
  function chosen() {
    const projected={};
    for(const id of selection) {
      const current=state.get(id), frame=known.get(id);
      const value=current
        ? (current.state==='value' ? {state:'value',type:current.type,value:current.value} : {state:'uninitialized',type:current.type})
        : frame===undefined ? missing : frames.has(frame) ? notDeclared : outOfScope;
      Object.defineProperty(projected,id,{value,enumerable:true});
    }
    return projected;
  }
  function visit(id) {
    const loop=loops.get(id);
    if(!loop) fail('unknown loop visit');
    return loop;
  }
  for(const event of doc.events) {
    const before=chosen(), {snapshot,delta,...fields}=event;
    if(snapshot) state=new Map(snapshot.map(value=>[value.id,value]));
    else if(delta) {
      for(const key of delta.drop) if(!state.delete(key)) fail('remove unknown identifier');
      for(const value of delta.set) state.set(value.id,value);
    }
    if(state.size>MAX_STATE_CELLS) fail('state size');
    if(event.frames) frames=new Set(event.frames.map(frame=>frame.id));
    const after=chosen();
    const shown=flow.get(event.originalStep);
    const link=shown ? {state:'visible',step:shown} : event.originalStep
      ? {state:'omitted-from-flow'} : {state:'no-flow-step'};
    if(event.kind!=='annotation') statements.push({...fields, before,after,flow:link});
    if(event.stdout!==undefined) output+=event.stdout;
    if(event.kind==='loop-enter') {
      if(!integer(event.loop?.id,1)||loops.has(event.loop.id)||
        event.loop.parent!==(open.at(-1)??null)||
        event.path.at(-1)?.id!==event.loop.id) fail('loop enter');
      loops.set(event.loop.id,{...event.loop,row:null,exit:null,entered:0});
      open.push(event.loop.id);
    }
    if(event.path.length!==open.length || event.path.some((p,i)=>p.id!==open[i])) fail('loop ancestry');
    if(event.kind==='loop-condition') {
      const loop=visit(open.at(-1));
      if(loop.row?.entered && loop.row.bodyEndSeq===null && loop.row.end==='incomplete') fail('condition before body end');
      if(event.iterationCandidate!==loop.entered+1) fail('condition candidate');
      const {result,nextAction}=event.decision;
      loop.row={visit:loop.id,source:loop.source,parent:loop.parent,parentIteration:loop.parentIteration,
        conditionSeq:event.seq,candidate:event.iterationCandidate,iteration:null,entered:false,
        condition:result,conditionAt:after,bodyBefore:notEvaluated,bodyAfter:notEvaluated,bodyEndSeq:null,
        updateSeq:null,updateAfter:notEvaluated,end:nextAction==='exit'?'condition-false':
          nextAction==='limit'?'safety-limit':'incomplete'};
      iterations.push(loop.row);
    }
    if(event.kind==='body-enter') {
      const loop=visit(event.visit);
      if(open.at(-1)!==event.visit||loop.row?.end!=='incomplete'||loop.row.entered||
        event.iteration!==loop.row.candidate) fail('body entry');
      loop.entered++;
      Object.assign(loop.row,{iteration:event.iteration,entered:true,bodyBefore:after,bodyAfter:notRecorded});
    }
    if(event.kind==='body-end'||event.kind==='break') {
      const loop=visit(event.kind==='break'?open.at(-1):event.visit);
      if(open.at(-1)!==loop.id||!loop.row?.entered||loop.row.bodyEndSeq!==null) fail('body end');
      Object.assign(loop.row,{bodyAfter:after,bodyEndSeq:event.seq,end:event.kind==='break'?'break':'body-end'});
    }
    if(event.kind==='for-update') {
      const loop=visit(event.visit);
      if(open.at(-1)!==loop.id||!loop.row?.bodyEndSeq||loop.row.updateSeq||loop.row.end!=='body-end') fail('for update');
      Object.assign(loop.row,{updateSeq:event.seq,updateAfter:after});
    }
    if(event.kind==='loop-exit') {
      const loop=visit(event.visit);
      if(open.pop()!==event.visit||loop.exit) fail('loop exit');
      if(event.reason==='condition-false' && loop.row?.end!=='condition-false') fail('false exit without condition');
      if(event.reason==='break' && loop.row?.end!=='break') fail('break exit without break');
      loop.exit={seq:event.seq,reason:event.reason};
      if(loop.row?.end==='incomplete') loop.row.end=event.reason;
    }
  }
  if(open.length && doc.coverage.complete) fail('complete log has open loop');
  return {schema:'lite-trace-table/0.1',runId:doc.runId,revision:doc.revision,execution:doc.execution,
    coverage:doc.coverage,stdoutPrefix:output,statements,iterations,
    loops:[...loops.values()].map(({row,...loop})=>loop),finalCells:[...state.values()]};
}
function fromFlow(result) {
  // Deliberately keep formatted displays as text. Do not reconstruct omitted events or change attribution.
  return {schema:'lite-flow-extract/0.1',fidelity:'retained-flow-only',
    rows:result.steps.map(step=>{
      const decision=step.loopDecision||step.branchDecision||null;
      return {displayStep:step.step,line:step.lineNo,
        kind:step.stepKind==='loop-omission'?'omission':step.functionEvent||'display-step',
        decision:decision ? {expression:decision.condition,truth:decision.result??decision.conditionMet} : null,
        outputSnapshot:step.outputAtStep??null,
        scalarDisplays:step.variablesAtStep??null,scopes:step.scopesAtStep??null,
        arrayViews:step.arrayViews??null,omission:step.omittedRange??null};
    })};
}
module.exports={parse,project,fromFlow};
