'use strict';

// 旧projectを呼ばず、write全文または関数コアの独立STEP snapshotから答えを作る。
const assert = require('node:assert/strict');
const state = (name) => ({state: name});
const encode = value => Object.is(value, -0) ? {$traceNumber: '-0'} : value;
const at = (columns, fn) => Object.fromEntries(columns.map(id => [id, fn(id)]));

function inventory(record){
  const found = new Map();
  const arrays = new Map();
  for(const event of record.events){
    if(event.kind === 'array-declare') arrays.set(event.writes[0].name, event.writes.length);
    for(const write of event.writes ?? []){
      if(found.has(write.id)) continue;
      const [scope, suffix] = write.id.split(':');
      const name = write.name ?? suffix;
      const column = {id: write.id, name, type: write.type, scope, firstSeq: event.seq, declarationSeq: event.seq};
      if(write.index !== undefined) Object.assign(column, {arrayName: name, index: write.index});
      found.set(write.id, column);
    }
  }
  return {found, arrays};
}

function absent(record, known){
  return state(known ? 'not-yet-declared' : record.coverage.complete ? 'missing' : 'not-recorded');
}

function snapshots(record, columns, {found, arrays}){
  const current = new Map();
  const take = () => at(columns, id => {
    if(current.has(id)) return current.get(id);
    const match = /^(main:(\w+))\[(\d+)\]$/.exec(id);
    if(match && arrays.has(match[2])){
      if(!current.has(match[1] + '[0]')) return state('not-yet-declared');
      if(Number(match[3]) >= arrays.get(match[2])) return state('out-of-range');
    }
    return absent(record, found.has(id));
  });
  const saved = [take()];
  for(const event of record.events){
    for(const write of event.writes ?? []) current.set(write.id, {type: write.type, ...write.after});
    saved.push(take());
  }
  return saved;
}

function functionPick(record, steps, columns, seq, scope = null){
  const frame = steps[seq - 1]?.scopesAtStep ?? [];
  return at(columns.filter(id => !scope || id.startsWith(scope + ':')), id => {
    const [scopeId] = id.split(':');
    const variable = frame.find(entry => entry.scopeId === scopeId)?.variables.find(entry => entry.key === id);
    if(variable) return variable.initialized
      ? {type: variable.type, state: 'value', value: encode(variable.value)}
      : {type: variable.type, state: 'uninitialized'};
    const observed = steps.slice(0, record.events.length);
    if(observed.slice(0, seq).some(step => step.functionEvent === 'return-assign' &&
      step.calleeName + '#' + step.callId === scopeId)) return state('ended-scope');
    return absent(record, observed.some(step =>
      step.scopesAtStep.some(entry => entry.variables.some(item => item.key === id))));
  });
}

function normalLoop(record, event, saved){
  const {id} = event.path.at(-1);
  const sameVisit = item => item.path.at(-1)?.id === id;
  const enter = record.events.slice(0, event.seq).find(item => sameVisit(item) && item.kind === 'loop-enter');
  const following = [];
  let nextCondition = false;
  for(const item of record.events.slice(event.seq).filter(sameVisit)){
    if(item.kind === 'loop-condition'){
      nextCondition = true;
      break;
    }
    following.push(item);
    if(item.kind === 'loop-exit') break;
  }
  const start = following.find(item => item.kind === 'body-enter');
  const body = following.find(item => ['body-end', 'break'].includes(item.kind));
  const update = following.find(item => item.kind === 'for-update');
  const exit = following.find(item => item.kind === 'loop-exit');
  const condition = event.decision.result;
  const notEvaluated = state('not-evaluated');
  const notRecorded = state('not-recorded');
  const cut = !record.coverage.complete && condition && body?.kind !== 'break' && event.decision.next !== 'limit' && !exit && !nextCondition;
  const end = event.decision.next === 'exit' ? 'condition-false'
    : event.decision.next === 'limit' ? 'safety-limit' : body?.kind ?? exit?.reason ?? 'incomplete';
  return {
    visit: id, source: enter.loop, seq: event.seq, candidate: event.iteration, iteration: start?.iteration ?? null,
    condition, conditionAt: saved[event.seq], bodyBefore: start ? saved[start.seq] : cut ? notRecorded : notEvaluated,
    bodyAfter: body ? saved[body.seq] : start || cut ? notRecorded : notEvaluated,
    updateAfter: update ? saved[update.seq] : cut && enter.loop.kind === 'for' ? notRecorded : notEvaluated,
    bodyEndSeq: body?.seq ?? null, updateSeq: update?.seq ?? null, end, ...(exit ? {exitReason: exit.reason} : {})
  };
}

