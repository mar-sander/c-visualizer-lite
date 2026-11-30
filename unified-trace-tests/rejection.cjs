'use strict';

const assert = require('node:assert/strict');
const {api, engines, normal, main, program, check, report} = require('./support.cjs');
const {synthetic} = require('./boundaries.cjs');
const {fixtures} = require('./generated.cjs');

const out = process.argv[2];
if(!out) throw Error('Usage: node rejection.cjs EVIDENCE');
const engine = engines();
const rows = [];
const test = (id, fn) => rows.push(check(id, fn));
const reject = fn => assert.throws(fn, TypeError);
const simple = engine.run({code: main('int a=0;\nprintf("  漢😀\\t\\n");')}).record;
const fn = engine.run({route: 'function',
  code: program('int f(int a){return a;}', 'int a;\na=f(7);\nprintf("%d",a);')}).record;
const rawRecords = [simple, fn];
const allowedOptions = new Set(['offset', 'limit']);
const CAP = normal.MAX_DOCUMENT_BYTES;
let triggered = 0;
const accessor = () => { triggered++; throw Error('accessor invocation'); };

const specialObjects = [
  ['null', null], ['boolean', true], ['number', 0], ['string', 'statements'],
  ['array', []], ['date', new Date(0)], ['prototype-data', Object.create({limit: 5})],
  ['symbol-key', {[Symbol('limit')]: 0}], ['hidden-key', Object.defineProperty({}, 'extra', {value: 9})],
  ['options-accessor', Object.defineProperty({}, 'limit', {get: accessor})],
  ['own-__proto__', JSON.parse('{"__proto__":{"polluted":1}}')],
  ['own-constructor', {constructor: 1}], ['own-prototype', {prototype: 1}], ['unknown-key', {anything: 1}]
];
const integers = [null, true, '', '1', {}, [], NaN, Infinity, -Infinity, -0, -1, 0.25, 2 ** 53, 1n, undefined];
for(const record of rawRecords){
  for(const [name, bad] of specialObjects){
    test(record.route + '/page/' + name, () => reject(() => api.listColumns(record, bad)));
    test(record.route + '/project/' + name, () => reject(() => api.projectTrace(record, bad)));
  }
  for(const key of ['offset', 'limit', 'fromSeq', 'toSeq']){
    for(const [index, value] of integers.entries()){
      const method = allowedOptions.has(key) ? 'listColumns' : 'projectTrace';
      const options = {[key]: value};
      test(record.route + '/' + method + '/' + key + '/' + index, () => reject(() => api[method](record, options)));
      if(key === 'limit'){
        test(record.route + '/projectTrace/' + key + '/' + index, () => reject(() => api.projectTrace(record, options)));
      }
    }
  }
  const malformedColumns = [
    null, {}, 'main:a', NaN, [null], ['main:a','main:a'], ['main:a[01]'], ['main:a[1000000]'],
    ['main:a '], ['main:a\n'], ['main:2a'], ['a'], ['main:'], ['main:a:b'], ['main:a.1'],
    ['main:a[-1]'], ['main:a[+1]'], ['main:'+'a'.repeat(526)], ['f#0:a'], ['f#01:a'], ['f#101:a'],
    ['main#1:a'], ['f#1:a[0]'], new Array(65), new Array(1), Object.assign(['main:a'], {unknown: 1}),
    Object.defineProperty(['main:a'], 0, {get: accessor}), Object.assign(['main:a'], {[Symbol()]: true})
  ];
  for(const [index, columns] of malformedColumns.entries()){
    test(record.route + '/bad-columns/' + index, () => reject(() => api.projectTrace(record, {columns})));
  }
  const badOptions = [
    {fromSeq: 0}, {fromSeq: 4502}, {toSeq: 0}, {toSeq: 4502}, {fromSeq: 2, toSeq: 1},
    {limit: 4501}, {table: record.route === 'normal' ? 'calls' : 'loops'}, {table: 'unknown'},
    {table: null}, {table: ['statements']}, {table: new String('statements')}, {table: undefined},
    {columns: undefined}
  ];
  for(const [i, options] of badOptions.entries()){
    test(record.route + '/project/constraint/' + i, () => reject(() => api.projectTrace(record, options)));
  }
  test(record.route + '/page/too-long', () => reject(() => api.listColumns(record, {limit: 257})));
  for(const [i, bad] of [record, structuredClone(record), {...record, events: []}, null, 1, '"record"',
    Object.create(record)].entries()){
    test(record.route + '/unbranded/' + i, () => {
      reject(() => api.parseTrace(bad));
      if(bad === record) return;
      for(const method of ['projectTrace','listColumns','describeTrace']) reject(() => api[method](bad));
    });
  }
  for(const [key, value] of [['schema', 'lite-trace/9'], ['route', 'wrong'], ['runId', 0],
    ['revision', '0'], ['codeGeneration', -1], ['inputGeneration', 2 ** 53], ['events', null],
    ['execution', {}], ['coverage', {complete: true}], ['budget', {...record.budget, bytes: 1}]]){
    test(record.route + '/bad-envelope/' + key, () => reject(() => api.parseTrace(JSON.stringify({...record, [key]: value}))));
    test(record.route + '/missing-envelope/' + key, () => {
      const data = {...record};
      delete data[key];
      reject(() => api.parseTrace(JSON.stringify(data)));
    });
  }
  const json = JSON.stringify(record);
  for(const key of ['__proto__', 'constructor', 'prototype', 'unknown']){
    test(record.route + '/top-key/' + key, () => reject(() => api.parseTrace(json.replace('{', '{"'+key+'":{},'))));
    test(record.route + '/event-key/' + key, () => reject(() =>
      api.parseTrace(json.replace('"events":[{','"events":[{"'+key+'":{},'))));
  }
  test(record.route + '/excess-depth', () => {
    const text = json.replace('"execution":{', '"execution":{"bad":'+'['.repeat(80)+'0'+']'.repeat(80)+',');
    reject(() => api.parseTrace(text));
  });
  test(record.route + '/excess-nodes', () => {
    const text = json.replace('"events":[', '"events":['+'null,'.repeat(180001));
    reject(() => api.parseTrace(text));
  });
  const utf = synthetic(record.route, 3, 'Å𠮷😀');
  const utfText = JSON.stringify(utf);
  for(const shift of [-1, 0, 1]){
    for(const [label, original] of [['ascii', JSON.stringify(synthetic(record.route, 3))], ['utf8', utfText]]){
      test(record.route + '/document-cap/' + label + '/' + shift, () => {
        const text = original + ' '.repeat(CAP - Buffer.byteLength(original) + shift);
        assert.equal(Buffer.byteLength(text), CAP + shift);
        if(shift > 0) reject(() => api.parseTrace(text));
        else assert.equal(api.parseTrace(text).route, record.route);
        return {bytes: Buffer.byteLength(text), codeUnits: text.length};
      });
    }
  }
  test(record.route + '/schema-dispatch-reordered-escaped-key', () => {
    const {schema, ...rest} = record;
    const jsonText = JSON.stringify({...rest, schema}).replace('"schema"', '"\\u0073chema"');
    assert.deepEqual(api.parseTrace(jsonText), record);
  });
}

