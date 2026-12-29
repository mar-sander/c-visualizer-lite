/* L-TRACE2: 関数コアの確定済み事実を、独立したv2記録と表へ渡す。 */
const LiteFunctionTrace = (() => {
  'use strict';
  const common = typeof module === 'object' && module.exports ? require('./trace-core.js') : LiteTraceCore;
  const {bytes,valueOf,matchesInput} = common;
  const SCHEMA = 'lite-trace/2';
  const LOOP_SCHEMA = 'lite-trace/3';
  const LOOP_KINDS = new Set(['loop-enter','for-init','loop-condition','update','for-update','loop-exit','body-enter','body-end']);
  const LIMITS = Object.freeze({events:4500, bytes:1048576, cells:80000, scopes:100});
  const DOCUMENT_BYTES = 1572864;
  const EVENT_BYTES = 262144;
  const TREE_NODES = 180000;
  const TREE_DEPTH = 15;
  const ENVELOPE_NODES = 128;
  const MAX_OUTPUT = 65536;
  const MAX_SOURCE = 60000;
  const MAX_STEPS = 5000;
  const MAX_LOOP_ITERATIONS = 500; // v3記録の反復契約
  const FRAME_CELLS = 128;
  const TABLE_CELLS = 200000;
  const TYPES = ['int','char','float','double'];
  const FUNCTION_TYPES = ['int','float','double'];
  const INPUT = {int:'%d',char:'%c',float:'%f',double:'%lf'};
  const IDENTITY = ['runId','revision','codeGeneration','inputGeneration'];
  const EXTRA = Object.freeze({
    declare:['writes'], assign:['writes'], call:['call'], arguments:['callId','parent','writes'],
    'branch-decision':['decision'], scanf:['input','writes'], 'input-wait':['request'],
    printf:['stdout'], return:['returning'], 'return-resume':['callId'], 'return-assign':['callId','writes'], 'program-end':[],
    'loop-enter':[], 'for-init':['writes'], 'loop-condition':['decision'],
    update:['writes'], 'for-update':['writes'], 'loop-exit':['reason'], 'body-enter':[], 'body-end':[]
  });
  const CUTS = ['event-cap','byte-cap','cell-cap','scope-cap','event-size','node-cap'];
  const OBSERVERS = new WeakMap(), RECORDS = new WeakMap();
  const ABSENT = Object.freeze({state:'absent'});
  const UNINITIALIZED = Object.freeze({state:'uninitialized'});
  const MISSING = Object.freeze({state:'missing'});
  const UNRECORDED = Object.freeze({state:'not-recorded'});
  const UNDECLARED = Object.freeze({state:'not-yet-declared'});
  const ENDED = Object.freeze({state:'ended-scope'});
  const NOT_EVALUATED = Object.freeze({state:'not-evaluated'});

  function invalid(reason) { throw new TypeError('Invalid Function TRACE: '+reason); }
  function int(value,min,max) { return Number.isSafeInteger(value) && value>=min && value<=max && !Object.is(value,-0); }
  function text(value,max) { return typeof value==='string' && value.length<=max; }
  function name(value) { return text(value,128) && /^[A-Za-z_]\w*$/.test(value); }
  function object(value) { return value!==null && typeof value==='object' && !Array.isArray(value); }
  function shape(value,keys) {
    return object(value) && Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
  }
  function identityValid(value) {
    return IDENTITY.every(key=>int(value[key],key==='runId'?1:0,Number.MAX_SAFE_INTEGER));
  }
  function scopeId(value) {
    return value==='main' || text(value,132) && /^[A-Za-z_]\w*#(?:[1-9]\d?|100)$/.test(value) &&
      name(value.slice(0,value.indexOf('#'))) && !value.startsWith('main#');
  }
  function tagged(value) { return shape(value,['$traceNumber']) && value.$traceNumber==='-0'; }
  function unpack(value) { return tagged(value)?-0:value; }
  function num(value,type) {
    if(tagged(value)) return ['float','double'].includes(type);
    if(typeof value!=='number' || !Number.isFinite(value) || Object.is(value,-0)) return false;
    if(type==='int') return Number.isSafeInteger(value);
    if(type==='char') return int(value,0,127);
    return type==='double' || type==='float' && Math.fround(value)===value;
  }
  function typed(value,types=TYPES) {
    return Array.isArray(value) && value.length===2 && types.includes(value[0]) && num(value[1],value[0]);
  }
  function same(a,b) {
    return a?.state===b?.state && Object.is(unpack(a?.value),unpack(b?.value));
  }
  function cell(value) {
    return typeof value==='symbol'?UNINITIALIZED:{state:'value',value:valueOf(value)};
  }
  function validCell(value,type,states) {
    return states.includes(value?.state) && (value.state==='value'
      ? shape(value,['state','value']) && num(value.value,type)
      : shape(value,['state']));
  }
  function converted(source,destination) {
    const value=unpack(source[1]);
    if(destination==='int') return value===0?0:Math.trunc(value)||0;
    return destination==='float'?Math.fround(value):value;
  }
  function freeze(value) {
    if(value && typeof value==='object' && !Object.isFrozen(value)){
      for(const child of Object.values(value))freeze(child);
      Object.freeze(value);
    }
    return value;
  }
  function tree(value,depth=0,count={total:0}) {
    if(++count.total>TREE_NODES || depth>TREE_DEPTH) invalid('JSON tree limit');
    if(Array.isArray(value)){
      if(value.length>MAX_STEPS) invalid('JSON array limit');
      for(const child of value)tree(child,depth+1,count);
    }else if(object(value)){
      const keys=Object.keys(value);
      if(keys.length>32) invalid('JSON object limit');
      for(const key of keys){
        if(['__proto__','constructor','prototype'].includes(key) || key.length>48) invalid('reserved JSON key');
        tree(value[key],depth+1,count);
      }
    }else if(typeof value==='number' && (!Number.isFinite(value) || Object.is(value,-0))) invalid('untagged number');
    else if(typeof value==='string' && value.length>MAX_OUTPUT) invalid('JSON string limit');
    else if(value!==null && !['number','string','boolean'].includes(typeof value)) invalid('JSON type');
    return count.total;
  }
  function checkedLimits(limits) {
    if(!shape(limits,Object.keys(LIMITS)) || !Object.keys(LIMITS).every(key=>int(limits[key],0,LIMITS[key]))) invalid('limits');
  }
  function requestMatches(request,line,ordinal) {
    return shape(request,['kind','lineNo','specifier','target','expectedType','ordinal']) && request.kind==='scanf' &&
      request.lineNo===line && TYPES.includes(request.expectedType) && request.specifier===INPUT[request.expectedType] &&
      name(request.target) && request.ordinal===ordinal;
  }
  function matchesVariable(frame,id,source) {
    const stored=frame.get(id);
    return stored?.type===source[0] && same(stored.cell,{state:'value',value:source[1]});
  }

  function validVisit(loop, owner, callId){
    const modern=Object.hasOwn(loop||{},'kind');
    const prefix=owner+':'+loop?.sourceId;
    return shape(loop,['sourceId','visitId','callId','control','iteration',...(modern?['kind','parent']:[])]) &&
      int(loop.sourceId,0,MAX_SOURCE-1) && (modern?
        typeof loop.visitId==='string' && loop.visitId.startsWith(prefix+':') && /^[1-9]\d*$/.test(loop.visitId.slice(prefix.length+1)) &&
        ['for','while','do-while'].includes(loop.kind) && (loop.parent===null || text(loop.parent,MAX_SOURCE))
        : loop.visitId===prefix) && loop.callId===callId &&
      (loop.kind==='do-while'?loop.control==='do-while':name(loop.control)) && int(loop.iteration,0,MAX_LOOP_ITERATIONS+1);
  }
  function validPosition(position){
    return shape(position,['offset','line','column']) && int(position.offset,0,MAX_SOURCE) &&
      int(position.line,1,MAX_SOURCE+1) && int(position.column,1,MAX_SOURCE+1);
  }
  function validRange(range,line){
    return shape(range,['start','end']) && validPosition(range.start) && validPosition(range.end) &&
      range.start.line===line && range.end.line>=line && range.end.offset>range.start.offset &&
      (range.end.line!==line || range.end.column-range.start.column===range.end.offset-range.start.offset);
  }

  function inspect(doc) {
    if(!shape(doc,['schema','route',...IDENTITY,'events','execution','coverage','budget']) ||
      ![SCHEMA,LOOP_SCHEMA].includes(doc.schema) || doc.route!=='function' || !identityValid(doc) || !Array.isArray(doc.events)) invalid('envelope');
    const {events,execution,coverage,budget}=doc;
    if(!shape(coverage,['complete','afterSeq','reason']) || coverage.afterSeq!==events.length ||
      !(coverage.complete===true && coverage.reason===null || coverage.complete===false && CUTS.includes(coverage.reason))) invalid('coverage');
    if(!shape(budget,['limits','bytes','events','cells','scopes'])) invalid('budget');
    checkedLimits(budget.limits);
    if(budget.events!==events.length || !Object.keys(LIMITS).every(key=>int(budget[key],0,budget.limits[key]))) invalid('budget count');
    const main=new Map(),known=new Set(),lifetimes=new Map(),visits=new Set(),sources=new Map(),totals=new Map();
    const stack=[];
    let locals=null,active='main',call=null,nextCall=1,lastInput=-1,ordinal=0,waiting=null,ended=false;
    let previousOperand=null, pendingConsumer=null;
    let usedBytes=0,usedCells=0,entries=0,output=0;
    const comparison=(op,a,b)=>{
      switch(op){
        case '<':return a<b;
        case '<=':return a<=b;
        case '>':return a>b;
        case '>=':return a>=b;
        case '==':return a===b;
        case '!=':return a!==b;
        default:invalid('comparison operator');
      }
    };
    for(const [index,e] of events.entries()){
      if(!e || !Object.hasOwn(EXTRA,e.kind)) invalid('event kind');
      const hasWrite=EXTRA[e.kind].includes('writes');
      const expressionWrite=e.kind==='return-assign' && call?.expression!==undefined;
      const hasLoop=Object.hasOwn(e,'loop');
      if((hasLoop || LOOP_KINDS.has(e.kind)) && doc.schema!==LOOP_SCHEMA) invalid('loop schema');
      if(!shape(e,['seq','kind','line','scopeId',...EXTRA[e.kind],...(expressionWrite?['rhs']:[]),...(hasWrite?['delta']:[]),...(hasLoop?['loop','range']:[])]) ||
        e.seq!==index+1 || !int(e.line,1,MAX_SOURCE+1) || !scopeId(e.scopeId) || ended || waiting) invalid('event sequence');
      const flow=e.kind;
      const resume=call?.consumer || call?.operand && call.operand.index<call.operand.count;
      if(pendingConsumer && !call && flow!=='call'){
        const commit=pendingConsumer.consumer==='condition' ? 'branch-decision' : pendingConsumer.consumer;
        if(flow!==commit || e.line!==pendingConsumer.line) invalid('expression consumer');
        pendingConsumer=null;
      }
      if(previousOperand && flow!=='call' ||
         call?.phase==='planned' && flow!=='arguments' ||
         call?.phase==='returned' && flow!==(resume?'return-resume':'return-assign') ||
         call?.phase==='branch' && flow!=='return') invalid('call transition');
      if(flow==='arguments'){
        if(!call || call.phase!=='planned' || e.callId!==call.id || e.parent!=='main' || e.scopeId!==call.scopeId) invalid('callee entry');
        call.phase='body';
        locals=new Map();active=e.scopeId;
        lifetimes.set(active,{entry:e.seq,exit:Infinity});
        entries++;
      }else if(flow==='return-assign' || flow==='return-resume'){
        if(!call || call.phase!=='returned' || e.callId!==call.id || e.line!==call.line || e.scopeId!=='main') invalid('return to caller');
        if(expressionWrite && !typed(e.rhs,FUNCTION_TYPES)) invalid('assignment expression');
        lifetimes.get(active).exit=e.seq;
        active='main';locals=null;
      }else if(e.scopeId!==active) invalid('active scope');
      if(['call','program-end'].includes(flow) && active!=='main') invalid('main event');
      if(flow==='printf' && active!=='main' && (call?.phase!=='body' || call.consumer || stack.length)) invalid('callee stdout');
      const frame=active==='main'?main:locals;
      const visit=stack.at(-1);
      if(hasLoop || LOOP_KINDS.has(flow) || visit){
        const loop=e.loop, callId=call?.id ?? 0;
        if(call && call.phase!=='body' || !validVisit(loop,active,callId) || !validRange(e.range,e.line)) invalid('loop identity');
        if(flow==='loop-enter'){
          const kind=loop.kind ?? 'for';
          if((loop.parent ?? null)!==(visit?.visitId ?? null) || visits.has(loop.visitId) ||
            loop.iteration!==0 || e.range.start.offset!==loop.sourceId ||
            kind==='for' && frame.get(active+':'+loop.control)?.type!=='int' ||
            visit && (visit.phase!=='body' || e.range.start.offset<=visit.range.start.offset ||
              e.range.end.offset>visit.range.end.offset)) invalid('loop entry');
          const previous=sources.get(loop.sourceId);
          if(previous && (previous.control!==loop.control || previous.owner!==active.split('#')[0] ||
            previous.kind!==kind || previous.end!==e.range.end.offset)) invalid('loop source');
          sources.set(loop.sourceId,{control:loop.control,owner:active.split('#')[0],kind,end:e.range.end.offset});
          stack.push({...loop,phase:kind==='while'?'condition':'init',range:e.range});
          visits.add(loop.visitId);
        }else{
          const kind=visit?.kind ?? 'for',postTest=kind==='do-while';
          if(visit?.visitId!==loop.visitId || visit.control!==loop.control || visit.kind!==loop.kind || visit.parent!==loop.parent ||
            e.range.start.offset<visit.range.start.offset || e.range.end.offset>visit.range.end.offset) invalid('loop owner');
          const expected=visit.iteration+((postTest ? flow==='body-enter' : flow==='loop-condition')?1:0);
          if(loop.iteration!==expected) invalid('loop iteration');
          if(flow==='for-init' && kind==='for' && visit.phase==='init'){
            if(e.writes?.[0]?.id!==active+':'+visit.control) invalid('loop control write');
            visit.phase='condition';
          }else if(flow==='body-enter' && (postTest && ['init','next'].includes(visit.phase) || kind==='while' && visit.phase==='before-body')){
            if(postTest){
              if((totals.get(loop.sourceId)||0)>=MAX_LOOP_ITERATIONS) invalid('loop entry count');
              totals.set(loop.sourceId,(totals.get(loop.sourceId)||0)+1);
            }
            visit.iteration=expected;
            visit.phase='body';
          }else if(flow==='body-end' && kind!=='for' && visit.phase==='body'){
            visit.phase='condition';
          }else if(flow==='loop-condition' && visit.phase==='condition'){
            const d=e.decision, total=totals.get(loop.sourceId)||0;
            if(!shape(d,['expression','evaluated','result','next','comparison']) || !text(d.expression,2048) || !d.expression ||
              !typed(d.evaluated) || d.result!==(unpack(d.evaluated[1])!==0) ||
              d.next!==(d.result?(total>=MAX_LOOP_ITERATIONS?'limit':'body'):'exit')) invalid('loop decision');
            if(d.comparison!==null){
              const c=d.comparison;
              if(!shape(c,['operator','left','right','leftSource','rightSource']) ||
                !num(c.left,'double') || !num(c.right,'double') || !text(c.leftSource,2048) || !text(c.rightSource,2048) ||
                comparison(c.operator,unpack(c.left),unpack(c.right))!==d.result) invalid('loop comparison');
            }
            visit.iteration=expected;
            visit.phase=d.next==='body'?(postTest?'next':kind==='while'?'before-body':'body'):d.next;
            visit.conditionRange=e.range;
            if(!postTest && d.next==='body') totals.set(loop.sourceId,total+1);
          }else if(flow==='for-update' && kind==='for' && visit.phase==='body'){
            if(e.writes?.[0]?.type!=='int') invalid('loop header update type');
            visit.phase='condition';
          }else if(flow==='loop-exit'){
            if(e.reason==='condition-false'){
              if(visit.phase!=='exit' || e.range.start.offset!==visit.conditionRange.start.offset ||
                e.range.end.offset!==visit.conditionRange.end.offset) invalid('loop exit');
            }else if(!['break','return'].includes(e.reason) || visit.phase!=='body') invalid('loop exit');
            stack.pop();
          }else if(!(['assign','update','scanf','input-wait','branch-decision','printf'].includes(flow) && visit.phase==='body')) invalid('loop transition');
        }
      }
      if(flow==='call'){
        const c=e.call;
        const expression=object(c) && Object.hasOwn(c,'expression');
        const multiple=expression && Object.hasOwn(c,'operand');
        const consumer=expression && Object.hasOwn(c,'consumer');
        if(!shape(c,['id','callee','scopeId','target','returnType','bindings',
          ...(expression?['expression']:[]),...(multiple?['operand']:[]),...(consumer?['consumer']:[])]) ||
          expression && (!text(c.expression,2048) || !c.expression.trim()) || c.id!==nextCall++ || !int(c.id,1,100) ||
          !name(c.callee) || c.callee==='main' || c.scopeId!==c.callee+'#'+c.id ||
          !FUNCTION_TYPES.includes(c.returnType) ||
          (consumer ? multiple || c.target!==null || !['declare','printf','condition'].includes(c.consumer) :
            !name(c.target) || !FUNCTION_TYPES.includes(main.get('main:'+c.target)?.type)) ||
          !Array.isArray(c.bindings) || c.bindings.length>4) invalid('call identity');
        if(multiple){
          const part=c.operand;
          if(!shape(part,['index','count']) || !int(part.count,2,100) || !int(part.index,1,part.count) ||
            part.index!==(previousOperand?.operand.index ?? 0)+1) invalid('operand position');
        }
        if(previousOperand && (!multiple || c.expression!==previousOperand.expression ||
          c.operand.count!==previousOperand.operand.count || c.target!==previousOperand.target ||
          e.line!==previousOperand.line)) invalid('expression continuation');
        previousOperand=null;
        if(pendingConsumer && (c.consumer!==pendingConsumer.consumer || e.line!==pendingConsumer.line)) invalid('consumer continuation');
        const parameters=new Set();
        for(const b of c.bindings){
          if(!shape(b,['expression','source','parameter','bound']) || !text(b.expression,2048) || !b.expression ||
            !typed(b.source,FUNCTION_TYPES) || !typed(b.bound,FUNCTION_TYPES) || !name(b.parameter) || parameters.has(b.parameter) ||
            !Object.is(converted(b.source,b.bound[0]),unpack(b.bound[1]))) invalid('argument conversion');
          if(name(b.expression)){
            if(!matchesVariable(main,'main:'+b.expression,b.source)) invalid('argument source');
          }else if(!/\(\s*(?:int|float|double)\s*\)/.test(b.expression)){
            // 実引数に許可された10進リテラルだけを検査する。式は再評価しない。
            const literal=b.expression;
            if(!/^(?:[+-]\s*)?(?:\d+\.\d*|\.\d+|\d+)$/.test(literal))invalid('argument literal');
            const type=literal.includes('.')?'double':'int';
            const numeric=Number(literal.replace(/\s/g,''));
            if(type!==b.source[0] || !Object.is(type==='int'?numeric||0:numeric,unpack(b.source[1])))invalid('argument literal value');
          }
          parameters.add(b.parameter);
        }
        call={...c,line:e.line,phase:'planned'};
      }
      if(hasWrite){
        const binding=flow==='arguments';
        const declaration=flow==='declare' || binding;
        if(!Array.isArray(e.writes) || e.writes.length!==(binding?call.bindings.length:1) ||
          !Array.isArray(e.delta) || e.delta.length>e.writes.length) invalid('write count');
        let changed=0;
        for(const [i,w] of e.writes.entries()){
          if(!shape(w,['id','type','before','after']) || typeof w.id!=='string' || !w.id.startsWith(active+':') ||
            !name(w.id.slice(active.length+1)) || !(active==='main'?TYPES:FUNCTION_TYPES).includes(w.type) ||
            !validCell(w.before,w.type,['absent','uninitialized','value']) ||
            !validCell(w.after,w.type,flow==='declare'?['uninitialized','value']:['value'])) invalid('typed write');
          const old=frame.get(w.id);
          if(declaration===Boolean(old) || old && old.type!==w.type || !same(w.before,old?.cell||ABSENT)) invalid('write before');
          if(binding){
            const b=call.bindings[i];
            if(w.id!==active+':'+b.parameter || w.type!==b.bound[0] ||
              !Object.is(unpack(w.after.value),unpack(b.bound[1]))) invalid('parameter write');
          }
          if(flow==='return-assign' && (w.id!=='main:'+call.target || !FUNCTION_TYPES.includes(w.type) ||
            !Object.is(unpack(w.after.value),converted(expressionWrite?e.rhs:call.returned,w.type)))) invalid('caller conversion');
          if(!same(w.before,w.after)){
            const d=e.delta[changed++];
            if(!shape(d,['id','cell']) || d.id!==w.id || !validCell(d.cell,w.type,['uninitialized','value']) ||
              !same(d.cell,w.after)) invalid('delta');
          }
          frame.set(w.id,{type:w.type,cell:w.after});known.add(w.id);
        }
        if(changed!==e.delta.length || frame.size>FRAME_CELLS) invalid('delta or frame size');
        usedCells+=e.writes.length;
      }
      if(flow==='return-resume'){
        if(call.consumer) pendingConsumer=call;
        else previousOperand=call;
      }
      if(flow==='return-assign' || flow==='return-resume')call=null;
      if(flow==='branch-decision'){
        const d=e.decision;
        const block=d.block===true;
        if(!block && (!call || call.phase!=='body') || !shape(d,['expression','evaluated','result','branch','comparison',...(block?['block']:[])]) ||
          !text(d.expression,2048) || !typed(d.evaluated) || d.result!==(unpack(d.evaluated[1])!==0) ||
          d.branch!==(d.result?'if':'else')) invalid('branch decision');
        if(d.comparison!==null){
          const c=d.comparison;
          if(!shape(c,['operator','left','right','leftSource','rightSource']) ||
            !num(c.left,'double') || !num(c.right,'double') || !text(c.leftSource,2048) || !text(c.rightSource,2048) ||
            comparison(c.operator,unpack(c.left),unpack(c.right))!==d.result) invalid('comparison');
        }
        if(!block) call.phase='branch';
      }
      if(flow==='return'){
        const r=e.returning;
        if(!call || active==='main' || !shape(r,['expression','source','converted']) || !text(r.expression,2048) ||
          !typed(r.source) || !typed(r.converted,FUNCTION_TYPES) || r.converted[0]!==call.returnType ||
          !Object.is(converted(r.source,r.converted[0]),unpack(r.converted[1]))) invalid('callee return');
        if(name(r.expression) && !matchesVariable(frame,active+':'+r.expression,r.source))invalid('return source');
        call.phase='returned';call.returned=r.converted;
      }
      if(flow==='scanf'){
        const i=e.input,w=e.writes[0];
        if(!shape(i,['raw','lineIndex','ordinal','specifier','target']) || i.specifier!==INPUT[w.type] ||
          !name(i.target) || active+':'+i.target!==w.id || !text(i.raw,MAX_SOURCE) ||
          !matchesInput(i.raw,w.type,w.after) || !int(i.lineIndex,lastInput+1,MAX_SOURCE) || i.ordinal!==++ordinal) invalid('scanf input');
        lastInput=i.lineIndex;
      }
      if(flow==='input-wait'){
        if(!requestMatches(e.request,e.line,ordinal+1) || frame.get(active+':'+e.request.target)?.type!==e.request.expectedType) invalid('input request');
        waiting=e.request;
      }
      if(flow==='printf' && (!text(e.stdout,MAX_OUTPUT) || (output+=e.stdout.length)>MAX_OUTPUT)) invalid('stdout');
      if(flow==='program-end')ended=true;
      const charge=bytes(JSON.stringify(e));
      if(charge>EVENT_BYTES) invalid('event size');
      usedBytes+=charge;
    }
    if((previousOperand || pendingConsumer) && coverage.complete && !['error','safety-stop'].includes(execution.status)) invalid('unfinished expression');
    checkExecution(execution,coverage,events,active,call,nextCall-1,waiting,ended,ordinal);
    if(coverage.complete && stack.length && execution.status==='completed') invalid('unterminated loop');
    if(coverage.complete && stack.at(-1)?.phase==='limit' &&
      (execution.status!=='safety-stop' || execution.diagnostic.code!=='FOR_ITERATION_LIMIT')) invalid('loop safety stop');
    if(usedCells!==budget.cells || usedBytes!==budget.bytes || entries!==budget.scopes ||
      coverage.reason==='event-cap' && budget.events!==budget.limits.events ||
      coverage.reason==='scope-cap' && budget.scopes!==budget.limits.scopes ||
      coverage.reason==='cell-cap' && budget.limits.cells-budget.cells>=4 ||
      coverage.reason==='byte-cap' && budget.limits.bytes-budget.bytes>=EVENT_BYTES) invalid('actual budget');
    return {known,lifetimes};
  }

  function checkExecution(x,coverage,events,active,call,calls,waiting,ended,ordinal){
    if(!shape(x,['status','activeScopeId','attemptedCalls','terminalStep','diagnostic','request']) ||
      !['completed','waiting-input','error','safety-stop'].includes(x.status) || !scopeId(x.activeScopeId) ||
      !int(x.attemptedCalls,calls,100) || coverage.complete &&
      (x.activeScopeId!==active || x.attemptedCalls>calls+1)) invalid('execution state');
    const stopped=x.status==='error' || x.status==='safety-stop';
    if(stopped){
      const d=x.diagnostic;
      if(ended || waiting || !int(x.terminalStep,events.length+1,MAX_STEPS) ||
        coverage.complete && x.terminalStep!==events.length+1 ||
        !shape(d,['code','phase','line','callLine','functionName']) || !text(d.code,100) || !d.code ||
        !['preflight','validation','runtime'].includes(d.phase) || d.phase==='preflight' && events.length ||
        coverage.complete && active!=='main' && d.callLine!==call?.line || !int(d.line,1,MAX_SOURCE+1) ||
        !(d.callLine===null || int(d.callLine,1,MAX_SOURCE+1)) || !text(d.functionName,MAX_SOURCE) || !/^[A-Za-z_]\w*$/.test(d.functionName)) invalid('terminal diagnostic');
    }else if(x.terminalStep!==null || x.diagnostic!==null || coverage.complete &&
      (x.status==='completed' && call!==null || x.attemptedCalls!==calls)) invalid('execution terminal');
    if(x.status==='waiting-input'){
      if(!int(x.request?.lineNo,1,MAX_SOURCE+1) || !requestMatches(x.request,x.request.lineNo,x.request.ordinal) ||
        !int(x.request.ordinal,ordinal+1,MAX_STEPS) ||
        coverage.complete && !waiting || waiting && Object.keys(waiting).some(k=>waiting[k]!==x.request[k])) invalid('waiting end');
    }else if(x.request!==null || waiting || x.status==='completed' && x.activeScopeId!=='main') invalid('unexpected input state');
  }

  function finishRecord(record) {
    tree(record);
    const data=inspect(record);
    RECORDS.set(freeze(record),data);
    return record;
  }
  function parse(textValue) {
    if(!text(textValue,DOCUMENT_BYTES) || bytes(textValue)>DOCUMENT_BYTES) invalid('UTF-8 document limit');
    return finishRecord(JSON.parse(textValue));
  }
  const isRecord=record=>object(record)&&RECORDS.has(record);

  function capture(step,details,state){
    const kind=step.functionEvent, active=step.activeScopeId;
    const event={seq:step.step,kind,line:step.lineNo,scopeId:active};
    const write=(id,type,value)=>({id,type,before:state.get(id)||ABSENT,after:cell(value)});
    if(step.loop){
      event.loop={...step.loop};
      event.range={start:{...step.range.start},end:{...step.range.end}};
    }
    if(kind==='loop-condition'){
      const d=step.loopDecision,c=d.comparison;
      event.decision={expression:d.expression,result:d.result,next:d.next,
        evaluated:[d.evaluated.type,valueOf(d.evaluated.value)],comparison:c?{
        operator:c.operator,left:valueOf(c.leftValue),right:valueOf(c.rightValue),
        leftSource:c.leftSource,rightSource:c.rightSource
      }:null};
    }
    if(kind==='loop-exit') event.reason=step.loopReason;
    if(kind==='call'){
      event.call={id:step.callId,callee:step.calleeName,scopeId:step.calleeName+'#'+step.callId,
        ...(details.expression ? {expression:details.expression} : {}),
        ...(step.operand ? {operand:{...step.operand}} : {}),
        ...(details.consumer ? {consumer:details.consumer} : {}),
        target:details.consumer ? null : details.target,returnType:details.returnType,bindings:step.argumentBindings.map(b=>({
          expression:b.expression,source:[b.sourceType,valueOf(b.sourceValue)],parameter:b.parameterName,bound:[b.parameterType,valueOf(b.value)]
        }))};
    }else if(kind==='arguments'){
      event.callId=step.callId;event.parent='main';
      event.writes=step.argumentBindings.map(b=>write(active+':'+b.parameterName,b.parameterType,b.value));
    }else if(details.write){
      const w=details.write;
      event.writes=[write(active+':'+w.name,w.type,w.value)];
    }
    if(kind==='return-assign' || kind==='return-resume'){
      event.callId=step.callId;
      if(step.rhs)event.rhs=[step.rhs.type,valueOf(step.rhs.value)];
    }
    if(kind==='scanf')event.input={raw:step.scanfInput.rawInput,lineIndex:details.lineIndex,ordinal:details.inputOrdinal,
      specifier:step.scanfInput.specifier,target:step.target};
    if(kind==='input-wait')event.request={...step.inputRequest};
    if(kind==='printf')event.stdout=step.printfOutput.text;
    if(kind==='return'){
      const r=step.returnExpression;
      event.returning={expression:r.expression,source:[r.type,valueOf(r.value)],converted:[step.returnType,valueOf(step.returnValue)]};
    }
    if(kind==='branch-decision'){
      const d=step.branchDecision,c=d.comparison;
      event.decision={expression:d.condition,evaluated:[details.conditionType,valueOf(details.conditionValue)],
        result:d.conditionMet,branch:d.selectedBranch,...(d.block?{block:true}:{}),comparison:c?{operator:c.operator,
          left:valueOf(c.leftValue),right:valueOf(c.rightValue),leftSource:c.leftSource,rightSource:c.rightSource}:null};
    }
    if(event.writes)event.delta=event.writes.filter(w=>!same(w.before,w.after)).map(w=>({id:w.id,cell:w.after}));
    return event;
  }

  // 公開の製品オブジェクトは観測側のコールバックへ渡さない。
  function create(identity,options={},factory){
    try{
      if(!shape(identity,IDENTITY) || !identityValid(identity) || !object(options) ||
        !Object.keys(options).every(key=>Object.hasOwn(LIMITS,key))) invalid('recorder identity or limits');
      const limits={...LIMITS,...options};
      checkedLimits(limits);
      const handle=Object.freeze({});
      OBSERVERS.set(handle,{identity:{...identity},limits,hooks:factory?.(),state:new Map(),events:[],
        bytes:0,cells:0,scopes:0,nodes:ENVELOPE_NODES,local:null,cut:null});
      return handle;
    }catch(_error){return null;}
  }
  function observe(handle,step,details){
    const trace=OBSERVERS.get(handle);
    if(!trace || trace.cut)return false;
    function cut(reason){
      trace.cut=reason;
      trace.state.clear();
      return false;
    }
    try{
      if(trace.events.length>=trace.limits.events)return cut('event-cap');
      const enter=step.functionEvent==='arguments';
      if(enter && trace.scopes>=trace.limits.scopes)return cut('scope-cap');
      const event=capture(step,details,trace.state);
      const cells=event.writes?.length||0;
      if(trace.cells+cells>trace.limits.cells)return cut('cell-cap');
      const charge=bytes(JSON.stringify(event));
      if(charge>EVENT_BYTES)return cut('event-size');
      if(trace.bytes+charge>trace.limits.bytes)return cut('byte-cap');
      const nodes=tree(event,2);
      if(trace.nodes+nodes>TREE_NODES)return cut('node-cap');
      trace.hooks?.event?.(freeze(event));
      trace.events.push(event);
      trace.bytes+=charge;trace.cells+=cells;trace.nodes+=nodes;
      if(enter){trace.scopes++;trace.local=event.scopeId;}
      for(const w of event.writes||[])trace.state.set(w.id,w.after);
      if(event.kind==='return-assign' || event.kind==='return-resume'){
        const local=trace.local+':';
        for(const key of trace.state.keys())if(key.startsWith(local))trace.state.delete(key);
        trace.local=null;
      }
      return true;
    }catch(_error){
      OBSERVERS.delete(handle);
      return false;
    }
  }

  function finish(handle,product){
    const trace=OBSERVERS.get(handle);
    if(!trace)return null;
    OBSERVERS.delete(handle);
    trace.state.clear();
    try{
      const terminal=product.steps.at(-1),d=product.diagnostics[0];
      const execution={status:product.status,activeScopeId:terminal?.activeScopeId||'main',attemptedCalls:product.metrics.calls,
        terminalStep:d?terminal.step:null,diagnostic:d?{code:d.code,phase:d.phase,line:d.lineNo,
          callLine:d.callLineNo,functionName:d.functionName}:null,request:product.inputRequest?{...product.inputRequest}:null};
      trace.hooks?.finish?.(freeze(execution));
      const schema=trace.events.some(event=>event.loop) ? LOOP_SCHEMA : SCHEMA;
      return finishRecord({schema,route:'function',...trace.identity,events:trace.events,execution,
        coverage:{complete:trace.cut===null,afterSeq:trace.events.length,reason:trace.cut},
        budget:{limits:trace.limits,events:trace.events.length,bytes:trace.bytes,cells:trace.cells,scopes:trace.scopes}});
    }catch(_error){return null;}
  }

  function createSession({limits,factory,publish:publishHook}={}){
    let generation=0, previous=null, current=null;
    return Object.freeze({
      clear(keepRun=false){generation++;current=null;if(!keepRun)previous=null;},
      begin(action,attempt,operation){
        const token=++generation;
        current=null;
        const {runId,editGeneration:codeGeneration,inputGeneration}=attempt;
        const revision=action==='input' && previous?.runId===runId && previous.codeGeneration===codeGeneration
          ? previous.revision+1:0;
        const identity={runId,revision,codeGeneration,inputGeneration};
        previous=identity;
        return {
          observer:create(identity,limits,factory),
          publish(log){
            if(token!==generation || !isRecord(log) || attempt.cancelled || attempt.operationToken!==operation ||
              attempt.inputGeneration!==inputGeneration || attempt.editGeneration!==codeGeneration ||
              IDENTITY.some(key=>log[key]!==identity[key])) return;
            try{publishHook?.(log);}
            catch(_error){return;}
            if(token===generation && !attempt.cancelled && attempt.operationToken===operation &&
              attempt.inputGeneration===inputGeneration && attempt.editGeneration===codeGeneration){
              current={attempt,operation,log};
            }
          }
        };
      },
      read(attempt){
        return current && current.attempt===attempt && current.operation===attempt.operationToken &&
          current.log.inputGeneration===attempt.inputGeneration && current.log.codeGeneration===attempt.editGeneration
          ? current.log:null;
      }
    });
  }

  // A row begins at a recorded decision and closes only at an observed update boundary.
  function isLoopRow(event){
    return event.kind==='loop-condition' || event.kind==='loop-exit' && event.loop.kind==='do-while' && event.reason==='break';
  }

  function projectLoopRows(doc, fromSeq, toSeq, size, selected, pick){
    const rows=[], current=new Map(), body=new Map();
    const complete=doc.coverage.complete;
    for(const event of doc.events){
      const {loop}=event,id=loop?.visitId,kind=loop?.kind ?? 'for',postTest=kind==='do-while';
      const included=event.seq>=fromSeq && event.seq<=toSeq && rows.length<size;
      if(event.kind==='body-enter') body.set(id,{bodyBefore:pick(event.scopeId)});
      if(event.kind==='body-end') Object.assign(body.get(id),{bodyAfter:pick(event.scopeId),bodyEndSeq:event.seq});
      if(isLoopRow(event)){
        current.delete(id);
        if(included){
          const next=event.decision?.next, breakExit=event.kind==='loop-exit';
          const absence=next==='body' && !complete?UNRECORDED:NOT_EVALUATED;
          const row={seq:event.seq,visit:id,candidate:loop.iteration,
            iteration:next==='body'||postTest?loop.iteration:null,condition:event.decision?.result ?? null,
            source:{kind,header:loop.sourceId,parent:loop.parent ?? null},bodyEndSeq:null,updateSeq:null,
            conditionAt:breakExit?NOT_EVALUATED:pick(event.scopeId),bodyAfter:breakExit?pick(event.scopeId):absence,updateAfter:absence,
            ...(postTest?body.get(id):{}),
            end:breakExit?'break':next==='limit'?'safety-limit':postTest?(next==='exit'?'condition-false':'body-end'):
              next==='exit'?'incomplete':complete?'aborted':'incomplete',
            flow:doc.execution.status==='completed'?{state:'visible',step:event.seq}:{state:'no-flow-step'}};
          rows.push(row);
          if(!postTest && next!=='limit') current.set(id,row);
        }
      }
      const row=current.get(id);
      if(row && event.kind==='body-enter') row.bodyBefore=pick(event.scopeId);
      if(row && event.kind==='body-end'){
        Object.assign(row,body.get(id),{end:'body-end'});
      }
      if(row && event.kind==='for-update'){
        row.bodyAfter=pick(event.scopeId);
        row.bodyEndSeq=event.seq-1;
      }
      for(const write of event.writes||[])if(selected.has(write.id)){
        selected.set(write.id,{type:write.type,...write.after});
      }
      if(row && event.kind==='for-update'){
        row.updateAfter=pick(event.scopeId);
        row.updateSeq=event.seq;
        row.end='update';
        current.delete(id);
      }else if(row && event.kind==='loop-exit'){
        row.end=event.reason;
        if(event.reason==='break' || (kind==='while' && event.reason==='return')) row.bodyAfter=pick(event.scopeId);
      }else if(row && event.kind==='input-wait') row.end='waiting-input';
      if(event.kind==='loop-exit'){
        current.delete(id);
        body.delete(id);
      }
    }
    return rows;
  }

  function project(doc,{table='statements',columns=[],fromSeq=1,toSeq=LIMITS.events+1,limit=LIMITS.events}={}){
    if(!isRecord(doc)) invalid('use parse for external data');
    if(!(['statements','calls'].includes(table) || table==='loops' && doc.schema===LOOP_SCHEMA) || !Array.isArray(columns) || columns.length>64 ||
      new Set(columns).size!==columns.length || !columns.every(id=>typeof id==='string' && id.length<=261 &&
        id.split(':').length===2 && scopeId(id.split(':')[0]) && name(id.split(':')[1])) ||
      !int(fromSeq,1,LIMITS.events+1) || !int(toSeq,fromSeq,LIMITS.events+1) || !int(limit,0,LIMITS.events)){
      invalid('projection options');
    }
    const eligible=doc.events.filter(e=>e.seq>=fromSeq && e.seq<=toSeq &&
      (table==='statements' || (table==='loops'?isLoopRow(e):e.kind==='call'))).length;
    const size=Math.min(limit,eligible);
    if(size*columns.length*(table==='loops'?3:2)>TABLE_CELLS)invalid('projection cells');
    const {known,lifetimes}=RECORDS.get(doc);
    const selected=new Set(columns),state=new Map(),rows=[];
    const pick=(seq,onlyScope)=>Object.fromEntries(columns.filter(id=>!onlyScope || id.startsWith(onlyScope+':')).map(id=>{
      const scope=id.slice(0,id.indexOf(':'));
      if(lifetimes.get(scope)?.exit<=seq)return [id,ENDED];
      return [id,state.get(id)||(known.has(id)?UNDECLARED:doc.coverage.complete?MISSING:UNRECORDED)];
    }));
    if(table==='loops'){
      const cells=new Map(columns.map(id=>[id,undefined]));
      const pickLoop=scope=>Object.fromEntries(columns.filter(id=>id.startsWith(scope+':')).map(id=>
        [id,cells.get(id)||(known.has(id)?UNDECLARED:doc.coverage.complete?MISSING:UNRECORDED)]));
      return freeze({schema:'lite-trace-table/2',route:'function',table,runId:doc.runId,revision:doc.revision,columns:[...columns],
        execution:doc.execution,coverage:doc.coverage,range:{fromSeq,toSeq,limit,truncated:size<eligible},
        rows:projectLoopRows(doc,fromSeq,toSeq,size,cells,pickLoop)});
    }
    let current=null;
    for(const e of doc.events){
      if(!current && (rows.length>=size || e.seq>toSeq))break;
      const include=e.seq>=fromSeq && e.seq<=toSeq && rows.length<size;
      const before=include && table==='statements'?pick(e.seq-1):null;
      for(const w of e.writes||[])if(selected.has(w.id))state.set(w.id,{type:w.type,...w.after});
      if(table==='statements' && include){
        rows.push({...e,before,after:pick(e.seq),flow:doc.execution.status==='completed'
          ? {state:'visible',step:e.seq}:{state:'no-flow-step'}});
      }else if(table==='calls'){
        if(e.kind==='call' && include){
          current={seq:e.seq,...e.call,callLine:e.line,entry:null,returning:null,restore:null,initial:null,final:null,
            status:doc.coverage.complete?'stopped':'not-recorded'};
          rows.push(current);
        }
        if(!current)continue;
        if(e.kind==='arguments'){
          current.entry={seq:e.seq,line:e.line,parent:e.parent};
          current.initial=pick(e.seq,e.scopeId);
        }
        if(e.kind==='return')current.returning={seq:e.seq,line:e.line,...e.returning};
        if(e.scopeId===current.scopeId)current.final=pick(e.seq,e.scopeId);
        if(e.kind==='return-assign' || e.kind==='return-resume'){
          current.restore={seq:e.seq,line:e.line,write:e.writes?.[0] ?? null,...(e.rhs?{rhs:e.rhs}:{})};
          current.status='resumed';
          current=null;
        }
      }
    }
    if(table==='calls')for(const row of rows){
      const missing=row.status==='not-recorded'?UNRECORDED:NOT_EVALUATED;
      for(const key of ['entry','returning','restore','initial','final'])if(row[key]===null)row[key]=missing;
    }
    return freeze({schema:'lite-trace-table/2',route:'function',table,runId:doc.runId,revision:doc.revision,columns:[...columns],
      execution:doc.execution,coverage:doc.coverage,range:{fromSeq,toSeq,limit,truncated:size<eligible},rows});
  }
  return Object.freeze({SCHEMA,LOOP_SCHEMA,LIMITS,parse,project,isRecord,create,observe,finish,createSession});
})();
if(typeof module==='object' && module.exports)module.exports=LiteFunctionTrace;