function checkCalls(record, steps, columns, row, event){
  const atCall = steps[event.seq - 1];
  const phases = steps.slice(event.seq, record.events.length);
  const entry = phases.find(step => step.callId === atCall.callId && step.functionEvent === 'arguments');
  const returned = phases.find(step => step.callId === atCall.callId && step.functionEvent === 'return');
  const restore = phases.find(step => step.callId === atCall.callId && step.functionEvent === 'return-assign');
  const last = phases.findLast(step => step.activeScopeId === event.call.scopeId);
  const missing = state(record.coverage.complete ? 'not-evaluated' : 'not-recorded');
  assert.equal(row.status, restore ? 'resumed' : record.coverage.complete ? 'stopped' : 'not-recorded');
  assert.deepEqual(row.entry, entry ? {seq: entry.step, line: entry.lineNo, parent: 'main'} : missing);
  assert.deepEqual(row.initial, entry ? functionPick(record, steps, columns, entry.step, row.scopeId) : missing);
  assert.deepEqual(row.final, last ? functionPick(record, steps, columns, last.step, row.scopeId) : missing);
  assert.deepEqual(row.returning, returned ? {
    seq: returned.step, line: returned.lineNo, expression: returned.returnExpression.expression,
    source: [returned.returnExpression.type, encode(returned.returnExpression.value)],
    converted: [returned.returnType, encode(returned.returnValue)]
  } : missing);
  if(restore){
    assert.equal(row.restore.seq, restore.step);
    assert.equal(row.restore.write.id, 'main:' + restore.target);
    assert.deepEqual(row.restore.write.after.value, encode(restore.storedValue));
  }else assert.deepEqual(row.restore, missing);
}

function verify(record, product, unified){
  const {columns, table, data} = unified;
  const {fromSeq, toSeq, limit, truncated} = data.range;
  const eventKind = {loops: 'loop-condition', calls: 'call'}[table];
  const eligible = record.events.filter(event => event.seq >= fromSeq && event.seq <= toSeq &&
    (table === 'statements' || event.kind === eventKind));
  const selected = eligible.slice(0, limit);
  assert.deepEqual(data.rows.map(row => row.seq), selected.map(event => event.seq));
  assert.equal(truncated, eligible.length > selected.length);
  const isNormal = record.route === 'normal';
  const saved = isNormal ? snapshots(record, columns, inventory(record)) : null;
  for(const [index, event] of selected.entries()){
    const row = data.rows[index];
    if(table === 'loops'){
      assert.deepEqual(row, normalLoop(record, event, saved));
    }else if(table === 'calls'){
      checkCalls(record, product.steps, columns, row, event);
    }else{
      assert.deepEqual(row.before, isNormal ? saved[event.seq - 1] :
        functionPick(record, product.steps, columns, event.seq - 1));
      assert.deepEqual(row.after, isNormal ? saved[event.seq] : functionPick(record, product.steps, columns, event.seq));
      if(row.flow.state === 'visible') assert.equal(product.steps[row.flow.step - 1].lineNo, row.line);
      else if(isNormal) assert.equal(row.flow.state, event.originalStep ? 'omitted-from-flow' : 'no-flow-step');
      if(!isNormal && product.status !== 'completed') assert.equal(row.flow.state, 'no-flow-step');
    }
  }
  return selected.length;
}
module.exports = {inventory, verify};
