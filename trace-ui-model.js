/* L-TRACE-UI0: frozen observations → classroom table. */
const TraceNotebook = (() => {
  'use strict';

  const api = typeof module === 'object' && module.exports
    ? require('./trace-projection.js') : typeof LiteTraceProjection === 'undefined' ? null : LiteTraceProjection;
  const PAGE = 18;
  const SUMMARY_HEAD = 5;
  const SUMMARY_TAIL = 3;

  function summarize(visit, project){
    if(visit.conditions.length<=PAGE) return {rows:project(visit,visit.conditions),beforeGap:0,omitted:0};
    const first = project(visit, visit.conditions.slice(0,SUMMARY_HEAD));
    const last = project(visit, visit.conditions.slice(-SUMMARY_TAIL));
    return {rows:[...first,...last], beforeGap:first.length, omitted:visit.conditions.length-first.length-last.length};
  }
  const defaultTokenizer = typeof tokenizeExpression === 'function' ? tokenizeExpression : null;
  const scalarTypes = new Set(['int','float','double','char']);
  const stopLabels = Object.freeze({
    'recording-budget':'実行予算の上限', 'runtime-error':'実行時エラー', 'array-error':'配列のエラー',
    'safety-limit':'安全上限', aborted:'実行の中断'
  });
  const MAX_SCALARS = 6;
  const MAX_ARRAYS = 2;
  const KEYS = ['schema','route','runId','revision','codeGeneration','inputGeneration'];
  const scalar = write => !Object.hasOwn(write, 'index');
  const same = (a, b) => a?.state === b?.state &&
    (Object.is(a?.value, b?.value) || a?.value?.$traceNumber === '-0' && b?.value?.$traceNumber === '-0');
  const unique = items => [...new Set(items)];
  const label = id => id.slice(id.indexOf(':')+1);
  const absents = {
    uninitialized:'未初期化', 'not-yet-declared':'宣言前', missing:'記録に列なし',
    'out-of-range':'範囲外', 'not-recorded':'未収録', 'not-evaluated':'未実行',
    'ended-scope':'スコープ終了'
  };

  function text(cell){
    if(cell?.state !== 'value') return absents[cell?.state] || '未収録';
    return cell.value?.$traceNumber === '-0' ? '−0' : String(cell.value);
  }

  function sameCapture(capture, current){
    return !!capture && !!current && capture.record === current.record &&
      KEYS.every(k => capture.identity[k] === current.identity[k]);
  }

  function conditionText(decision){
    const c = decision.comparison;
    const complete = c && ['<','<=','>','>=','==','!='].includes(c.operator) &&
      typeof c.left?.display === 'string' && typeof c.right?.display === 'string';
    return complete ? [c.left.display, c.operator, c.right.display].join(' ') : decision.expression;
  }

  function isVisibleVisit(visit, hasCondition){
    return visit.kind === 'for' || visit.kind === 'do-while' || visit.kind === 'while' && hasCondition;
  }

  function canShow(record){
    if(!api?.describeTrace(record).tables.includes('loops')) return false;
    if(record.route==='function') return record.events.some(event=>event.kind==='loop-enter');
    const waiting = new Map();
    for(const event of record.events){
      if(event.kind === 'loop-enter'){
        if(isVisibleVisit(event.loop,false) && event.loop.parent === null) return true;
        waiting.set(event.loop.id,event.loop);
      }
      if(event.kind === 'loop-condition'){
        const visit=waiting.get(event.path.at(-1).id);
        if(visit && isVisibleVisit(visit,true)) return true;
      }
    }
    return false;
  }

  function findWhileReferences(visit, declarations, tokenize){
    const expressions = new Map();
    for(const {event} of visit.conditions){
      if(!event.decision) continue;
      const {expression,comparison}=event.decision;
      const operands = typeof comparison?.left?.source === 'string' && typeof comparison?.right?.source === 'string'
        ? [comparison.left.source,comparison.right.source] : [expression];
      for(const operand of operands){
        if(!expressions.has(operand)) expressions.set(operand,event.seq);
      }
    }
    const references = new Set();
    for(const [expression,seq] of expressions){
      const parsed = tokenize?.(expression, true);
      if(!parsed?.ok) return null;
      const {tokens}=parsed;
      for(const [index,token] of tokens.entries()){
        if(!/^[A-Za-z_]\w*$/.test(token) || tokens[index+1]==='(') continue;
        if(scalarTypes.has(token) && tokens[index-1]==='(' && tokens[index+1]===')') continue;
        const id='main:'+token;
        const column=declarations.get(id);
        if(!column || column.declarationSeq>=seq || !scalar(column)) return null;
        references.add(id);
      }
    }
    return references;
  }

  function accessKey(event, access){
    return event.accessOrder === 'evaluation' && typeof access.expression === 'string' && access.expression.trim()
      ? access.name+'['+access.expression.trim()+']' : access.name+'['+access.index+']';
  }

  function rowGroup(visit, iteration){
    if(!visit.groups.has(iteration)) visit.groups.set(iteration, {writes:new Set(), accesses:new Map(), children:[]});
    return visit.groups.get(iteration);
  }

  function addAccesses(visit, group, event){
    for(const access of event.accesses || []){
      const key = accessKey(event, access);
      visit.arrays.add(key);
      if(!group.accesses.has(key)) group.accesses.set(key, []);
      group.accesses.get(key).push({
        id:access.name+'['+access.index+']', mode:access.mode, value:access.value,
        order:event.accessOrder, seq:event.seq, phase:event.kind === 'loop-condition' ? '条件'
          : visit.kind === 'while' && event.kind === 'branch-condition' ? '本体内の条件' : '本体'
      });
    }
  }

  function findControl(visit){
    const header = unique([...visit.init, ...visit.update]);
    if(header.length < 2) return header[0] || null;
    const referenced = new Set();
    for(const {event} of visit.conditions){
      const comparison = event.decision.comparison;
      for(const operand of [comparison?.left, comparison?.right]){
        if(typeof operand?.source === 'string') referenced.add('main:'+operand.source.trim());
      }
    }
    const confirmed = header.filter(id => referenced.has(id));
    return confirmed.length === 1 ? confirmed[0] : null;
  }

  function functionVisits(record, info, declarations, source){
    const visits=new Map(),calls=new Map();
    const lines=source.split(/\r?\n/);
    let ordinal=0;
    const format=value=>text({state:'value',value});
    for(const event of record.events){
      if(event.kind==='call') calls.set(event.call.scopeId,{...event.call,line:event.line});
      else if(event.kind==='return') calls.get(event.scopeId).returning=event.returning;
      else if(event.kind==='return-assign') calls.get(record.events[event.seq-2].scopeId).restore=event.writes[0];
      if(!event.loop) continue;
      const {visitId,control}=event.loop;
      if(event.kind==='loop-enter'){
        const kind=event.loop.kind ?? 'for';
        visits.set(visitId,{id:visitId,kind,number:visits.size+1,header:event.line,
          parent:event.loop.parent ?? null, parentIteration:visits.get(event.loop.parent)?.activeIteration ?? null,
          scopeId:event.scopeId,call:calls.get(event.scopeId),control:kind==='for'?event.scopeId+':'+control:null,
          code:lines[event.line-1]?.trim() || '',
          conditions:[], iterations:0, writes:new Set(),bodyWrites:new Map(),arrayColumns:[]});
        continue;
      }
      const visit=visits.get(visitId);
      const breakRow=event.kind==='loop-exit' && visit.kind==='do-while' && event.reason==='break';
      if(event.kind==='loop-condition' || breakRow){
        visit.conditions.push({event,ordinal:++ordinal});
        if(event.decision?.next==='body' && visit.kind!=='do-while'){
          visit.iterations++;
          visit.activeIteration=event.loop.iteration;
        }
      }
      if(event.kind==='body-enter' && visit.kind==='do-while'){
        visit.iterations++;
        visit.activeIteration=event.loop.iteration;
      }
      if(event.kind==='input-wait') visit.exit='waiting-input';
      if(event.kind==='for-init') visit.initial=event;
      if(event.kind==='loop-exit') visit.exit=event.reason;
      if(['assign','update','scanf'].includes(event.kind)){
        const id=event.writes[0].id;
        visit.writes.add(id);
        const iteration=event.loop.iteration;
        if(!visit.bodyWrites.has(iteration)) visit.bodyWrites.set(iteration,new Set());
        visit.bodyWrites.get(iteration).add(id);
      }
    }
    const roots=[...visits.values()];
    for(const visit of roots){
      const candidates=unique([...visit.writes,...[...declarations.values()]
        .filter(column=>column.scope===visit.scopeId).map(column=>column.id)])
        .filter(id=>id!==visit.control && declarations.has(id));
      visit.scalars=candidates.slice(0,MAX_SCALARS-(visit.control?1:0));
      visit.columns=[...(visit.control?[visit.control]:[]),...visit.scalars];
      visit.omitted=candidates.length-visit.scalars.length;
      visit.callLabel=visit.call ? visit.call.callee+'('+visit.call.bindings.map(binding=>binding.expression).join(', ')+')' : 'main';
      visit.callReturn=visit.call?.returning ? format(visit.call.returning.converted[1]) : null;
      const expression=visit.call?.expression;
      visit.callRestore=visit.call?.restore ? visit.call.restore.id.slice('main:'.length)+' = '+
        (expression ? expression+' → ' : '')+text(visit.call.restore.after) : null;
    }
    function project(visit, selections){
      if(!selections.length) return [];
      const first=selections[0],last=selections.at(-1);
      const {data}=api.projectTrace(record,{table:'loops',columns:visit.columns,fromSeq:first.event.seq,
        toSeq:last.event.seq,limit:last.ordinal-first.ordinal+1});
      const scoped=data.rows.filter(row=>row.visit===visit.id);
      if(scoped.length!==selections.length) throw Error('Missing loop decision');
      return scoped.map((row,index)=>{
        const {event}=selections[index];
        if(row.seq!==event.seq) throw Error('Mismatched loop decision');
        const d=event.decision,c=d?.comparison;
        return {...row,next:d?.next,expression:c?format(c.left)+' '+c.operator+' '+format(c.right)
          :d?d.expression+' → '+format(d.evaluated[1]):'後判定は未実行',originalExpression:d?.expression ?? '後判定は未実行',
          children:[],writes:visit.bodyWrites.get(row.candidate)||new Set()};
      });
    }
    function page(visit,index=0){
      if(visits.get(visit.id)!==visit || !Number.isInteger(index) || index<0) throw TypeError('Invalid notebook page');
      const start=index*PAGE;
      return {start,total:visit.conditions.length,rows:project(visit,visit.conditions.slice(start,start+PAGE))};
    }
    function exit(visit){
      const row=project(visit,visit.conditions.slice(-1))[0];
      if(visit.exit==='condition-false') return {cells:row.conditionAt,caption:'条件が成立せず、ループを抜けます。'};
      if(visit.exit==='break') return {cells:row?.bodyAfter,caption:'breakでこのループを抜けます。'};
      if(visit.exit==='waiting-input' || info.execution.status==='waiting-input'){
        return {cells:null,caption:'入力待ちのため、現在の反復は完了していません。'};
      }
      if(visit.exit==='return') return {cells:null,caption:'returnで呼出元へ戻ります。'};
      if(row?.next==='limit') return {cells:row.conditionAt,checkpoint:true,caption:'条件は成立しています。反復回数の上限に達し、本体に入る前に停止しました。'};
      if(!info.coverage.complete) return {cells:null,caption:'記録打ち切りのため、ループの終了は未収録です。'};
      return {cells:null,caption:'処理が停止し、このループの正常終了は記録されていません。'};
    }
    function cell(row,id){
      if(row.source.kind==='do-while') return row.end==='break'
        ? {value:row.bodyAfter[id],point:'break時 '} : {value:row.conditionAt[id],point:'後判定時 '};
      if(row.source.kind==='while'){
        const before=row.conditionAt[id];
        if(row.next!=='body') return {value:before,point:'判定時 '};
        const after=row.bodyAfter[id];
        if(!after) return {value:before,point:'判定時 ',note:row.end==='incomplete'?'本体終了は未収録':'本体後の値は未確定'};
        const label=row.end==='return'?'return時':row.end==='break'?'break時':'本体後';
        return same(before,after) ? {value:before,point:'判定時と'+label+' ',note:'変更なし'}
          : {value:before,transition:{value:after,label}};
      }
      if(row.next!=='body') return {value:row.conditionAt[id],note:'判定時'};
      if(row.bodyEndSeq===null) return {value:row.bodyAfter,note:row.end==='incomplete'?'本体終了は未収録':'本体後の値は未確定'};
      const value=row.bodyAfter[id]||row.bodyAfter;
      const update=row.updateAfter[id];
      return {value,update:update && !same(value,update)?update:null};
    }
    return {info,roots,visits:roots,page,summary:visit=>summarize(visit,project),exit,cell,PAGE,
      columnTime:(visit,id)=>visit.kind==='do-while'?'後判定時':visit.kind==='while'?'判定時 → 本体後':visit.writes.has(id)?'本体後':'本体後／判定時',
      label:id=>declarations.get(id)?.name||label(id)};
  }

  function create(record, source = '', tokenize = defaultTokenizer){
    if(!api) return null;
    const info = api.describeTrace(record);
    if(!info.tables.includes('loops')) return null;

    const declarations = new Map();
    let offset = 0;
    do {
      const page = api.listColumns(record, {offset, limit:256});
      for(const column of page.columns) declarations.set(column.id,column);
      offset = page.nextOffset;
    } while(offset !== null);

    if(record.route==='function') return functionVisits(record,info,declarations,source);
    const all = new Map();
    let ordinal = 0;
    const lines = source.split(/\r?\n/);
    for(const event of record.events){
      const own = event.path.at(-1);
      if(event.kind === 'loop-enter'){
        const loop = event.loop;
        const header=api.originalLine(record,loop.header);
        all.set(loop.id, {
          ...loop, header, conditions:[], groups:new Map(), init:new Set(), update:new Set(),
          writes:new Set(), arrays:new Set(), exit:null,
          code:lines[header-1]?.trim() || ''
        });
        continue;
      }
      if(!own) continue;
      const visit = all.get(own.id);
      const breakRow=visit.kind==='do-while' && event.kind==='break';
      if(event.kind==='loop-condition' || breakRow) ordinal++;
      if(event.kind === 'loop-exit') visit.exit = event.reason;
      if(visit.kind === 'while' && event.kind === 'program-end') visit.returnSeq = event.seq;
      if(event.kind==='loop-condition' || breakRow){
        visit.conditions.push({event, ordinal});
        addAccesses(visit,rowGroup(visit,event.iteration),event);
      }
      if(event.kind === 'for-init' || event.kind === 'for-update'){
        const set = event.kind === 'for-init' ? visit.init : visit.update;
        for(const write of (event.writes || []).filter(scalar)) set.add(write.id);
        continue;
      }
      // 親の本体後には子の確定した代入も反映。子のforヘッダの書込みは除外。
      for(const write of (event.writes || []).filter(scalar)){
        for(const part of event.path){
          const parent = all.get(part.id);
          if(part.iteration === null) continue;
          parent.writes.add(write.id);
          const group=rowGroup(parent,part.iteration);
          group.writes.add(write.id);
          if(parent.kind === 'while' && !same(write.before,write.after)){
            (group.changedWrites ??= new Set()).add(write.id);
          }
        }
      }
      if(event.kind !== 'loop-condition' && own.iteration !== null){
        addAccesses(visit,rowGroup(visit,own.iteration),event);
      }
    }

    const roots = [];
    const visits = [...all.values()].filter(visit => isVisibleVisit(visit,visit.conditions.length > 0));
    let forNumber = 0, whileNumber = 0, doNumber = 0;
    for(const visit of visits){
      const postTest = visit.kind === 'do-while';
      const isWhile = visit.kind === 'while' || postTest;
      visit.number = postTest ? ++doNumber : isWhile ? ++whileNumber : ++forNumber;
      visit.control = isWhile ? null : findControl(visit);
      const references = isWhile ? findWhileReferences(visit,declarations,tokenize) : null;
      if(isWhile){
        visit.references = references ?? new Set();
        visit.referencesIncomplete = references === null;
      }
      const candidates = unique(isWhile ? [...visit.references,...visit.writes] : [...visit.writes,...visit.init,...visit.update])
        .filter(id => id !== visit.control && declarations.has(id));
      visit.scalars = candidates.slice(0, MAX_SCALARS-(visit.control?1:0));
      visit.arrayColumns = [...visit.arrays].slice(0, MAX_ARRAYS);
      visit.omitted = candidates.length - visit.scalars.length + visit.arrays.size - visit.arrayColumns.length;
      visit.columns = [...(visit.control ? [visit.control] : []), ...visit.scalars];
      const parent = all.get(visit.parent);
      if(visit.parent === null){
        roots.push(visit);
      }else if(parent && visit.parentIteration !== null && parent.conditions.some(({event}) =>
          event.iteration === visit.parentIteration && (parent.kind==='do-while' || event.decision.next==='body'))){
        rowGroup(parent,visit.parentIteration).children.push(visit);
      }else{
        roots.push(visit);
      }
    }

    function project(visit, selections){
      const rows = [];
      const requested = new Set(selections.map(({event}) => event.seq));
      for(let index=0; index<selections.length;){
        const first = selections[index];
        let end = index+1;
        // seq区間に他visitの条件が混じってもAPIの12～24行程度に制限し、IDを再照合。
        while(end<selections.length && selections[end].ordinal-first.ordinal<24) end++;
        const last = selections[end-1];
        const output = api.projectTrace(record,{
          table:'loops', columns:visit.columns, fromSeq:first.event.seq,
          toSeq:last.event.seq, limit:last.ordinal-first.ordinal+1
        });
        if(output.range.truncated) throw Error('Unexpected projection truncation');
        rows.push(...output.data.rows.filter(row => row.visit === visit.id && requested.has(row.seq)));
        index=end;
      }
      if(rows.length !== selections.length || rows.some((row,i) => row.seq !== selections[i].event.seq)){
        throw Error('Visit projection does not match indexed observations');
      }
      return rows.map((row,i) => {
        const {event}=selections[i];
        const group=visit.groups.get(row.candidate);
        const decision=event.decision;
        if(!decision){
          return {...row,expression:'後判定は未実行',originalExpression:'後判定は未実行',
            children:group?.children || [],accesses:group?.accesses || new Map(),writes:group?.writes || new Set()};
        }
        if(row.condition !== decision.result) throw Error('Inconsistent condition result');
        const displayed=conditionText(decision);
        const evaluated=visit.kind==='do-while' ? decision.expression :
          visit.kind==='while' && displayed===decision.expression && !decision.comparison
          ? displayed+' → '+text({state:'value',value:decision.value}) : displayed;
        return {
          ...row, next:decision.next,
          expression:decision.shortCircuit ? evaluated+'（短絡：'+decision.shortCircuit.join('、')+' の右辺は未評価）' : evaluated,
          ...(visit.kind==='while' ? {changedWrites:group?.changedWrites,
            returnObserved:visit.returnSeq>row.seq && row.seq===visit.conditions.at(-1).event.seq} : {}),
          originalExpression:event.decision.expression, children:row.iteration ? group?.children || [] : [],
          accesses:group?.accesses || new Map(), writes:group?.writes || new Set()
        };
      });
    }

    function page(visit, index = 0){
      if(!visits.includes(visit) || !Number.isInteger(index) || index<0) throw TypeError('Invalid notebook page');
      const start=index*PAGE;
      return {start,total:visit.conditions.length, rows:project(visit,visit.conditions.slice(start,start+PAGE))};
    }

    function exit(visit){
      const reason = visit.exit;
      const row = project(visit,visit.conditions.slice(-1))[0];
      if(!row){
        const caption = reason === 'break' ? 'breakでループを抜けました。後判定は行いません。'
          : reason === 'waiting-input' ? '入力待ちです。完了した後判定はまだありません。'
          : '条件判定の記録がありません。';
        return {reason,cells:null,caption};
      }
      if(visit.kind === 'while' || visit.kind === 'do-while') return whileExit(visit,row);
      if(reason === 'condition-false' && !row.condition){
        const values = visit.control ? label(visit.control)+' = '+text(row.conditionAt[visit.control])+' で' : '';
        return {reason,cells:row.conditionAt,caption:values+'条件が成立せず、ループを抜ける。'};
      }
      if(reason === 'break' && row.end === 'break'){
        return {reason,cells:row.bodyAfter,caption:'break が確定し、このループを抜ける。'};
      }
      if(reason === 'safety-limit' && row.next === 'limit'){
        return {reason,cells:row.conditionAt,caption:'条件は成立。安全上限により本体には入らない。',checkpoint:true};
      }
      const caption = reason === 'program-ended' ? 'return によってループが終了しました。'
        : reason ? '処理が中断しました。終了時の値は確定できません。'
        : '終了境界は未収録です。';
      return {reason,cells:null,caption};
    }

    function whileExit(visit,row){
      const reason=visit.exit;
      if(reason==='waiting-input'){
        return {reason,cells:null,caption:'入力待ちです。入力を受け取るまで、この反復の後判定は行いません。'};
      }
      if(row.end==='break' && visit.kind==='do-while'){
        return {reason,cells:row.bodyAfter,label:'break時',caption:'breakでこのループを抜けます。'};
      }
      if(!row.condition){
        const caption=reason==='condition-false' ? '条件が成立せず、ループを抜けます。'
          : '条件不成立を観測しました。退出境界は未収録です。';
        return {reason,cells:row.conditionAt,label:'終了判定時',caption};
      }
      if(row.end==='break'){
        const caption=reason==='break' ? 'break でループを抜けます。'
          : 'break を観測しました。退出境界は未収録です。';
        return {reason,cells:row.bodyAfter,label:'break時',caption};
      }
      if(row.next==='limit'){
        return {reason,cells:row.conditionAt,label:'停止判定時',caption:'条件は成立。安全上限により本体には入らず、実行を停止します。'};
      }
      if(visit.returnSeq !== undefined){
        const point=api.projectTrace(record,{table:'statements',columns:visit.columns,
          fromSeq:visit.returnSeq,toSeq:visit.returnSeq,limit:1}).data.rows[0];
        const caption=reason==='program-ended' ? 'return でプログラムが終了しました。'
          : 'return を観測しました。退出境界は未収録です。';
        return {reason,cells:point.before,label:'return時',caption};
      }
      const cause=stopLabels[info.execution.reason] || stopLabels[reason];
      const caption=reason ? (cause || '実行の中断')+'で停止しました。終了時の値は確定していません。'
        : '終了境界は未収録です。';
      return {reason,cells:null,caption};
    }

    function columnTime(visit,id){
      if(visit.kind === 'do-while') return '後判定時';
      if(!visit.references?.has(id)) return '本体後';
      return visit.writes.has(id) ? '判定時 → 本体後' : '判定時';
    }

    function whileCell(row,id,visit){
      const before=row.conditionAt[id];
      const inCondition=visit.references.has(id), inBody=visit.writes.has(id);
      if(inCondition && (!inBody || !row.condition || row.next==='limit')) return {value:before,note:'',point:'判定時 '};
      if(row.bodyEndSeq===null && (row.returnObserved || !['condition-false','safety-limit','incomplete'].includes(row.end))){
        return {value:inCondition?before:null,note:'本体後の値なし',point:'判定時 '};
      }
      const after=row.bodyAfter[id] || row.bodyAfter;
      const note=row.bodyEndSeq!==null && after.state==='value' && same(before,after)
        ? row.changedWrites?.has(id) ? '途中で変化' : row.writes.has(id) ? '同値を書込み' : '変更なし' : '';
      if(!inCondition || same(before,after)) return {value:after,note,
        ...(row.end==='break' ? {point:inCondition?'判定時とbreak時 ':'break時 '} : {})};
      return {value:before,transition:{value:after,label:row.end==='break'?'break時':'本体後'},note};
    }

    function cell(row,id){
      if(row.source.kind==='do-while') return row.end==='break'
        ? {value:row.bodyAfter[id],point:'break時 '} : {value:row.conditionAt[id],point:'後判定時 '};
      if(row.source.kind==='while') return whileCell(row,id,all.get(row.visit));
      if(!row.condition) return {value:row.conditionAt[id], note:'変更なし'};
      if(!row.iteration) return {value:row.bodyAfter[id] || row.bodyAfter, note:''};
      const value = row.bodyAfter[id] || row.bodyAfter;
      const update = row.updateAfter[id];
      return {value, note:value.state === 'value' && same(row.conditionAt[id],value)
        ? (row.writes.has(id) ? '同値を書込み' : '変更なし') : '',
      update:row.updateSeq && update && !same(value,update) ? update : null};
    }

    return {info, roots, visits, page, summary:visit=>summarize(visit,project),
      exit, cell, columnTime, label:id=>declarations.get(id)?.name||label(id), PAGE};
  }

  return Object.freeze({create,canShow,sameCapture,text,conditionText});
})();
if(typeof module === 'object' && module.exports) module.exports=TraceNotebook;