for(const [id, input] of ['','null','[]','true','{}','{"schema":','{"schema":null}','{"schema":1}',
  '{schema:"lite-trace/1"}','{\u0000}','{} trailing','{"schema":"lite-trace/1",}','{"schema":["lite-trace/1"]}'].entries()){
  test('broken-json/' + id, () => assert.throws(() => api.parseTrace(input)));
}

const families = new Set();
for(const fixture of fixtures()){
  const family = fixture.route + '/' + fixture.family;
  if(families.has(family)) continue;
  families.add(family);
  const {record} = engine.run(fixture);
  const fields = [
    ['sequence', events => {events[0].seq = 0;}],
    ['event-kind', events => {events[0].kind = 'extern';}],
    ['source-line', events => {events[0].line = -1;}],
    ['forbidden-nested-key', events => {Object.defineProperty(events[0], '__proto__', {value: {}, enumerable: true});}],
    ['unknown-write', events => {const e = events.find(item => item.writes?.length); e.writes[0].type = 'long';}],
    ['uncommitted-write', events => {const e = events.find(item => item.writes?.length); e.writes[0].before = {state: 'value', value: 57};}],
    [fixture.route === 'normal' ? 'flow-origin' : 'scope', events => {
      if(fixture.route === 'normal') events[0].originalStep = 9007199254740992;
      else events[0].scopeId = 'f#0';
    }]
  ];
  for(const [kind, mutate] of fields){
    test(family + '/' + kind, () => {
      const changed = structuredClone(record);
      mutate(changed.events);
      changed.budget.bytes = changed.events.reduce((sum, e) => sum + Buffer.byteLength(JSON.stringify(e)), 0);
      reject(() => api.parseTrace(JSON.stringify(changed)));
    });
  }
}
test('option-getters-and-prototype-untouched', () => {
  assert.equal(triggered, 0);
  assert.equal({}.polluted, undefined);
});

report(out, 'rejection.json', rows, {mutationFamilies: [...families], maxDocumentBytes: CAP});
