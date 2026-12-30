/* L-TRACE1: 通常解析で確定した事実だけをJSONと表へ渡す。 */
const LiteTraceCore = (() => {
  'use strict';

  const SCHEMA = 'lite-trace/1';
  const LIMITS = Object.freeze({events:4500, bytes:1048576, cells:80000});
  const MAX_DOCUMENT_BYTES = 1572864;
  const MAX_EVENT_BYTES = 262144;
  const MAX_FLOW = 5000;
  const MAX_CELLS = 4096;
  const MAX_COLUMN_COUNT = 64;
  const MAX_PROJECT_CELLS = 200000;
  const MAX_META_NODES = 180000;
  const ENCODER = typeof TextEncoder === 'function' ? new TextEncoder() : null;
  const VALID = new WeakMap();
  const TYPES = new Set(['int','float','double','char']);
  const KINDS = new Set(['declare','assign','update','for-init','for-update','array-declare','array-write','scanf',
    'printf','input-wait','program-end','branch-condition','break','loop-enter','loop-exit','loop-condition','body-enter','body-end']);
  const MUTATIONS = new Set(['declare','assign','update','for-init','for-update','array-declare','array-write','scanf']);
  const BOUNDARIES = new Set(['loop-enter','loop-exit','body-enter','body-end']);
  const STATES = new Set(['completed','waiting-input','warning-continued','error','safety-stop','diagnostic']);
  const CUTOFFS = new Set(['event-cap','byte-cap','cell-cap','state-cap','event-size','observer-fault']);
  const ENGINE_ERRORS = new Set(['input-error','runtime-error','array-error','structural-rejection']);
  const EXIT = new Set(['condition-false','break','safety-limit','runtime-error','array-error','program-ended','aborted','waiting-input','input-error']);
  const FORBIDDEN_KEYS = new Set(['__proto__','prototype','constructor']);
  const ABSENT = Object.freeze({state:'absent'});
  const UNINITIALIZED = Object.freeze({state:'uninitialized'});
  const UNEVALUATED = Object.freeze({state:'not-evaluated'});
  const UNRECORDED = Object.freeze({state:'not-recorded'});
  const UNDECLARED = Object.freeze({state:'not-yet-declared'});
  const UNKNOWN = Object.freeze({state:'missing'});
  const OUTSIDE = Object.freeze({state:'out-of-range'});

  function invalid(reason){ throw new TypeError('Invalid TRACE: '+reason); }
  function integer(value,min,max){ return Number.isSafeInteger(value) && value >= min && value <= max; }
  function text(value,max){ return typeof value === 'string' && value.length <= max; }
  function name(value){ return text(value,512) && /^[A-Za-z_]\w*$/.test(value); }
  function record(value){ return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function own(value,key){ return Object.hasOwn(value,key); }
  function shape(value,required,optional=[]){
    return record(value) && required.every(key => own(value,key)) &&
      Object.keys(value).every(key => required.includes(key) || optional.includes(key));
  }
  function bytes(string){
    if(ENCODER) return ENCODER.encode(string).length;
    // Tests and older JS hosts may not expose TextEncoder. Match UTF-8 replacement semantics for lone surrogates.
    let length = 0;
    for(const character of string){
      const point = character.codePointAt(0);
      length += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    }
    return length;
  }
  function identifier(id){
    if(!text(id,525)) return false;
    return /^main:[A-Za-z_]\w*(?:\[(?:0|[1-9]\d{0,5})\])?$/.test(id);
  }
  function valueOf(value){ return Object.is(value,-0) ? {$traceNumber:'-0'} : value; }
  function negativeZero(value){
    return shape(value,['$traceNumber']) && value.$traceNumber === '-0';
  }
  function packedNumber(value,type){
    if(type === 'int') return Number.isSafeInteger(value) && !Object.is(value,-0);
    if(type === 'char') return integer(value,0,127) && !Object.is(value,-0);
    if(negativeZero(value)) return type === 'float' || type === 'double';
    return typeof value === 'number' && Number.isFinite(value) && !Object.is(value,-0) &&
      (type === 'double' || type === 'float' && Math.fround(value) === value);
  }
  function typed(value,type,allowAbsent=false){
    if(!record(value)) return false;
    if(value.state === 'value') return shape(value,['state','value']) && packedNumber(value.value,type);
    return shape(value,['state']) && (value.state === 'uninitialized' || allowAbsent && value.state === 'absent');
  }
  function same(a,b){
    return a?.state === b?.state && (Object.is(a?.value,b?.value) || negativeZero(a?.value) && negativeZero(b?.value));
  }
  function checkLimits(limits){
    if(!shape(limits,['events','bytes','cells']) ||
      Object.keys(LIMITS).some(key => !integer(limits[key],0,LIMITS[key]))) invalid('recording limits');
  }

  function checkJsonTree(root){
    let nodes = 0;
    function visit(value,depth){
      if(++nodes > MAX_META_NODES || depth > 15) invalid('JSON structure limit');
      if(Array.isArray(value)){
        if(value.length > MAX_FLOW) invalid('array structure limit');
        for(const item of value) visit(item,depth+1);
      }else if(record(value)){
        const keys = Object.keys(value);
        if(keys.length > 40) invalid('object structure limit');
        for(const key of keys){
          if(FORBIDDEN_KEYS.has(key) || key.length > 64) invalid('reserved JSON key');
          visit(value[key],depth+1);
        }
      }else if(typeof value === 'number' && (!Number.isFinite(value) || Object.is(value,-0))){
        invalid('untagged special number');
      }else if(typeof value === 'string' && value.length > MAX_EVENT_BYTES){
        invalid('string structure limit');
      }
    }
    visit(root,0);
  }

  function freezeTree(value){
    if(value && typeof value === 'object'){
      for(const child of Object.values(value)) freezeTree(child);
      if(!Object.isFrozen(value)) Object.freeze(value);
    }
    return value;
  }

  function checkEnvelope(doc){
    if(!shape(doc,['schema','runId','revision','codeGeneration','inputGeneration','route','events','flow','execution','coverage','budget'],['sourceLineCounts']) ||
      doc.schema !== SCHEMA || doc.route !== 'normal' || !integer(doc.runId,1,Number.MAX_SAFE_INTEGER) ||
      !['revision','codeGeneration','inputGeneration'].every(key => integer(doc[key],0,Number.MAX_SAFE_INTEGER)) ||
      !Array.isArray(doc.events) || doc.events.length > LIMITS.events || !Array.isArray(doc.flow) || doc.flow.length > MAX_FLOW){
      invalid('envelope');
    }
    const {coverage,execution,budget,sourceLineCounts} = doc;
    if(own(doc,'sourceLineCounts') && (!Array.isArray(sourceLineCounts) ||
      !integer(sourceLineCounts.length,1,2000) ||
      sourceLineCounts.some(count=>!integer(count,1,60000)))) invalid('source line map');
    const lineLimit=sourceLineCounts ? sourceLineCounts.reduce((a,b)=>a+b,0) : 2000;
    if(lineLimit>60000) invalid('source line map');
    if(!shape(coverage,['complete','afterSeq','reason']) || coverage.afterSeq !== doc.events.length ||
      !(coverage.complete === true && coverage.reason === null || coverage.complete === false && CUTOFFS.has(coverage.reason))) invalid('coverage');
    if(!shape(execution,['state'],['reason','line','resource','limit','attempted']) ||
      !STATES.has(execution.state) || own(execution,'reason') && !text(execution.reason,80) ||
      own(execution,'line') && !integer(execution.line,1,lineLimit)) invalid('execution');
    const needsReason=['waiting-input','error','safety-stop'].includes(execution.state);
    if(needsReason !== own(execution,'reason') || needsReason !== own(execution,'line') ||
      (execution.state==='waiting-input' && execution.reason!=='scanf') ||
      (execution.state==='error' && !ENGINE_ERRORS.has(execution.reason)) ||
      (execution.state==='safety-stop' && !['recording-budget','safety-limit'].includes(execution.reason))) invalid('execution reason');
    if(own(execution,'resource')){
      if(execution.reason !== 'recording-budget' || !['steps','outputCharacters','outputSnapshotCharacters','snapshotCells',
        'metadataCharacters','sourceCharacters','sourceLines','inputCharacters'].includes(execution.resource) ||
        !integer(execution.limit,0,33554432) || !integer(execution.attempted,execution.limit+1,Number.MAX_SAFE_INTEGER)) invalid('engine budget');
    }else if(execution.reason==='recording-budget' || own(execution,'limit') || own(execution,'attempted')) invalid('engine budget context');
    if(!shape(budget,['limits','bytes','cells','events'])) invalid('budget');
    checkLimits(budget.limits);
    if(!['bytes','cells','events'].every(key=>integer(budget[key],0,budget.limits[key])) ||
      budget.events !== doc.events.length) invalid('claimed budget');
    if(coverage.reason==='event-cap' && budget.events!==budget.limits.events ||
       coverage.reason==='cell-cap' && budget.limits.cells-budget.cells>=100 ||
       coverage.reason==='byte-cap' && budget.limits.bytes-budget.bytes>=MAX_EVENT_BYTES) invalid('cutoff budget');
    return lineLimit;
  }

  // Only resolved destinations (e.g. a[2]) can match a declared cell.
  function inputTarget(target, type, state){
    return typeof target === 'string' && TYPES.has(type) &&
      (!target.includes('[') || type === 'int') && identifier('main:'+target) && state.get('main:'+target)?.type === type;
  }

  function writesArray(event){
    return event.kind === 'array-write' ||
      (event.kind === 'scanf' && event.writes?.[0]?.index !== undefined);
  }

  function applyWrites(event,state,arrays){
    const {kind,writes,delta} = event;
    if(!MUTATIONS.has(kind)){
      if(writes !== undefined || delta !== undefined) invalid('unexpected write');
      return 0;
    }
    if(!Array.isArray(writes) || !writes.length || writes.length > (kind === 'array-declare' ? 100 : 1) ||
      delta !== undefined && (!Array.isArray(delta) || !delta.length || delta.length > writes.length)) invalid('write count');
    let changeIndex = 0;
    for(const [index,write] of writes.entries()){
      if(!shape(write,['id','name','type','before','after'],['index']) || !name(write.name) ||
        !TYPES.has(write.type) || !typed(write.before,write.type,true) || !typed(write.after,write.type) ||
        own(write,'index') && (!integer(write.index,0,99) || !(write.type === 'int' || write.type === 'float' && kind !== 'scanf')) ||
        write.id !== 'main:'+write.name+(own(write,'index') ? '['+write.index+']' : '')) invalid('typed write');
      const array = own(write,'index');
      const declaration = kind === 'array-declare' || kind === 'declare';
      if(array !== (kind === 'array-declare' || writesArray(event))) invalid('write kind');
      if(kind === 'array-declare' && (write.index !== index || write.type !== writes[0].type || write.name !== writes[0].name || arrays.has(write.name) ||
        state.has('main:'+write.name))) invalid('array declaration');
      if(writesArray(event) && !(arrays.get(write.name) > write.index)) invalid('array write bounds');
      if(kind === 'declare' && arrays.has(write.name)) invalid('name already used by array');
      const old = state.get(write.id);
      if(declaration === Boolean(old) || (old && old.type !== write.type) || !same(write.before,old?.cell || ABSENT) ||
        !declaration && write.after.state !== 'value') invalid('write before/after');
      if(!same(write.before,write.after)){
        const changed = delta?.[changeIndex++];
        if(!shape(changed,['id','cell']) || changed.id !== write.id || !typed(changed.cell,write.type) ||
          !same(changed.cell,write.after)) invalid('delta disagrees with write');
      }
      state.set(write.id,{type:write.type,cell:write.after});
    }
    if(changeIndex !== (delta?.length || 0) || state.size > MAX_CELLS) invalid('state or delta size');
    if(kind === 'array-declare') arrays.set(writes[0].name,writes.length);
    return writes.length;
  }

  function checkCondition(event){
    const d = event.decision;
    if(!shape(d,['expression','result','value','type'],['next','comparison','cast','math','selected','chainIndex','shortCircuit']) ||
      !text(d.expression,60000) || typeof d.result !== 'boolean' || !TYPES.has(d.type) ||
      !packedNumber(d.value,d.type) || d.result !== (d.value !== 0 && !negativeZero(d.value))) invalid('condition value');
    if(own(d,'shortCircuit') && (!Array.isArray(d.shortCircuit) || !integer(d.shortCircuit.length,1,128) ||
      d.shortCircuit.some(op => (op !== '&&' && op !== '||') || !d.expression.includes(op)))) invalid('short circuit');
    if(event.kind === 'loop-condition'){
      if(!['body','exit','limit'].includes(d.next) || d.result === (d.next === 'exit')) invalid('condition action');
    }else if(own(d,'next') || own(d,'selected') && !(d.result
      ? ['if','else-if'].includes(d.selected)
      : ['next','else','none'].includes(d.selected)) ||
      own(d,'chainIndex') && !integer(d.chainIndex,0,2000)) invalid('branch selection');
  }

  function checkAccesses(event,state,arrays){
    if(event.accesses === undefined){
      if(own(event,'accessOrder') || writesArray(event)) invalid('missing array access');
      return;
    }
    if(!['evaluation','array-view'].includes(event.accessOrder) || !Array.isArray(event.accesses) ||
      !integer(event.accesses.length,1,256)) invalid('access list');
    if(event.kind === 'scanf' && (!writesArray(event) || event.accesses.length !== 1)) invalid('scanf array access');
    for(const access of event.accesses){
      if(!shape(access,['name','index','mode','value'],['expression','before']) || !name(access.name) ||
        !integer(access.index,0,99) || !(arrays.get(access.name)>access.index) ||
        !['read','write'].includes(access.mode) ||
        own(access,'expression') && !text(access.expression,2048)) invalid('array access');
      const id = 'main:'+access.name+'['+access.index+']';
      const slot = state.get(id);
      const observed = {state:'value',value:access.value};
      if(!slot || !packedNumber(access.value,slot.type)) invalid('array access type');
      if(access.mode === 'read'){
        if(!same(slot.cell,observed) || own(access,'before')) invalid('array read value');
      }else{
        const written = event.writes?.[0];
        if(!writesArray(event) || written?.id !== id || !typed(access.before,slot.type) ||
          !same(written.before,access.before) || !same(written.after,observed)) invalid('array write access');
      }
    }
    if(writesArray(event) && (event.accesses.at(-1)?.mode !== 'write' ||
      event.accesses.filter(access=>access.mode === 'write').length !== 1)) invalid('array write access order');
  }

  // 既に記録した入力文字列と格納値を照合する。Cの式やプログラムは実行しない。
  function matchesInput(raw,type,cell){
    // CRLFは実行側で先に正規化する。単独CRはrawに残り得る。
    if(raw.includes('\n') || cell?.state !== 'value') return false;
    if(type === 'char') return raw.length === 1 && raw.charCodeAt(0) === cell.value;
    const value = raw.trim();
    const pattern = type === 'int' ? /^[-+]?\d+$/ : /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
    if(!pattern.test(value)) return false;
    const number = Number(value);
    const stored = type === 'float' ? Math.fround(number) : type === 'int' && number === 0 ? 0 : number;
    return same(cell,{state:'value',value:valueOf(stored)});
  }

  function applyControl(event,stack,visits,lineLimit){
    const {kind,line,path} = event;
    if(kind === 'loop-enter'){
      const parent = stack.at(-1);
      if(!shape(event.loop,['id','kind','header','end','parent','parentIteration']) || event.loop.id !== visits+1 ||
        !['while','for','do-while'].includes(event.loop.kind) || line !== event.loop.header || !integer(event.loop.end,line,lineLimit) ||
        event.loop.parent !== (parent?.id ?? null) || event.loop.parentIteration !== (parent?.iteration ?? null) ||
        parent && (parent.phase !== 'body' ||
          line <= parent.header || event.loop.end >= parent.end)) invalid('loop parent/visit');
      stack.push({...event.loop,iteration:null,phase:'init'});
      visits++;
    }
    if(path.length !== stack.length || path.some((part,i)=>part.id !== stack[i].id ||
        part.iteration !== (kind === 'body-enter' && i === stack.length-1 ? event.iteration : stack[i].iteration))){
      invalid('loop path');
    }
    const loop = stack.at(-1);
    if(loop?.propagated && (kind!=='loop-exit' || event.reason!==loop.propagated)) invalid('child stop propagation');
    if(kind === 'for-init'){
      if(loop?.kind !== 'for' || loop.phase !== 'init' || line !== loop.header) invalid('for initialization');
      loop.phase = 'ready';
    }else if(kind === 'loop-condition'){
      const postTest = loop?.kind === 'do-while';
      if(!loop || line !== (postTest ? loop.end : loop.header) ||
        event.iteration !== (postTest ? loop.iteration : (loop.iteration ?? 0)+1) ||
        !(postTest ? loop.phase === 'body-end' :
          loop.phase === 'ready' || loop.kind === 'while' && ['init','body-end'].includes(loop.phase))) invalid('loop condition order');
      loop.phase = event.decision.next;
      if(loop.phase === 'body') loop.phase = 'before-body';
    }else if(kind === 'body-enter'){
      if(!loop || (loop.phase !== 'before-body' && !(loop.kind === 'do-while' && loop.phase === 'init')) ||
        line !== loop.header || event.iteration !== (loop.iteration ?? 0)+1) invalid('body entry');
      loop.iteration = event.iteration;
      loop.phase = 'body';
    }else if(kind === 'body-end' || kind === 'break'){
      if(loop?.phase !== 'body' || event.iteration !== loop.iteration ||
        (kind === 'body-end' ? line !== loop.end : line <= loop.header || line >= loop.end)) invalid('body ending');
      loop.phase = kind;
    }else if(kind === 'for-update'){
      if(loop?.kind !== 'for' || line !== loop.header || loop.phase !== 'body-end') invalid('for update order');
      loop.phase = 'ready';
    }else if(kind === 'loop-exit'){
      if(!loop || line !== loop.header || !EXIT.has(event.reason) ||
        (['waiting-input','input-error'].includes(event.reason) && loop.phase !== 'body') ||
        (event.reason === 'condition-false' && loop.phase !== 'exit') ||
        (loop.phase === 'exit' && event.reason !== 'condition-false') ||
        (event.reason === 'break' && loop.phase !== 'break') ||
        (event.reason === 'safety-limit' && loop.phase !== 'limit' && loop.propagated !== 'safety-limit') ||
        (loop.phase === 'break' && !['break','aborted'].includes(event.reason))) invalid('loop exit');
      stack.pop();
      const parent=stack.at(-1);
      if(parent && !['condition-false','break'].includes(event.reason)) parent.propagated=event.reason;
    }else if(loop && kind !== 'loop-enter' && (loop.phase !== 'body' || line <= loop.header || line >= loop.end)){
      invalid('statement outside loop body');
    }
    return visits;
  }

  function inspect(doc){
    const lineLimit=checkEnvelope(doc);
    const lineMap=doc.sourceLineCounts?.flatMap((count,index)=>Array(count).fill(index+1));
    const state = new Map(), arrays = new Map(), stack = [], originals = new Set(), flow = new Map();
    const headers = new Set(), closedIterations = new Map(), forEntries = new Map();
    let visits = 0, usedBytes = 0, cells = 0, previousStep = 0, outputLength = 0, inputOrdinal = 0;
    let programEnded = false, inputWaitLine = null, lastInputLine = -1;
    for(const [index,event] of doc.events.entries()){
      if(!shape(event,['seq','line','kind','path'],['originalStep','writes','delta','accesses','accessOrder',
        'decision','stdout','input','request','loop','reason','iteration','computation','initialization','math','cast']) ||
        !KINDS.has(event.kind) || event.seq !== index+1 || !integer(event.line,1,lineLimit) ||
        !Array.isArray(event.path) || event.path.length > 3 || event.path.some(part=>
          !shape(part,['id','iteration']) || !integer(part.id,1,LIMITS.events) ||
          !(part.iteration === null || integer(part.iteration,1,500)))) invalid('event shape or order');
      const boundary = BOUNDARIES.has(event.kind);
      if(boundary ? own(event,'originalStep') : !integer(event.originalStep,previousStep+1,MAX_FLOW)) invalid('STEP origin');
      if(!boundary){
        if(programEnded || inputWaitLine !== null) invalid('event after program end or input wait');
        originals.add(event.originalStep);
        previousStep = event.originalStep;
      }
      const condition = event.kind === 'loop-condition' || event.kind === 'branch-condition';
      if(condition) checkCondition(event);
      else if(own(event,'decision')) invalid('decision context');
      if(own(event,'loop') !== (event.kind === 'loop-enter') || own(event,'reason') !== (event.kind === 'loop-exit') ||
        own(event,'iteration') !== ['loop-condition','body-enter','body-end','break'].includes(event.kind) ||
        own(event,'iteration') && !integer(event.iteration,1,501)) invalid('control fields');
      if(event.kind === 'printf'){
        if(!text(event.stdout,65536) || (outputLength+=event.stdout.length)>65536) invalid('stdout length');
      }else if(own(event,'stdout')) invalid('stdout context');
      if(event.kind === 'scanf'){
        const input=event.input;
        const write=event.writes?.[0];
        if(!shape(input,['specifier','target','type','raw','lineIndex','ordinal']) ||
          !inputTarget(input.target,input.type,state) || 'main:'+input.target !== write?.id ||
          input.type !== write?.type || input.specifier !== {int:'%d',char:'%c',float:'%f',double:'%lf'}[input.type] ||
          !text(input.raw,60000) || !matchesInput(input.raw,input.type,write.after) || input.ordinal !== ++inputOrdinal ||
          !integer(input.lineIndex,lastInputLine+1,60000)) invalid('scanf input');
        lastInputLine = input.lineIndex;
      }else if(own(event,'input')) invalid('input context');
      if(event.kind === 'input-wait'){
        const request=event.request;
        if(!shape(request,['specifier','target','type','ordinal']) || !inputTarget(request.target,request.type,state) ||
          request.specifier !== {int:'%d',char:'%c',float:'%f',double:'%lf'}[request.type] ||
          request.ordinal !== inputOrdinal+1) invalid('input request');
        inputWaitLine = event.line;
      }else if(own(event,'request')) invalid('request context');
      if(event.kind === 'program-end') programEnded = true;
      if(own(event,'computation')){
        const details=event.computation;
        if(!['assign','for-init','for-update'].includes(event.kind) ||
          !shape(details,['expression','type','value']) || !text(details.expression,60000) ||
          !TYPES.has(details.type) || !packedNumber(details.value,details.type)) invalid('evaluated assignment');
      }
      if(own(event,'initialization') && event.kind!=='declare') invalid('initialization context');
      checkAccesses(event,state,arrays);
      cells += applyWrites(event,state,arrays);
      if(event.kind==='loop-condition' && stack.length){
        const active=stack.at(-1);
        const entered=active.kind==='for' ? forEntries.get(active.header)||0 : active.iteration||0;
        if(event.decision.result && (event.decision.next==='limit')!==(entered===500)) invalid('loop safety count');
      }
      const closing = event.kind === 'loop-exit' ? stack.at(-1) : null;
      visits = applyControl(event,stack,visits,lineLimit);
      if(event.kind==='loop-enter') {
        headers.add(event.loop.kind+':'+event.line);
      }
      if(event.kind==='body-enter'){
        if(stack.at(-1).kind==='for') forEntries.set(event.line,(forEntries.get(event.line)||0)+1);
      }
      if(event.kind==='loop-exit'){
        if(doc.coverage.complete && closing.kind !== 'do-while' && closing.iteration >= 7){
          const key=closing.kind+':'+closing.header;
          if(!closedIterations.has(key)) closedIterations.set(key,[]);
          closedIterations.get(key).push(closing.iteration);
        }
        if(event.reason==='aborted' && doc.execution.reason!=='recording-budget' ||
           event.reason==='waiting-input' && (doc.execution.state!=='waiting-input' || inputWaitLine===null) ||
           ENGINE_ERRORS.has(event.reason) && event.reason!==doc.execution.reason ||
           event.reason==='safety-limit' && doc.execution.reason!=='safety-limit' ||
           event.reason==='program-ended' && !programEnded) invalid('unexplained loop unwind');
      }
      const charge = bytes(JSON.stringify(event));
      usedBytes += charge;
      if(charge > MAX_EVENT_BYTES || usedBytes > doc.budget.limits.bytes || cells > doc.budget.limits.cells) invalid('actual recording budget');
    }
    if(doc.coverage.complete && stack.length || cells !== doc.budget.cells || usedBytes !== doc.budget.bytes ||
      doc.execution.state === 'waiting-input' && doc.coverage.complete && inputWaitLine === null ||
      inputWaitLine !== null && (doc.execution.state !== 'waiting-input' || doc.execution.line !== inputWaitLine)){
      invalid('incomplete or inconsistent record');
    }

    let lastDisplay=0, lastOriginal=0;
    const omissions = new Map();
    for(const link of doc.flow){
      if(!record(link) || !integer(link.display,lastDisplay+1,MAX_FLOW)) invalid('FLOW display order');
      lastDisplay = link.display;
      if(own(link,'omission')){
        const range = link.omission;
        if(!shape(link,['display','omission']) || !shape(range,['kind','first','last','sourceLine']) ||
          !['for','while'].includes(range.kind) || range.first!==4 ||
          !integer(range.last,6,499) || !integer(range.sourceLine,1,lineLimit)) invalid('FLOW omission');
        const key=range.kind+':'+range.sourceLine;
        if(!headers.has(key)) invalid('FLOW omission');
        if(doc.coverage.complete){
          if(!omissions.has(key)) omissions.set(key,[]);
          omissions.get(key).push(range.last);
        }
      }else {
        if(!shape(link,['display','original']) || !integer(link.original,lastOriginal+1,MAX_FLOW) ||
          !originals.has(link.original)) invalid('FLOW origin');
        flow.set(link.original,link.display);
        lastOriginal = link.original;
      }
    }
    // 完全な記録では、省略表示1行ごとに別々の実行visitが必要になる。
    // 上限打切り中は終了未収録のvisitの回数を推定しない。
    for(const [key,requests] of omissions){
      const candidates=(closedIterations.get(key) || []).sort((a,b)=>b-a);
      requests.sort((a,b)=>b-a);
      if(requests.some((last,index)=>!(candidates[index]>last))) invalid('FLOW omission visit');
    }
    return {flow, known:new Set(state.keys()), arrayLengths:arrays,lineMap};
  }

  function finish(doc){
    checkJsonTree(doc);
    const details=inspect(doc);
    freezeTree(doc);
    VALID.set(doc,details);
    return doc;
  }

  function parse(source){
    if(!text(source,MAX_DOCUMENT_BYTES) || bytes(source) > MAX_DOCUMENT_BYTES) invalid('UTF-8 document limit');
    return finish(JSON.parse(source));
  }

  function isRecord(doc){
    return record(doc) && VALID.has(doc);
  }

  function originalLine(doc,line){
    return VALID.get(doc)?.lineMap?.[line-1] ?? line;
  }
  function displayLoop(doc,loop){
    return doc.sourceLineCounts ? {...loop,header:originalLine(doc,loop.header),end:originalLine(doc,loop.end)} : loop;
  }
  function displayExecution(doc){
    return doc.sourceLineCounts && own(doc.execution,'line')
      ? Object.freeze({...doc.execution,line:originalLine(doc,doc.execution.line)}) : doc.execution;
  }
  function project(doc,{table='statements',columns=[],fromSeq=1,toSeq=LIMITS.events,limit=LIMITS.events}={}){
    if(!isRecord(doc)) invalid('use parse for external data');
    const details=VALID.get(doc);
    if(!['statements','loops'].includes(table) || !Array.isArray(columns) ||
      columns.length > MAX_COLUMN_COUNT || new Set(columns).size !== columns.length || !columns.every(identifier) ||
      !integer(fromSeq,1,LIMITS.events+1) || !integer(toSeq,fromSeq,LIMITS.events+1) ||
      !integer(limit,0,LIMITS.events)) invalid('projection options');
    const first = Math.min(doc.events.length,fromSeq-1);
    const last = Math.min(doc.events.length,toSeq);
    const postTestVisits = table==='loops' ? new Set(doc.events.filter(event=>
      event.kind==='loop-enter' && event.loop.kind==='do-while').map(event=>event.loop.id)) : null;
    let matchingRows=0;
    for(let index=first; index<last; index++){
      const event=doc.events[index];
      if(table==='statements' || event.kind==='loop-condition' ||
        event.kind==='break' && postTestVisits.has(event.path.at(-1)?.id)) matchingRows++;
    }
    const rowCount=Math.min(matchingRows,limit);
    if(rowCount * columns.length * (table === 'loops' ? 4 : 2) > MAX_PROJECT_CELLS) invalid('projection cells');

    const state=new Map(), loops=new Map(), rows=[];
    let liveRows=0;
    const pick=()=>Object.fromEntries(columns.map(id=>{
      const cell=state.get(id);
      if(cell) return [id,{type:cell.type,...cell.cell}];
      const element=/^main:([^\[]+)\[(\d+)\]$/.exec(id);
      const length=element && details.arrayLengths.get(element[1]);
      if(length && !state.has('main:'+element[1]+'[0]')) return [id,UNDECLARED];
      if(length && Number(element[2])>=length) return [id,OUTSIDE];
      return [id,details.known.has(id) ? UNDECLARED : doc.coverage.complete ? UNKNOWN : UNRECORDED];
    }));
    for(const event of doc.events){
      if((event.seq>toSeq || rows.length>=rowCount) && !liveRows) break;
      const selected=event.seq >= fromSeq && event.seq <= toSeq && rows.length < rowCount;
      const before=table === 'statements' && selected ? pick() : null;
      let changed=0;
      for(const write of event.writes || []){
        const delta=event.delta?.[changed];
        if(delta?.id===write.id){
          state.set(write.id,{type:write.type,cell:delta.cell});
          changed++;
        }
      }
      if(table === 'statements'){
        if(selected){
          const display=details.flow.get(event.originalStep);
          rows.push({...event,line:originalLine(doc,event.line),
            ...(event.loop ? {loop:displayLoop(doc,event.loop)} : {}),before,after:pick(),flow:display ? {state:'visible',step:display} :
            {state:event.originalStep ? 'omitted-from-flow' : 'no-flow-step'}});
        }
        continue;
      }
      const visit=event.path.at(-1)?.id;
      if(event.kind === 'loop-enter') loops.set(visit,{meta:displayLoop(doc,event.loop),row:null});
      const loop=loops.get(visit);
      if(!loop) continue;
      if(loop.meta.kind === 'do-while'){
        if(event.kind === 'body-enter') loop.postBody = {bodyBefore:pick()};
        if(event.kind === 'body-end') Object.assign(loop.postBody, {bodyAfter:pick(),bodyEndSeq:event.seq});
        if(event.kind === 'loop-condition' && selected){
          rows.push({
            visit, source:loop.meta, seq:event.seq, candidate:event.iteration, iteration:event.iteration,
            condition:event.decision.result, conditionAt:pick(), ...loop.postBody, updateAfter:UNEVALUATED,
            updateSeq:null, end:event.decision.next === 'exit' ? 'condition-false' :
              event.decision.next === 'limit' ? 'safety-limit' : 'body-end'
          });
        }
        if(event.kind==='break' && selected){
          rows.push({visit,source:loop.meta,seq:event.seq,candidate:event.iteration,iteration:event.iteration,
            condition:null,conditionAt:UNEVALUATED,bodyBefore:loop.postBody.bodyBefore,
            bodyAfter:pick(),bodyEndSeq:event.seq,updateAfter:UNEVALUATED,updateSeq:null,end:'break'});
        }
        if(event.kind === 'loop-exit') loops.delete(visit);
        continue;
      }
      if(event.kind === 'loop-condition'){
        if(loop.row) liveRows--;
        loop.row=null;
        if(selected){
          loop.row={visit,source:loop.meta,seq:event.seq,candidate:event.iteration,iteration:null,condition:event.decision.result,
            conditionAt:pick(),bodyBefore:UNEVALUATED,bodyAfter:UNEVALUATED,updateAfter:UNEVALUATED,
            bodyEndSeq:null,updateSeq:null,end:event.decision.next === 'exit' ? 'condition-false' :
              event.decision.next === 'limit' ? 'safety-limit' : 'incomplete'};
          rows.push(loop.row);
          liveRows++;
        }
      }else if(loop.row){
        const row=loop.row;
        if(event.kind === 'body-enter') Object.assign(row,{iteration:event.iteration,bodyBefore:pick(),bodyAfter:UNRECORDED});
        if(event.kind === 'body-end' || event.kind === 'break'){
          Object.assign(row,{bodyEndSeq:event.seq,bodyAfter:pick(),end:event.kind});
        }
        if(event.kind === 'for-update') Object.assign(row,{updateSeq:event.seq,updateAfter:pick()});
        if(event.kind === 'loop-exit'){
          row.exitReason=event.reason;
          if(row.end === 'incomplete') row.end=event.reason;
        }
      }
      if(event.kind === 'loop-exit'){
        if(loop.row) liveRows--;
        loops.delete(visit);
      }
    }
    if(table === 'loops' && !doc.coverage.complete){
      // 未収録の境界と、判定・breakにより実行されない境界を区別する。
      for(const {row,meta} of loops.values()){
        if(!row || !row.condition || ['break','safety-limit'].includes(row.end)) continue;
        if(row.iteration === null) row.bodyBefore = row.bodyAfter = UNRECORDED;
        if(meta.kind === 'for' && row.updateSeq === null) row.updateAfter = UNRECORDED;
      }
    }
    return freezeTree({schema:'lite-trace-table/1',table,runId:doc.runId,revision:doc.revision,
      execution:displayExecution(doc),coverage:doc.coverage,range:{fromSeq,toSeq,limit,truncated:rowCount<matchingRows},rows});
  }

  return Object.freeze({SCHEMA,LIMITS,MAX_DOCUMENT_BYTES,MAX_EVENT_BYTES,MAX_FLOW,MAX_CELLS,bytes,valueOf,checkLimits,parse,finish,project,isRecord,matchesInput,originalLine,displayExecution});
})();
if(typeof module === 'object' && module.exports) module.exports = LiteTraceCore;
