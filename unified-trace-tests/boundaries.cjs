'use strict';

const assert = require('node:assert/strict');
const {api, normal, functions, engines, main, program, compare, check, report} = require('./support.cjs');
const {inventory, verify} = require('./oracle.cjs');
const {originals} = require('../function-qa-tests/research-cases.cjs');

const normalCase = (id, body, input, limits) => ({id, code: main(body), input, limits});
const functionCase = (id, fn, body, input, limits) => ({id, route: 'function', code: program(fn, body), input, limits});
const add = 'int f(int x){int t=x+1;return t;}';
const invoke = 'int x=3,y;\ny=f(x);\nprintf("%d",y);';
const arrays = 'int a[100]={5,3,2};\nint b[100];\nint c[100];\na[99]=9;\nb[0]=a[99];\na[99]=a[99];';
const waiting = 'int x=3,y;\nprintf("  値\\t\\n");\nscanf("%d",&x);\ny=f(x);\nscanf("%d",&y);';
const while500 = 'int i=0;\nwhile(i<500){\ni++;\n}';
const nested = 'int i,j=0,s=0;\nfor(i=0;i<3;i++){\nfor(j=0;j<2;j++){\ns=s+i+j;\n}\n}';
const fixtures = [
  normalCase('sum', 'int i,s=0;\nfor(i=1;i<=5;i++){\ns=s+i;\n}\nprintf("%d",s);'),
  normalCase('nested', nested),
  normalCase('while500', while500),
  normalCase('arrays', arrays),
  normalCase('break', 'int i,s=0;\nfor(i=0;i<9;i++){\nif(i==2){\nbreak;\n}\ns=s+1;\n}'),
  normalCase('false-initial', 'int i=0;\nwhile(i<0){\ni++;\n}'),
  normalCase('normal-negative-zero', 'double x=-0.0;\ndouble y;\nprintf("%.2f",x);'),
  normalCase('normal-wait', 'int x;\nprintf("値 ");\nscanf("%d",&x);'),
  normalCase('normal-input', 'int x;\nscanf("%d",&x);\nprintf("%d",x);', '\n +9 '),
  normalCase('input-error', 'int x;\nscanf("%d",&x);\nprintf("%d",x);', 'bad'),
  normalCase('normal-cut', nested, '', {events: 11}),
  normalCase('normal-empty-prefix', nested, '', {events: 0}),
  normalCase('while-safe-stop', 'int i=0;\nwhile(i>=0){\ni++;\n}'),
  normalCase('unicode-and-whitespace', 'printf("");\nprintf("  😀漢字\\t\\n");'),
  functionCase('one-call', add, invoke),
  functionCase('same-locals', 'int f(int p){int x=p+1;return x;}', 'int x=5,y;\ny=f(x);\nx=f(y);'),
  functionCase('arg-and-return-conversion', 'double f(int x){return x+0.5;}', 'int y=0;\ny=f(-4.75);'),
  functionCase('callee-negative-zero', 'double f(double p){double x=-0.0;return x;}', 'double x=1.0;\nx=f(-0.0);\nprintf("%.2f",x);'),
  functionCase('call-planned-only', add, invoke, '', {events: 3}),
  functionCase('function-wait', add, waiting, '4'),
  functionCase('function-resume', add, waiting, '4\n5'),
  functionCase('return-stored-fails', 'double f(double p){return p;}', 'int x=123;\nx=f(9007199254740992.0);'),
  functionCase('uninitialized-callee', 'int f(void){int x;return x;}', 'int y=2;\ny=f();'),
  functionCase('empty-preflight', 'int f(int x){return f(x);}', 'int x;\nx=f(3);'),
  functionCase('scopes100', add, 'int x=0;\n' + 'x=f(x);\n'.repeat(100)),
  ...originals.map(test => ({...test, route: 'function'}))
];

