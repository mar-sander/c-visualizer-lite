'use strict';

const assert = require('node:assert/strict');
const {api, engines, compare, check, report} = require('./support.cjs');
const {inventory, verify} = require('./oracle.cjs');
const normal = require('../trace-qa1-tests/generated.cjs');
const functions = require('../function-trace-tests/fixtures.cjs');
const SEED = 0x326adb79;

function fixtures(){
  return [
    ...normal.generate().filter(test => !test.route).map(test => ({
      ...test, route: 'normal', code: (test.requiresMath ? '#include <math.h>\n' : '') + test.code
    })),
    ...functions.generate().map(test => ({...test, route: 'function'}))
  ];
}

function generator(seed){
  let state = seed;
  return max => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
}

if(require.main === module){
  const [base, out] = process.argv.slice(2);
  if(!out) throw Error('Usage: node generated.cjs L-TRACE2 EVIDENCE');
  const candidate = engines(), reference = engines(base), random = generator(SEED);
  const rows = fixtures().map((test, i) => check(test.route + '/' + test.id, () => {
    const {record, product} = candidate.run(test, {runId: i + 1, revision: 0, codeGeneration: i, inputGeneration: 0});
    const oldProduct = reference.disabled(test);
    assert.deepEqual(product, oldProduct, 'existing whole result');
    assert.equal(product.output, test.output ?? test.expected.output, 'fixture stdout');
    const parsed = api.parseTrace(JSON.stringify(record));
    assert.deepEqual(parsed, record, 'external round trip');
    const {found} = inventory(parsed);
    const offset = random(found.size + 2), pageSize = random(4);
    const page = api.listColumns(parsed, {offset, limit: pageSize});
    assert.equal(page.total, found.size);
    assert.deepEqual(page.columns, [...found.values()].slice(offset, offset + pageSize));
    const extra = test.route === 'normal' ? ['main:ghost', 'main:a[999]'] : ['main:ghost', 'f#1:ghost'];
    const columnIds = [...found.keys(), ...extra];
    const split = random(columnIds.length);
    const columns = [...columnIds.slice(split), ...columnIds.slice(0, split)].slice(0, 9);
    const fromSeq = 1 + random(parsed.events.length + 1);
    const toSeq = fromSeq + random(parsed.events.length + 2 - fromSeq);
    const primary = compare(parsed, {columns, fromSeq, toSeq, limit: random(8)});
    const secondary = compare(parsed, {
      table: test.route === 'normal' ? 'loops' : 'calls', columns,
      fromSeq: 1, toSeq: Math.max(1, toSeq), limit: 1 + random(9)
    });
    const rowCount = verify(parsed, oldProduct, primary) + verify(parsed, oldProduct, secondary);
    if(test.route === 'function'){
      assert.equal(parsed.execution.status, test.expected.status);
      assert.equal(parsed.events.filter(e => e.kind === 'call').length, test.expected.calls);
    }else{
      assert.equal(parsed.execution.state, test.execution ?? 'completed');
    }
    return {events: parsed.events.length, projectedRows: rowCount, primary: primary.range, secondary: secondary.range};
  }, {route: test.route, family: test.family, fixtureIndex: i}));
  report(out, 'generated.json', rows, {seeds: {normal: normal.SEED, function: functions.SEED, query: SEED}});
}

module.exports = {fixtures, generator, SEED};
