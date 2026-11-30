'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {api, normal, functions, recorder, root, main, program} = require('./support.cjs');
const {createEngine: createNormal} = require('../trace-tests/engine.cjs');
const {createEngine: createFunction} = require('../function-trace-tests/engine.cjs');
const {synthetic} = require('./boundaries.cjs');
const [base, out] = process.argv.slice(2);
if(!out || !global.gc) throw Error('Usage: node --expose-gc performance.cjs L-TRACE2 EVIDENCE');

const disabled = createNormal(base);
const n = createNormal(root);
const f = createFunction(root);
const identity = {runId: 1, revision: 0, codeGeneration: 0, inputGeneration: 0};
const fn = 'int f(int x){int y=x+1;return y;}';
const largeName = 'q'.repeat(126);
const largeCode = program('int f(void){int '+largeName+'=1;'+(largeName+'='+largeName+';').repeat(118)+'return 1;}',
  'int x;\nscanf("%d",&x);\n'+'x=f();\n'.repeat(25));
const beforePadding = f.function({code: largeCode, input: '1'}).record;
const nBytes = 1048576 - beforePadding.budget.bytes;
const cappedInput = '\v'.repeat(Math.floor(nBytes/6)) + ' '.repeat(nBytes%6) + '1';
const workloads = [
  {id: 'small', code: main('int x=0;\nx=x+1;\nprintf("%d",x);')},
  {id: 'while500', code: main('int i=0;\nwhile(i<500){\ni++;\n}')},
  {id: 'nested-for', code: main('int i,j=0,s=0;\nfor(i=0;i<12;i++){\nfor(j=0;j<12;j++){\ns=s+i+j;\n}\n}')},
  {id: 'array100', code: main('int a[100]={5,3,8};\nint i,v=0;\nfor(i=0;i<100;i++){\nv=a[i];\n}')},
  {id: 'calls100', route: 'function', code: program(fn, 'int x=0;\n' + 'x=f(x);\n'.repeat(100))},
  {id: '4500-events-synthetic', synthetic: true},
  {id: 'maximum-json', route: 'function', code: largeCode, input: cappedInput, pad: true}
];

function stat(values){
  const order = values.slice().sort((a, b) => a-b);
  const percentile = p => order[Math.min(order.length-1, Math.ceil(order.length*p)-1)];
  return {median: percentile(.5), p95: percentile(.95), min: order[0], max: order.at(-1)};
}

function measure(operations, rounds, warmup){
  const samples = Object.fromEntries(Object.keys(operations).map(key => [key, []]));
  for(let i = -warmup; i < rounds; i++){
    const entries = Object.entries(operations);
    if(i % 2) entries.reverse();
    // 反復間だけGCを呼び、計測区間へのGC混入は個別試料のばらつきとして残す。
    if(i % 4 === 0) global.gc();
    for(const [name, work] of entries){
      const heap = process.memoryUsage().heapUsed;
      const start = performance.now();
      const result = work();
      const end = performance.now();
      assert(result !== null && result !== undefined, name);
      const heapDelta = process.memoryUsage().heapUsed - heap;
      if(i >= 0) samples[name].push({ms: end-start, heapDeltaBytes: heapDelta});
    }
  }
  return Object.fromEntries(Object.entries(samples).map(([key, values]) =>
    [key, {ms: stat(values.map(x => x.ms)), heapDeltaBytes: stat(values.map(x => x.heapDeltaBytes)), samples: values}]));
}

const rows = [];
for(const fixture of workloads){
  const isFunction = fixture.route === 'function';
  const reader = isFunction ? functions : normal;
  const generate = () => fixture.synthetic ? synthetic('normal', 4500)
    : isFunction ? f.function(fixture, undefined, undefined, identity).record : n.run(fixture, recorder.create(identity)).log;
  const first = generate();
  let raw = JSON.stringify(first);
  if(fixture.pad){
    assert.equal(first.budget.bytes, 1048576);
    raw += ' '.repeat(normal.MAX_DOCUMENT_BYTES - Buffer.byteLength(raw));
  }
  const record = reader.parse(raw);
  const count = record.events.length;
  const candidates = api.listColumns(record).columns.map(c => c.id);
  const columns = (candidates.length ? candidates : ['main:probe']).slice(0, Math.min(16, Math.floor(100000/count)));
  const fromSeq = Math.max(1, count - 30);
  const partial = {columns, fromSeq, limit: 12};
  const full = {columns};
  const other = {table: isFunction ? 'calls' : 'loops', columns, limit: 12};
  assert.equal(api.projectTrace(record, partial).data.rows.length, Math.min(count, 12));
  const stages = {
    generate,
    'read-legacy': () => reader.parse(raw),
    'read-unified': () => api.parseTrace(raw),
    'column-page-64': () => api.listColumns(record),
    'part-legacy': () => reader.project(record, partial),
    'part-unified': () => api.projectTrace(record, partial),
    'full-legacy': () => reader.project(record, full),
    'full-unified': () => api.projectTrace(record, full),
    'other-table-unified': () => api.projectTrace(record, other)
  };
  if(fixture.pad){
    const {schema, ...rest} = record;
    const reordered = JSON.stringify({...rest, schema});
    const fallback = reordered + ' '.repeat(normal.MAX_DOCUMENT_BYTES - Buffer.byteLength(reordered));
    stages['read-reordered-unified'] = () => api.parseTrace(fallback);
    stages['read-reordered-legacy'] = () => reader.parse(fallback);
  }
  if(!fixture.synthetic && !isFunction){
    stages['run-default-base'] = () => disabled.run(fixture).result;
    stages['run-default-candidate'] = () => n.run(fixture).result;
    assert.deepEqual(structuredClone(stages['run-default-base']()), structuredClone(stages['run-default-candidate']()));
  }
  const rounds = 21, warmup = 6;
  const stats = measure(stages, rounds, warmup);
  rows.push({id: fixture.id, origin: fixture.synthetic ? 'legal synthetic JSON' : 'product execution',
    generation: fixture.synthetic ? 'synthetic construction and legacy validation' : 'engine plus existing recorder finalization',
    events: count, jsonBytes: Buffer.byteLength(raw), eventBytes: record.budget.bytes,
    candidates: api.listColumns(record, {limit: 0}).total, columns: columns.length, warmup, rounds, stats});
  console.log('Measured ' + fixture.id);
}
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'performance.json'), JSON.stringify({
  environment: {node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0].model},
  heapMethod: 'post-operation heapUsed minus pre-operation; transient allocations can be collected inside a trial',
  peakRssKiB: process.resourceUsage().maxRSS, rows
}, null, 2) + '\n');
