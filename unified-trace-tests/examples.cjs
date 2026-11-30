'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {api, engines} = require('./support.cjs');
const {fixtures} = require('./boundaries.cjs');
const out = process.argv[2];
if(!out) throw Error('Usage: node examples.cjs DIRECTORY');
const engine = engines();
const requests = [
  {id:'sum', table:'statements', columns:['main:s','main:i'], fromSeq:7, toSeq:15},
  {id:'sum', table:'loops', columns:['main:s','main:i'], limit:6},
  {id:'nested', table:'loops', columns:['main:s','main:i','main:j']},
  {id:'arrays', table:'statements', columns:['main:a[0]','main:a[99]','main:a[100]','main:b[0]','main:c[0]']},
  {id:'same-locals', table:'statements', columns:['main:x','f#1:x','f#2:x']},
  {id:'same-locals', table:'calls', columns:['main:x','f#1:p','f#1:x','f#2:p','f#2:x']},
  {id:'arg-and-return-conversion', table:'calls', columns:['main:y','f#1:x'], fromSeq:2, toSeq:2},
  {id:'function-wait', table:'statements', columns:['main:x','main:y']},
  {id:'function-resume', table:'statements', columns:['main:x','main:y'], revision:1},
  {id:'call-planned-only', table:'calls', columns:['main:x','main:y','f#1:x']},
  {id:'return-stored-fails', table:'calls', columns:['main:x','f#1:p']},
  {id:'normal-cut', table:'loops', columns:['main:i','main:j','main:s']},
  {id:'callee-negative-zero', table:'statements', columns:['main:x','f#1:p','f#1:x']}
];
const seen = new Set(), index = [];
fs.mkdirSync(out, {recursive:true});
function save(name, value){
  fs.writeFileSync(path.join(out, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2)+'\n');
}
for(const {id, revision = 0, ...options} of requests){
  const fixture = fixtures.find(item => item.id === id);
  const family = id === 'function-wait' || id === 'function-resume' ? 'progressive' : id;
  const {record} = engine.run(fixture, {runId: 1+fixtures.findIndex(item => item.id === (family === 'progressive'
    ? 'function-wait' : family)), revision, codeGeneration: 0, inputGeneration: revision});
  const recordFile = id+'.record.json', tableFile = id+'.'+options.table+'.table.json';
  if(!seen.has(id)){
    save(id+'.c', fixture.code+'\n');
    if(fixture.input !== undefined) save(id+'.input.txt', fixture.input);
    save(recordFile, record);
    save(id+'.columns.json', api.listColumns(record));
    seen.add(id);
  }
  save(tableFile, api.projectTrace(record, options));
  index.push({source: id+'.c', input: fixture.input === undefined ? null : id+'.input.txt',
    record: recordFile, options, projection: tableFile});
}
save('INDEX.json', index);
console.log(JSON.stringify({records: seen.size, requestOutputPairs: index.length}));