function synthetic(route, count, utf = ''){
  const reader = route === 'normal' ? normal : functions;
  const template = route === 'normal'
    ? {kind: 'printf', line: 2, path: [], stdout: ''}
    : {kind: 'printf', line: 2, scopeId: 'main', stdout: ''};
  const events = [];
  for(let i = 1; i < count; i++){
    events.push({...template, seq: i, ...(route === 'normal' ? {originalStep: i} : {}), stdout: i === 1 ? utf : ''});
  }
  if(count){
    const ending = route === 'normal' ? {path: [], originalStep: count} : {scopeId: 'main'};
    events.push({seq: count, kind: 'program-end', line: 3, ...ending});
  }
  const execution = route === 'normal' ? {state: 'completed'} : {
    status: 'completed', attemptedCalls: 0, activeScopeId: 'main', terminalStep: null, diagnostic: null, request: null
  };
  return reader.parse(JSON.stringify({
    schema: reader.SCHEMA, route, runId: 1, revision: 0, codeGeneration: 0, inputGeneration: 0,
    events, execution, coverage: {complete: true, afterSeq: count, reason: null},
    budget: {events: count, bytes: events.reduce((sum, e) => sum + Buffer.byteLength(JSON.stringify(e)), 0),
      cells: 0, ...(route === 'function' ? {scopes: 0} : {}), limits: reader.LIMITS},
    ...(route === 'normal' ? {flow: []} : {})
  }));
}

