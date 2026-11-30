'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const api = require('../trace-projection.js');
const normal = require('../trace-core.js');
const functions = require('../function-trace.js');
const recorder = require('../trace-recorder.js');
const {createEngine: createNormal, main} = require('../trace-tests/engine.cjs');
const {createEngine: createFunction, program} = require('../function-trace-tests/engine.cjs');

function engines(directory = root){
  const standard = createNormal(directory);
  const assist = createFunction(directory);
  return {
    run(test, identity = {runId: 1, revision: 0, codeGeneration: 0, inputGeneration: 0}){
      if(test.route === 'function'){
        const {product, record} = assist.function(test, test.limits, undefined, identity);
        assert(record, 'Function Assist failed to produce a record');
        return {product, record: functions.parse(JSON.stringify(record))};
      }
      const {result, log} = standard.run(test, recorder.create(identity, {...normal.LIMITS, ...test.limits}));
      assert(log, 'Normal analysis failed to produce a record');
      return {product: structuredClone(result), record: normal.parse(JSON.stringify(log))};
    },
    disabled(test){
      return test.route === 'function' ? assist.disabled(test) : structuredClone(standard.run(test).result);
    }
  };
}

function compare(record, options){
  const reader = record.route === 'normal' ? normal : functions;
  const unified = api.projectTrace(record, options);
  assert.deepEqual(unified.data, reader.project(record, options));
  assert.strictEqual(unified.range, unified.data.range);
  assert.strictEqual(unified.execution, record.execution);
  assert.strictEqual(unified.coverage, record.coverage);
  assert.deepEqual(unified.identity, api.describeTrace(record).identity);
  return unified;
}

function report(dir, filename, rows, metadata = {}){
  const counts = Object.fromEntries(['PASS', 'FAIL', 'SKIP'].map(status =>
    [status, rows.filter(row => row.status === status).length]));
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, filename), JSON.stringify({...metadata, counts, rows}, null, 2) + '\n');
  console.log(JSON.stringify({filename, counts, firstFailures: rows.filter(row => row.status === 'FAIL').slice(0, 3)}));
  if(counts.FAIL) process.exitCode = 1;
}

function check(id, fn, details = {}){
  try{
    return {id, ...details, ...fn(), status: 'PASS'};
  }catch(error){
    return {id, ...details, status: 'FAIL', reason: error.stack};
  }
}

const decode = value => value?.$traceNumber === '-0' ? -0 : value;
module.exports = {api, normal, functions, recorder, root, main, program, engines, compare, report, check, decode};
