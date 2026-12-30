/* L-TRACE1: 確定STEPの観測と、RUN/INPUTの一時データの管理。 */
const LiteTraceRecorder = (() => {
  'use strict';

  const core = typeof module === 'object' && module.exports ? require('./trace-core.js') : LiteTraceCore;
  const {LIMITS,MAX_EVENT_BYTES,MAX_FLOW,MAX_CELLS,valueOf,bytes} = core;
  const HOOKS = ['touch','assignment','update','tag','recordAccess','recordPrintf','condition',
    'normalStep','beginLoop','endLoop','body','flow','finish'];
  const ABSENT = Object.freeze({state:'absent'});
  const EMPTY_CELL = Object.freeze({state:'uninitialized'});
  const META_LIMIT = 110000;
  const MAX_JOURNAL = 4;

  const cell = value => typeof value === 'symbol' ? EMPTY_CELL : {state:'value',value:valueOf(value)};
  const same = (a,b) => a.state === b.state &&
    (Object.is(a.value,b.value) || a.value?.$traceNumber === '-0' && b.value?.$traceNumber === '-0');

  function terminal(result){
    if(result.inputRequired) return {state:'waiting-input',reason:'scanf',line:result.inputRequest.lineNo};
    if(result.executionStop){
      const {stopKind,lineNo,resource,limit,attempted} = result.executionStop;
      return {state:['recording-budget','safety-limit'].includes(stopKind) ? 'safety-stop' : 'error',
        reason:stopKind,line:lineNo,...(resource ? {resource,limit,attempted} : {})};
    }
    return {state:!result.hasMain ? 'diagnostic' : result.hasWarnings ? 'warning-continued' : 'completed'};
  }

  // Copy bounded, already evaluated metadata. Read no source and retain no engine objects.
  function copyMetadata(value,budget={remaining:META_LIMIT},depth=0){
    if(depth > 10 || (budget.remaining-=12)<0) throw new RangeError('TRACE metadata size');
    if(typeof value === 'string'){
      if((budget.remaining-=value.length)<0) throw new RangeError('TRACE metadata text');
      return value;
    }
    if(typeof value === 'number') return valueOf(value);
    if(value === null || typeof value === 'boolean') return value;
    if(Array.isArray(value)){
      if(value.length>256) throw new RangeError('TRACE metadata entries');
      return value.map(item=>copyMetadata(item,budget,depth+1));
    }
    const copy = {};
    if(value && typeof value === 'object'){
      for(const key of Object.keys(value)){
        if(value[key] !== undefined && typeof value[key] !== 'symbol' &&
          !['prototype','constructor','__proto__'].includes(key)){
          copy[key]=copyMetadata(value[key],budget,depth+1);
        }
      }
    }
    return copy;
  }

  function create(identity,limits=LIMITS){
    core.checkLimits(limits);
    const budgetLimits = {...limits};
    const journal = [], cells = new Map(), loops = [], events = [], links = [], originals = new Set();
    const observedHeaders = new Set();
    let visit = 0, inputOrdinal = 0, usedBytes = 0, usedCells = 0;
    let cutoff = null, pending = null, ended = false;
    function truncate(reason){
      cutoff=reason;
      journal.length=0;
      cells.clear();
      loops.length=0;
      pending=null;
    }
    function accept(kind,line,fields={},writes=0){
      const event = {seq:events.length+1,kind,line,path:loops.map(({id,iteration})=>({id,iteration})),...fields};
      if(events.length >= budgetLimits.events) return truncate('event-cap');
      if(usedCells+writes > budgetLimits.cells) return truncate('cell-cap');
      // Product strings, reads, metadata and writes are bounded before constructing the JSON candidate.
      const charge = bytes(JSON.stringify(event));
      if(charge > MAX_EVENT_BYTES) return truncate('event-size');
      if(usedBytes+charge > budgetLimits.bytes) return truncate('byte-cap');
      events.push(event);
      if(fields.originalStep) originals.add(fields.originalStep);
      usedBytes+=charge;
      usedCells+=writes;
    }
    function touch(name,kind,index){
      if(journal.length >= MAX_JOURNAL || name.length > 512) return truncate('event-size');
      journal.push({name,kind,index});
    }
    function assignment(label,result,expression){
      pending={kind:label === 'for文の初期化' ? 'for-init' : label === 'for文の更新' ? 'for-update' : 'assign',
        computation:{expression,type:result.type,value:valueOf(result.value)},
        cast:result.castConversions,math:result.mathCalls,entries:result.arrayAccesses,order:'evaluation'};
    }
    function condition(result){
      pending={condition:{type:result.type,value:valueOf(result.value)},entries:result.arrayAccesses,order:'evaluation'};
    }
    function setAccess(entries){
      if(entries.length>256) return truncate('event-size');
      pending={...pending,entries,order:'evaluation'};
    }
    function recordPrintf(results){
      const accesses=[];
      for(const result of results) for(const access of result.arrayAccesses || []){
        if(accesses.length>=256) return truncate('event-size');
        accesses.push(access);
      }
      const cast=[], math=[];
      for(const result of results){
        for(const item of result.castConversions || []){
          if(cast.length>=256) return truncate('event-size');
          cast.push(item);
        }
        for(const item of result.mathCalls || []){
          if(math.length>=256) return truncate('event-size');
          math.push(item);
        }
      }
      pending={entries:accesses,order:'evaluation',cast,math};
    }
    function makeWrites(state){
      const writes=[], delta=[];
      for(const mutation of journal){
        const {name,kind,index} = mutation;
        const make = (value,type,i)=>{
          const id='main:'+name+(i===undefined?'':'['+i+']');
          const before=cells.get(id) || ABSENT;
          const after=cell(value);
          writes.push({id,name,type,before,after,...(i===undefined?{}:{index:i})});
          if(!same(before,after)) delta.push({id,cell:after});
          cells.set(id,after);
        };
        if(kind === 'array-declare'){
          const array = state.arrays[name];
          for(let i=0;i<array.length;i++) make(array.values[i],array.type,i);
        }else if(kind === 'array-write'){
          make(state.arrays[name].values[index],state.arrays[name].type,index);
        }else{
          make(state.variables[name],state.variableTypes[name]);
        }
      }
      return {writes,delta};
    }
    function accessList(step){
      let entries=pending?.entries;
      const order=entries ? pending.order : 'array-view';
      if(!entries){
        entries=[];
        for(const view of step.arrayViews || []) for(const access of view.accesses || []){
          if(entries.length>=256) throw new RangeError('TRACE array accesses');
          entries.push(access);
        }
      }
      if(!entries.length) return {};
      return {accessOrder:order,accesses:entries.map(access=>({
        name:access.name,index:access.resolvedIndex ?? access.index,mode:access.mode,value:valueOf(access.value),
        ...(access.sourceIndex===undefined?{}:{expression:access.sourceIndex}),
        ...(Object.hasOwn(access,'previousValue')?{before:cell(access.previousValue)}:{})
      }))};
    }
    function normalizeDecision(decision,budget){
      const {condition:expression,result,nextAction,comparison,castConversions,mathCalls,selected,chainIndex} = decision;
      return {expression,result,...pending.condition,
        ...(nextAction?{next:nextAction}:{}),
        ...(decision.shortCircuit ? {shortCircuit:decision.shortCircuit.slice()} : {}),
        ...(comparison?{comparison:copyMetadata(comparison,budget)}:{}),
        ...(castConversions?.length?{cast:copyMetadata(castConversions,budget)}:{}),
        ...(mathCalls?.length?{math:copyMetadata(mathCalls,budget)}:{}),
        ...(selected?{selected}:{}),...(chainIndex===undefined?{}:{chainIndex})};
    }
    function normalStep(step,state,request){
      const current=loops.at(-1);
      const kind = step.breakDecision ? 'break' : step.loopDecision ? 'loop-condition' :
        step.branchDecision ? 'branch-condition' : step.scanfInput ? 'scanf' : step.printfOutput ? 'printf' :
        pending?.kind || journal[0]?.kind || (request ? 'input-wait' : null);
      if(kind){
        if(events.length>=budgetLimits.events) return truncate('event-cap');
        if(cells.size+(journal[0]?.kind==='array-declare'?state.arrays[journal[0].name].length:
          journal[0]?.kind==='declare'?1:0)>MAX_CELLS) return truncate('state-cap');
        try{
          const metadataBudget={remaining:META_LIMIT};
          const decision = step.loopDecision || step.branchDecision;
          const {writes,delta} = makeWrites(state);
          const s=step.scanfInput;
          const input = s ? {specifier:s.specifier,target:s.target,type:s.targetType,raw:s.rawInput,
            lineIndex:s.inputLineIndex,ordinal:++inputOrdinal} : null;
          const cast=pending?.cast || step.castConversions, math=pending?.math || step.mathCalls;
          accept(kind,step.lineNo,{
            originalStep:step.step,
            ...(decision ? {decision:normalizeDecision(decision,metadataBudget)} : {}),
            ...(kind==='loop-condition' ? {iteration:decision.iteration} : {}),
            ...(kind==='break' ? {iteration:current.iteration} : {}),
            ...(input ? {input} : {}),
            ...(kind==='input-wait' ? {request:{specifier:request.specifier,target:request.target,type:request.expectedType,ordinal:request.ordinal}} : {}),
            ...(step.initialization ? {initialization:copyMetadata(step.initialization,metadataBudget)} : {}),
            ...(pending?.computation ? {computation:copyMetadata(pending.computation,metadataBudget)} : {}),
            ...(cast?.length ? {cast:copyMetadata(cast,metadataBudget)} : {}),
            ...(math?.length ? {math:copyMetadata(math,metadataBudget)} : {}),
            ...(step.printfOutput ? {stdout:step.printfOutput.text} : {}),
            ...(writes.length ? {writes} : {}),...(delta.length ? {delta} : {}),...accessList(step)
          },writes.length);
        }catch(error){
          if(error instanceof RangeError) return truncate('event-size');
          throw error;
        }
      }
      journal.length=0;
      pending=null;
    }
    function beginLoop(kind,node){
      const parent=loops.at(-1);
      const loop={id:++visit,kind,header:node.startIndex+1,end:node.endIndex+1,parent:parent?.id??null,parentIteration:parent?.iteration??null};
      loops.push({...loop,iteration:null});
      accept('loop-enter',loop.header,{loop});
      if(!cutoff) observedHeaders.add(kind+':'+loop.header);
      return loop.id;
    }
    function endLoop(id,result){
      const loop=loops.at(-1);
      if(loop?.id !== id) throw Error('TRACE loop ownership');
      const reason=result?.exitReason || (result?.status==='normal'?'condition-false':result?.stopKind||result?.status||'aborted');
      accept('loop-exit',loop.header,{reason});
      loops.pop();
    }
    function body(kind,iteration,line){
      const loop=loops.at(-1);
      if(kind==='body-enter') loop.iteration=iteration;
      accept(kind,line,{iteration});
    }

    const observer={
      get active(){return !cutoff && !ended;},
      touch,assignment,condition,normalStep,beginLoop,endLoop,body,
      tag:kind=>{pending={kind};},
      update:label=>{pending={kind:label==='for文の更新'?'for-update':'update'};},
      recordAccess:(entries,write)=>setAccess([...entries,write]),recordPrintf,
      flow(original,display,omission){
        if(links.length>=MAX_FLOW || ended) return;
        if(omission){
          const {first,last,kind,sourceLine}=omission;
          if(observedHeaders.has(kind+':'+sourceLine)) links.push({display,omission:{first,last,kind,sourceLine}});
        }else if(originals.has(original)) links.push({display,original});
      },
      finish(result,sourceLineCounts){
        if(ended) return null;
        ended=true;
        journal.length=0;
        cells.clear();
        loops.length=0;
        originals.clear();
        observedHeaders.clear();
        pending=null;
        return core.finish({schema:core.SCHEMA,...identity,route:'normal',events,flow:links,execution:terminal(result),
          ...(sourceLineCounts ? {sourceLineCounts} : {}),
          coverage:{complete:cutoff===null,afterSeq:events.length,reason:cutoff},
          budget:{limits:budgetLimits,bytes:usedBytes,cells:usedCells,events:events.length}});
      }
    };
    return observer;
  }

  // Every callback is insulated, including the initial construction and finalization.
  function protect(factory,identity,limits){
    try{
      const recorder=factory(identity,limits);
      let failed=false, finished=false;
      const safe={get active(){
        if(failed || finished) return false;
        try{return recorder.active;}
        catch(_error){failed=true;return false;}
      }};
      for(const name of HOOKS){
        const hook=recorder[name];
        if(typeof hook!=='function') return null;
        safe[name]=(...args)=>{
          if(failed || finished || name!=='finish' && name!=='flow' && !safe.active) return null;
          try{
            const result=hook.apply(recorder,args);
            if(name==='finish') finished=true;
            return result;
          }catch(_error){failed=true;return null;}
        };
      }
      return safe;
    }catch(_error){
      return null;
    }
  }

  function createSession({factory=create,limits=LIMITS}={}){
    let generation=0, run=null, current=null;
    return {
      clear(preserveRun=false){
        generation++;
        current=null;
        if(!preserveRun) run=null;
      },
      begin(action,attempt){
        const token=generation;
        const codeGeneration=attempt.editGeneration, inputGeneration=attempt.inputGeneration;
        if(action!=='input' || run?.codeGeneration!==codeGeneration){
          run={runId:attempt.runId,revision:0,codeGeneration};
        }else run={...run,revision:run.revision+1};
        const identity={...run,inputGeneration};
        const recorder=protect(factory,identity,limits);
        return {
          recorder,
          publish(log){
            if(token===generation && core.isRecord(log) &&
              Object.keys(identity).every(key=>log[key]===identity[key])) current={attempt,log};
          }
        };
      },
      read(attempt){
        return current?.attempt===attempt ? current.log : null;
      }
    };
  }

  return Object.freeze({create:createSafe,createSession});
  function createSafe(identity,limits){
    return protect(create,identity,limits);
  }
})();
if(typeof module === 'object' && module.exports) module.exports = LiteTraceRecorder;