if(require.main === module){
  const out = process.argv[2];
  if(!out) throw Error('Usage: node boundaries.cjs EVIDENCE');
  const engine = engines();
  const rows = [];
  const run = (id, fn) => rows.push(check(id, fn));
  for(const test of fixtures){
    const {record, product} = engine.run(test);
    const info = api.describeTrace(record);
    const {found} = inventory(record);
    const columns = [...found.keys()].slice(0, 4);
    const table = record.route === 'normal' ? 'loops' : 'calls';
    const anchor = record.events.find(event => event.kind === (table === 'loops' ? 'loop-condition' : 'call'));
    const endpoint = record.events.length || 1;
    run(test.id + '/metadata', () => {
      assert.equal(info.observed.fromSeq, record.events.length ? 1 : null);
      assert.equal(info.observed.toSeq, record.events.length);
      assert.deepEqual(info.tables, ['statements', table]);
      assert.strictEqual(info.execution, record.execution);
      assert.strictEqual(info.coverage, record.coverage);
      assert(Object.isFrozen(info.observed) && Object.isFrozen(info.identity));
    });
    run(test.id + '/pages', () => {
      let offset = 0;
      const all = [];
      do{
        const page = api.listColumns(record, {offset, limit: 63});
        assert.equal(page.complete, record.coverage.complete);
        assert.equal(page.total, found.size);
        all.push(...page.columns);
        assert(Object.isFrozen(page.columns) && page.columns.every(Object.isFrozen));
        offset = page.nextOffset;
      }while(offset !== null);
      assert.deepEqual(all, [...found.values()]);
    });
    run(test.id + '/end-page', () => {
      const end = api.listColumns(record, {offset: found.size, limit: 256});
      const beyond = api.listColumns(record, {offset: Number.MAX_SAFE_INTEGER});
      assert.deepEqual(end.columns, []);
      assert.deepEqual(beyond.columns, []);
      assert.equal(end.nextOffset, null);
      assert.equal(beyond.nextOffset, null);
    });
    run(test.id + '/closing-lookahead', () => {
      const options = {table, columns, fromSeq: anchor?.seq ?? 1, toSeq: anchor?.seq ?? 1, limit: 1};
      const projected = compare(record, options);
      verify(record, product, projected);
      assert.equal(projected.data.rows.length, anchor ? 1 : 0);
      return {edge: projected.data.rows[0]?.status ?? projected.data.rows[0]?.end ?? null};
    });
    run(test.id + '/last-before-after', () => {
      const projected = compare(record, {columns, fromSeq: endpoint, toSeq: endpoint, limit: 1});
      return {rows: verify(record, product, projected)};
    });
    run(test.id + '/zero-row-limit', () => {
      const projected = compare(record, {columns, limit: 0});
      assert.equal(projected.range.truncated, record.events.length > 0);
      assert.equal(projected.data.rows.length, 0);
    });
    run(test.id + '/past-end', () => {
      const projected = compare(record, {columns, fromSeq: 4501, toSeq: 4501});
      assert.equal(projected.range.truncated, false);
      assert.equal(projected.data.rows.length, 0);
    });
    run(test.id + '/reading-does-not-mutate', () => {
      const before = JSON.stringify(record), options = {columns: [...columns], limit: 1};
      const projected = api.projectTrace(record, options);
      assert(Object.isFrozen(projected) && Object.isFrozen(projected.data.rows));
      assert.throws(() => { projected.columns[0] = 'main:bad'; }, TypeError);
      assert.deepEqual(api.projectTrace(record, options), projected);
      assert.equal(JSON.stringify(record), before);
      assert.deepEqual(options.columns, columns);
    });
  }
  run('original-snapshot-stop-commits-v0-326', () => {
    const {record, product} = engine.run(fixtures.find(test => test.id === 'snapshot-terminal-uncommitted-value'));
    const part = api.projectTrace(record, {columns: ['main:v0'], fromSeq: record.events.length});
    assert.equal(record.execution.diagnostic.code, 'RECORD_LIMIT');
    assert.equal(product.variables.find(item => item.name === 'v0').value, 326);
    assert.equal(part.data.rows[0].after['main:v0'].value, 326);
    assert.equal(product.steps.at(-2).scopesAtStep[0].variables.find(v => v.name === 'v0').value, 326);
    return {value: 326, lastSeq: record.events.length};
  });
  run('original-output-stop-compares-entire-63488-units', () => {
    const {record, product} = engine.run(fixtures.find(test => test.id === 'output-terminal-uncommitted-value'));
    const expected = (' '.repeat(63)+'0').repeat(62*16);
    const actual = api.projectTrace(record).data.rows.filter(row => row.kind === 'printf').map(row => row.stdout).join('');
    assert.equal(record.execution.diagnostic.code, 'RECORD_LIMIT');
    assert.equal(actual, expected);
    assert.equal(product.output, expected);
    assert.equal(product.steps.at(-2).outputAtStep, expected);
    assert.equal(actual.length, 63488);
    return {utf16Units: actual.length, lastSeq: record.events.length};
  });
  for(const route of ['normal', 'function']){
    const record = synthetic(route, 4500);
    const cols = Array.from({length: 65}, (_, i) => 'main:v' + i);
    for(const limit of [0, 1, 4500]){
      run(route + '/actual-rows/' + limit, () => assert.equal(compare(record, {limit}).data.rows.length, limit));
    }
    for(const count of [0, 1, 64, 65]){
      run(route + '/columns/' + count, () => {
        const options = {columns: cols.slice(0, count).reverse(), limit: 1};
        if(count === 65) assert.throws(() => api.projectTrace(record, options), TypeError);
        else assert.deepEqual(compare(record, options).columns, options.columns);
      });
    }
    for(const limit of [3999, 4000, 4001]){
      run(route + '/statement-cells/' + limit, () => {
        const options = {columns: cols.slice(0, 25), limit};
        if(limit > 4000) assert.throws(() => api.projectTrace(record, options), /projection cells/);
        else assert.equal(compare(record, options).data.rows.length, limit);
        return {cells: limit * 50};
      });
    }
    run(route + '/seq-boundary', () => {
      assert.equal(compare(record).range.toSeq, route === 'normal' ? 4500 : 4501);
      assert.equal(compare(record, {fromSeq: 4500, toSeq: 4501}).data.rows[0].seq, 4500);
    });
  }
  const two = engine.run(normalCase('two-while500', while500 + '\ni=0;\nwhile(i<500){\ni++;\n}')).record;
  for(const limit of [999, 1000, 1001]){
    run('normal/loop-cells/' + limit, () => {
      const columns = Array.from({length: 50}, (_, i) => 'main:c' + i), options = {columns, table: 'loops', limit};
      assert(two.events.filter(event => event.kind === 'loop-condition').length >= 1001);
      if(limit > 1000) assert.throws(() => api.projectTrace(two, options), /projection cells/);
      else assert.equal(compare(two, options).data.rows.length, limit);
      return {cells: limit * 200};
    });
  }
  run('function/call-cells/maximum', () => {
    const {record} = engine.run(fixtures.find(test => test.id === 'scopes100'));
    const columns = api.listColumns(record).columns.map(column => column.id);
    const result = compare(record, {table: 'calls', columns});
    assert.equal(result.data.rows.length, 100);
    assert.equal(result.data.rows.length * columns.length * 2, 12800);
  });
  report(out, 'boundaries.json', rows, {fixtureCount: fixtures.length, syntheticEvents: 4500});
}

module.exports = {fixtures, synthetic};
