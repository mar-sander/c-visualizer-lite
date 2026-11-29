/* L-TRACE-UI0: frozen observations → classroom table. */
const TraceNotebook = (() => {
  'use strict';

  const api = typeof module === 'object' && module.exports
    ? require('./trace-projection.js') : typeof LiteTraceProjection === 'undefined' ? null : LiteTraceProjection;
  const PAGE = 18;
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
        order:event.accessOrder, seq:event.seq, phase:event.kind === 'loop-condition' ? '条件' : '本体'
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

  function create(record, source = ''){
    if(!api) return null;
    const info = api.describeTrace(record);
    if(!info.tables.includes('loops')) return null;

    const names = new Map();
    let offset = 0;
    do {
      const page = api.listColumns(record, {offset, limit:256});
      for(const column of page.columns) names.set(column.id, column.name);
      offset = page.nextOffset;
    } while(offset !== null);

    const all = new Map();
    let ordinal = 0;
    const lines = source.split(/\r?\n/);
    for(const event of record.events){
      const own = event.path.at(-1);
      if(event.kind === 'loop-enter'){
        const loop = event.loop;
        all.set(loop.id, {
          ...loop, conditions:[], groups:new Map(), init:new Set(), update:new Set(),
          writes:new Set(), arrays:new Set(), exit:null,
          code:lines[loop.header-1]?.trim() || ''
        });
        continue;
      }
      if(event.kind === 'loop-condition') ordinal++;
      if(!own) continue;
      const visit = all.get(own.id);
      if(event.kind === 'loop-exit') visit.exit = event.reason;
      if(event.kind === 'loop-condition'){
        visit.conditions.push({event, ordinal});
        if(visit.kind === 'for') addAccesses(visit, rowGroup(visit,event.iteration), event);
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
          if(parent.kind === 'for' && part.iteration !== null){
            parent.writes.add(write.id);
            rowGroup(parent,part.iteration).writes.add(write.id);
          }
        }
      }
      if(event.kind !== 'loop-condition' && visit.kind === 'for' && own.iteration !== null){
        addAccesses(visit,rowGroup(visit,own.iteration),event);
      }
    }

    const roots = [];
    const visits = [...all.values()].filter(visit => visit.kind === 'for');
    visits.forEach((visit,index) => {
      visit.number = index+1;
      visit.control = findControl(visit);
      const candidates = unique([...visit.writes, ...visit.init, ...visit.update])
        .filter(id => id !== visit.control && names.has(id));
      visit.scalars = candidates.slice(0, MAX_SCALARS-(visit.control?1:0));
      visit.arrayColumns = [...visit.arrays].slice(0, MAX_ARRAYS);
      visit.omitted = candidates.length - visit.scalars.length + visit.arrays.size - visit.arrayColumns.length;
      visit.columns = [...(visit.control ? [visit.control] : []), ...visit.scalars];
      const parent = all.get(visit.parent);
      if(parent?.kind === 'for' && visit.parentIteration !== null &&
          parent.conditions.some(({event}) => event.iteration === visit.parentIteration && event.decision.next === 'body')){
        rowGroup(parent,visit.parentIteration).children.push(visit);
      }else roots.push(visit);
    });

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
        if(row.condition !== event.decision.result) throw Error('Inconsistent condition result');
        const group=visit.groups.get(row.candidate);
        return {
          ...row, next:event.decision.next, expression:conditionText(event.decision),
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
      if(!row) return {reason,cells:null,caption:'条件判定の記録がありません。'};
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

    function cell(row,id){
      if(!row.condition) return {value:row.conditionAt[id], note:'変更なし'};
      if(!row.iteration) return {value:row.bodyAfter[id] || row.bodyAfter, note:''};
      const value = row.bodyAfter[id] || row.bodyAfter;
      const update = row.updateAfter[id];
      return {value, note:value.state === 'value' && same(row.conditionAt[id],value)
        ? (row.writes.has(id) ? '同値を書込み' : '変更なし') : '',
      update:row.updateSeq && update && !same(value,update) ? update : null};
    }

    return {info, roots, visits, page, exit, cell, label:id=>names.get(id)||label(id), PAGE};
  }

  return Object.freeze({create,sameCapture,text,conditionText});
})();
if(typeof module === 'object' && module.exports) module.exports=TraceNotebook;
