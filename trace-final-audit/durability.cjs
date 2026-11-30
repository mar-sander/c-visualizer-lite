'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {setImmediate: tick} = require('node:timers/promises');
const {api, normal, recorder, root, main, program} = require('../unified-trace-tests/support.cjs');
const {createEngine: createFunction} = require('../function-trace-tests/engine.cjs');
const {createEngine: createNormal} = require('../trace-tests/engine.cjs');

const out = process.argv[2];
if(!out || !global.gc) throw Error('Usage: node --expose-gc durability.cjs EVIDENCE');
const candidate = createFunction(root), normalEngine = createNormal(root);
const fnCode = program('int f(int a,int b){int x=a+b;return x;}',
  'int a,b,x;\nprintf("A ");\nscanf("%d",&a);\nprintf("B ");\nscanf("%d",&b);\nx=f(a,b);\nprintf("%d",x);');
const normalCode = main('int a,b,x;\nscanf("%d",&a);\nscanf("%d",&b);\nx=a+b;\nprintf("%d",x);');
const captureFunction = candidate.api.createSession();
const cutFunction = candidate.api.createSession({limits: {scopes: 0}});
const faultFunction = candidate.api.createSession({factory: () => ({event(){throw Error('test-only event fault');}})});
const captureNormal = recorder.createSession();
const refs = [], samples = [], retained = new Map();
const CYCLES = 260;
let normalPublications = 0, functionPublications = 0, projections = 0, candidates = 0, errors = 0, truncated = 0, faults = 0;

function sample(index){
  const memory = process.memoryUsage();
  return {index, tracked: refs.length, reachable: refs.filter(ref => ref.deref() !== undefined).length,
    heapBytes: memory.heapUsed, rssBytes: memory.rss, peakRssKiB: process.resourceUsage().maxRSS};
}

function fnRun(session, attempt, action, input){
  const stage = session.begin(action, attempt, attempt.operationToken);
  const {record, product} = candidate.attached({code: fnCode, input}, stage.observer);
  stage.publish(record);
  assert.strictEqual(session.read(attempt), record);
  if(!record){
    faults++;
    return null;
  }
  functionPublications++;
  refs.push(new WeakRef(record));
  return {record, product, stage};
}

function cycle(i){
  const session = i % 4 === 0 ? cutFunction : captureFunction;
  const attempt = {runId: i, editGeneration: i, inputGeneration: i * 3, operationToken: 1, cancelled: false};
  const a = fnRun(session, attempt, 'run', '');
  assert.equal(a.record.revision, 0);
  session.clear(true);
  attempt.inputGeneration++;
  attempt.operationToken++;
  const b = fnRun(session, attempt, 'input', String((i % 17)-8));
  assert.equal(b.record.revision, 1);
  a.stage.publish(a.record);
  assert.strictEqual(session.read(attempt), b.record);
  session.clear(true);
  attempt.inputGeneration++;
  attempt.operationToken++;
  const left = (i % 17) - 8, right = i % 23;
  const c = fnRun(session, attempt, 'input', left+'\n'+(i % 5 ? right : 'bad'));
  assert.equal(c.record.revision, 2);
  assert.equal(c.record.runId, i);
  if(!c.record.coverage.complete) truncated++;
  if(c.product.status === 'error') errors++;
  else assert.equal(c.product.output, 'A B '+(left+right));

  const record = api.parseTrace(JSON.stringify(c.record));
  assert.equal(api.describeTrace(record).identity.inputGeneration, i*3+2);
  refs.push(new WeakRef(record));
  if(i % 13 === 0)retained.set(i, record);
  for(const [retiredRun, prior] of retained){
    assert.equal(api.describeTrace(prior).identity.runId, retiredRun);
    assert.notStrictEqual(prior, api.getCurrentTrace());
  }
  for(let j = 0; j < 5; j++){
    const page = api.listColumns(record, {offset: j, limit: 2});
    const data = api.projectTrace(record, {table: j%2 ? 'calls' : 'statements',
      columns: ['main:x', 'f#1:x'], limit: j}).data;
    assert(Object.isFrozen(data.rows) && Object.isFrozen(page.columns));
    projections++;
    candidates++;
  }
  attempt.cancelled = true;
  session.clear();
  c.stage.publish(c.record);
  assert.equal(session.read(attempt), null);

  const hostAttempt = {runId: i, editGeneration: i, inputGeneration: i};
  const probe = captureNormal.begin('run', hostAttempt);
  const result = normalEngine.run({code: normalCode, input: '4\n6'}, probe.recorder);
  probe.publish(result.log);
  const active = captureNormal.read(hostAttempt);
  assert(normal.isRecord(active));
  assert.equal(result.result.output, '10');
  assert.equal(api.projectTrace(active, {columns:['main:x'], fromSeq: active.events.length}).data.rows[0].after['main:x'].value, 10);
  captureNormal.clear();
  assert.equal(captureNormal.read(hostAttempt), null);
  normalPublications++;
  projections++;
  refs.push(new WeakRef(active));
  if(i % 6 === 0){
    const faulty = {...attempt, cancelled: false, operationToken: 1};
    assert.equal(fnRun(faultFunction, faulty, 'run', '4\n6'), null);
    faultFunction.clear();
  }
}

(async () => {
  global.gc();
  samples.push(sample(0));
  for(let i = 1; i <= CYCLES; i++){
    cycle(i);
    if(i % 20){
      continue;
    }
    await tick();
    global.gc();
    await tick();
    global.gc();
    samples.push(sample(i));
  }
  const pinned = sample(CYCLES);
  assert.equal(pinned.reachable, retained.size);
  const pinnedCount = retained.size;
  retained.clear();
  for(let attempt = 0; attempt < 4; attempt++){
    await tick();
    global.gc();
  }
  const final = sample(CYCLES+1);
  assert.equal(final.reachable, 0);
  const evidence = {cycles: CYCLES, pinnedCount, pinned, normalPublications, functionPublications, projections, columnPages: candidates,
    errors, truncated, faults, samples, final};
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'durability-final.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence));
})().catch(error => {console.error(error); process.exitCode = 1;});
