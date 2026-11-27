'use strict';

const assert = require('node:assert/strict');
const {api, engines, compare, check, report, decode} = require('../unified-trace-tests/support.cjs');
const {inventory, verify} = require('../unified-trace-tests/oracle.cjs');
const {fixtures, SEED} = require('./cases.cjs');
const {generator} = require('../unified-trace-tests/generated.cjs');
const QUERY_SEED = 0x70216b29;
const out = process.argv[2];
if(!out) throw Error('Usage: node generated.cjs EVIDENCE');
const engine = engines(), random = generator(QUERY_SEED);
const rows = fixtures().map((t, i) => check(t.id, () => {
  const {record,product} = engine.run(t, {runId:i+1,revision:0,codeGeneration:i,inputGeneration:0});
  const reader = api.parseTrace(JSON.stringify(record));
  const data = api.describeTrace(reader);
  assert.equal(data.execution.state ?? data.execution.status,'completed');
  assert.equal(data.coverage.complete,true);
  assert.equal(product.output,t.stdout);
  const targets = t.fields.map(v => 'main:'+v.name);
  const state = api.projectTrace(reader,{fromSeq:data.observed.toSeq, columns:targets}).data.rows[0].after;
  assert.deepEqual(targets.map(id=>[state[id].type,decode(state[id].value)]), t.fields.map(v=>[v.type,v.value]));
  assert.equal(reader.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),t.stdout);
  if(t.writes) for(const [id, expected] of Object.entries(t.writes)){
    const actual=reader.events.flatMap(e=>e.writes ?? []).filter(w=>w.id===id).map(w=>decode(w.after.value));
    assert.deepEqual(actual,expected);
  }
  const {found} = inventory(reader);
  const ids = [...found.keys()];
  const offset = random(ids.length+1);
  assert.deepEqual(api.listColumns(reader,{offset,limit:4}).columns,[...found.values()].slice(offset,offset+4));
  const cursor=1+random(reader.events.length);
  const columns = [...new Set([...targets,...ids.slice(-7)])].reverse();
  const statement = compare(reader,{columns,fromSeq:cursor,toSeq:Math.min(reader.events.length,cursor+random(7))});
  let projected=verify(reader,product,statement);
  if(t.route==='function'){
    const calls=compare(reader,{table:'calls',columns:['audit_f#1:s','audit_f#2:s','main:s']});
    projected+=verify(reader,product,calls);
    assert.equal(calls.data.rows.length,t.calls.length);
    for(const [j,row] of calls.data.rows.entries()){
      const expected=t.calls[j];
      assert.deepEqual(row.bindings.map(b=>decode(b.bound[1])),expected.args);
      assert.equal(decode(row.final[row.scopeId+':s'].value),expected.local);
      assert.equal(decode(row.returning.converted[1]),expected.returned);
      assert.equal(decode(row.restore.write.after.value),expected.stored);
    }
  }else if(t.loops || t.loopCount){
    const loops=compare(reader,{table:'loops',columns:['main:s']});
    projected+=verify(reader,product,loops);
    if(t.loops){
      assert.deepEqual(loops.data.rows.map(row=>row.conditionAt['main:s'].value),t.loops);
      assert.equal(loops.data.rows.at(-1).end,t.break?'break':'condition-false');
    }else assert.equal(loops.data.rows.length,t.loopCount);
  }else if(t.array){
    const access = reader.events.find(event=>event.kind==='array-write' && event.writes[0].index===99);
    assert.equal(access.accessOrder,'evaluation');
    assert.deepEqual(access.accesses.map(e=>[e.mode,e.index]),[['read',0],['read',1],['write',99]]);
  }
  return {events:reader.events.length, projected};
}, {family:t.family, route:t.route}));
report(out,'generated-final.json',rows,{seed:SEED, querySeed:QUERY_SEED, overlapTrace3:0});
