'use strict';
(function publish(root) {
  const DEFAULT = Object.freeze({events:4500, bytes:1024*1024, cells:80000});
  const copy = structured => JSON.parse(JSON.stringify(structured, (_key, value) =>
    typeof value === 'number' && (!Number.isFinite(value) || Object.is(value,-0))
      ? {$traceNumber:Object.is(value,-0) ? '-0' : String(value)}
      : typeof value === 'symbol' ? undefined : value));
  const cell = (value, initialized) => initialized ? {state:'value', value:copy(value)} : {state:'uninitialized'};
  const repr = object => JSON.stringify(object);
  const bytes = object => new TextEncoder().encode(repr(object)).length;
  const equal = (a,b) => repr(a) === repr(b);
  const scopes = frames => frames.map(frame =>
    ({id:frame.scopeId, functionName:frame.functionName, callId:frame.callId, parent:frame.callId ? 'main' : null}));
  function scalar(frame,name,type,value,initialized) {
    return {id:frame+':'+name,frame,name,type,...cell(value,initialized)};
  }
  function element(array,index,uninitialized) {
    return {id:'main:'+array.name+'['+index+']',frame:'main',name:array.name,type:array.type,
      index, ...cell(array.values[index],array.values[index] !== uninitialized)};
  }
  function status(result,route) {
    if(route === 'function') return {state:result.status,reason:result.diagnostics[0]?.code || null,
      line:result.diagnostics[0]?.lineNo || null};
    if(result.inputRequired) return {state:'waiting-input',reason:'scanf',line:result.inputRequest?.lineNo};
    if(result.executionStop) {
      const {stopKind,lineNo,resource,limit,attempted} = result.executionStop;
      return {state:['recording-budget','safety-limit'].includes(stopKind) ? 'safety-stop' : 'error',
        reason:stopKind,line:lineNo,...(resource ? {resource,limit,attempted} : {})};
    }
    return {state:!result.hasMain ? 'diagnostic' : result.hasWarnings ? 'warning-continued' : 'completed',reason:null};
  }
  function newRecorder(route, mode, runId, revision, limits, finish) {
    const journal = new Map(), cells = new Map(), loops = [], events = [], flow = [];
    let loopSeq = 0, scanfOrdinal = 0, chargedBytes = 0, chargedCells = 0;
    let cutoff = null, pending = {}, committedOutputLength = 0;
    function guarded(action) {
      if(cutoff) return;
      try { action(); }
      catch (_) { cutoff = {reason:'observer-fault',afterSeq:events.length}; }
    }
    function accept(event, size) {
      const charge = bytes(event);
      const reason = events.length >= limits.events ? 'event-cap' :
        chargedCells+size > limits.cells ? 'cell-cap' :
        chargedBytes+charge > limits.bytes ? 'byte-cap' : null;
      if(reason) {
        cutoff = {reason,afterSeq:events.length};
        return;
      }
      events.push(event);
      chargedBytes += charge;
      chargedCells += size;
    }
    function emit(kind,line,more = {},changed = [],removed = []) {
      const event = {seq:events.length+1,line,kind,frame:'main',
        path:loops.map(item=>({id:item.id,iteration:item.iteration})), ...more};
      if(mode === 'B') event.snapshot = Array.from(cells.values());
      else if(changed.length || removed.length) event.delta = {set:changed, drop:removed};
      accept(event,(event.snapshot?.length || changed.length+removed.length));
    }
    function touch(name,kind,index) { guarded(()=>journal.set(name,{kind,index})); }
    function assignment(label,result,expression) {
      guarded(()=>{ pending = {kind:label ? (label === 'for文の初期化' ? 'for-init' : 'for-update') : 'assign',
        computation:{expression, type:result.type, value:copy(result.value),
          castConversions:copy(result.castConversions || []),mathCalls:copy(result.mathCalls || [])},
        accesses:orderedAccess(result.arrayAccesses || [])}; });
    }
    function update(label) { guarded(()=>{pending.kind=label ? 'for-update' : 'update';}); }
    function orderedAccess(entries, uninitialized) {
      return entries.map(a=>({
        name:a.name,index:a.resolvedIndex ?? a.index,indexExpression:a.sourceIndex,mode:a.mode,
        ...(a.value !== undefined ? {observed:cell(a.value,typeof a.value !== 'symbol' && a.value !== uninitialized)} : {}),
        ...('previousValue' in a ? {previous:cell(a.previousValue,typeof a.previousValue !== 'symbol' && a.previousValue !== uninitialized)} : {})
      }));
    }
    function recordAccess(entries,uninitialized) {
      guarded(()=>{pending.accesses=orderedAccess(entries,uninitialized);});
    }
    function normalStep(step,state,uninitialized,request) {
      guarded(()=>{
        const changed = [], writes = [];
        for(const [name,{kind,index}] of journal) {
          const own = kind === 'array-declare' || kind === 'array-write';
          const next = own
            ? (()=>{const a={name,...state.arrays[name]};return index === undefined ?
              Array.from({length:a.length},(_,i)=>element(a,i,uninitialized)) : [element(a,index,uninitialized)];})()
            : [scalar('main',name,state.variableTypes[name],state.variables[name],state.variables[name] !== uninitialized)];
          for(const value of next) {
            const old = cells.get(value.id);
            if(!equal(old,value)) changed.push(value);
            writes.push({id:value.id,before:old ? cell(old.value,old.state === 'value') : {state:'absent'},
              after:cell(value.value,value.state === 'value')});
            cells.set(value.id,value);
          }
        }
        const decision = step.loopDecision || step.branchDecision;
        const first = journal.values().next().value;
        const kind = step.breakDecision ? 'break' : step.loopDecision ? 'loop-condition' :
          step.branchDecision ? 'branch-condition' : step.scanfInput ? 'scanf' : step.printfOutput ? 'printf' :
          pending.kind || first?.kind || (request ? 'input-wait' : 'annotation');
        // Diagnostic access views can describe failed accesses. Keep them separate from committed reads/writes.
        const accesses = pending.accesses || orderedAccess((step.arrayViews || []).flatMap(v=>v.accesses),uninitialized);
        const out = step.outputAtStep.slice(committedOutputLength);
        const current = loops.at(-1);
        emit(kind,step.lineNo,{originalStep:step.step,
          ...(decision ? {decision:copy(decision)} : {}),
          ...(kind==='loop-condition' ? {iterationCandidate:decision.iteration} : {}),
          ...(step.breakDecision ? {breakDecision:copy(step.breakDecision)} : {}),
          ...(kind==='for-init' || kind==='for-update' ? {visit:current?.id} : {}),
          ...(step.scanfInput ? {input:{...step.scanfInput,ordinal:++scanfOrdinal}} : {}),
          ...(kind==='input-wait' ? {inputRequest:copy(request)} : {}),
          ...(step.initialization ? {initialization:copy(step.initialization)} : {}),
          ...(pending.computation ? {computation:pending.computation} : {}),
          ...(step.mathCalls || step.castConversions ? {mathCalls:copy(step.mathCalls || []),castConversions:copy(step.castConversions || [])} : {}),
          ...(step.printfOutput ? {stdout:out} : {}),
          ...(writes.length ? {writes} : {}),
          ...(accesses.length ? (kind === 'annotation' ? {diagnosticAccesses:accesses} : {accesses}) : {}),
        },changed);
        committedOutputLength = step.outputAtStep.length;
        journal.clear();
        pending = {};
      });
    }
    function coreStep(step,inputIndex) {
      guarded(()=>{
        const next = new Map(), modified = [], gone = [];
        for(const frame of step.scopesAtStep) for(const v of frame.variables) {
          const entry = scalar(frame.scopeId,v.name,v.type,v.value,v.initialized);
          next.set(entry.id,entry);
          if(!equal(cells.get(entry.id),entry)) modified.push(entry);
        }
        for(const key of cells.keys()) if(!next.has(key)) gone.push(key);
        const target = step.target && next.get(step.scopeId+':'+step.target);
        const mutating = ['declare','assign','scanf','return-assign'].includes(step.functionEvent);
        const touched = mutating && target ? [target] :
          step.functionEvent==='arguments' ? modified.filter(v=>v.frame===step.scopeId) : [];
        const writes = touched.map(value=>{
          const old=cells.get(value.id);
          return {id:value.id,before:old ? cell(old.value,old.state==='value') : {state:'absent'},after:cell(value.value,value.state==='value')};
        });
        cells.clear();
        for(const [key,value] of next) cells.set(key,value);
        const meta = {};
        for(const key of ['calleeName','argumentBindings','returnValue','returnType','returnExpression','mathCalls','castConversions','inputRequest']) {
          if(step[key] !== undefined) meta[key] = copy(step[key]);
        }
        emit(step.functionEvent,step.lineNo,{originalStep:step.step,frame:step.scopeId,callId:step.callId,
          frames:scopes(step.scopesAtStep), range:copy(step.range), ...meta,
          ...(step.branchDecision ? {decision:copy(step.branchDecision)} : {}),
          ...(step.scanfInput ? {input:{...step.scanfInput,ordinal:++scanfOrdinal,inputLineIndex:inputIndex-1}} : {}),
          ...(step.printfOutput ? {stdout:step.printfOutput.text} : {}),
          ...(writes.length ? {writes} : {})
        },modified,gone);
      });
    }
    function loop(kind,node,run) {
      if(cutoff) return run();
      let current;
      guarded(()=>{
        current={id:++loopSeq, source:kind+':'+(node.startIndex+1),parent:loops.at(-1)?.id ?? null,
          parentIteration:loops.at(-1)?.iteration ?? null,iteration:null};
        loops.push(current);
        emit('loop-enter',node.startIndex+1,{loop:{...current,kind,endLine:node.endIndex+1}});
      });
      let result;
      try { result=run(); return result; }
      finally {
        if(current) {
          guarded(()=>{
            const reason=result?.exitReason || (result?.status==='normal' ? 'condition-false' :
              result?.stopKind || result?.status || 'aborted-before-loop-return');
            emit('loop-exit',node.startIndex+1,{visit:current.id,reason});
          });
          loops.pop();
        }
      }
    }
    function body(kind,iteration,line) {
      guarded(()=>{
        const current=loops.at(-1);
        if(kind==='body-enter') current.iteration=iteration;
        emit(kind,line,{visit:current.id,iteration});
        // Keep this iteration through the update; the next condition carries its own candidate.
      });
    }
    return {touch,assignment,update,tag:kind=>guarded(()=>{pending.kind=kind;}),recordAccess,normalStep,coreStep,loop,body,
      flow(originalStep,displayStep,omittedRange) {
        // The map has its own hard bound, independent of retained event payloads.
        try {
          if(flow.length < 5001 && (originalStep>0 || omittedRange)) {
            flow.push(omittedRange ? {displayStep,omission:copy(omittedRange)} : {originalStep,displayStep});
          }
        } catch (_) { cutoff ||= {reason:'observer-fault',afterSeq:events.length}; }
      },
      finish(result) {
        // Terminal state comes from the engine envelope. No terminal snapshot may expose a tentative write.
        try {
          if(route==='function') for(const step of result.steps) {
            if(!['error','safety-stop'].includes(step.functionEvent)) flow.push({originalStep:step.step,displayStep:step.step});
          }
          finish({schema:'lite-trace/0.1',runId,revision,route,mode,
            initialState:'empty',events,flow,execution:status(result,route),
            coverage:{committedPrefixThrough:events.length,complete:!cutoff,cutoff},
            budget:{limits:{...limits},bytes:chargedBytes,cells:chargedCells,events:events.length}});
        } catch (_) { /* The observer must not propagate into the product execution. */ }
      }
    };
  }
  function bus(options = {}) {
    const {mode='C',runId='research',revision=0,limits=DEFAULT} = options;
    if(!['B','C'].includes(mode) || typeof runId !== 'string' || runId.length>128 ||
       !Number.isSafeInteger(revision) || revision<0 ||
       Object.keys(DEFAULT).some(key=>!Number.isSafeInteger(limits[key]) || limits[key]<0 || limits[key]>8*DEFAULT[key]))
      throw Error('Invalid research observer configuration');
    let last = null;
    return {create(route){return newRecorder(route,mode,runId,revision,limits,record=>{last=record;});},
      read(){return last;}};
  }
  const api={bus,DEFAULT};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.TraceResearchRecorder=api;
})(globalThis);
