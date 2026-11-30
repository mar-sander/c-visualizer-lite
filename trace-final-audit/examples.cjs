'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {api,engines,main,program}=require('../unified-trace-tests/support.cjs');
const out=process.argv[2];
if(!out)throw Error('Usage: node examples.cjs EVIDENCE');
const makeWhile=condition=>main('int i=0;\nwhile('+condition+'){\ni++;\n}\nprintf("%d",i);');
const requests=[
  {id:'compressed-flow',code:makeWhile('i<18'),
    options:{table:'statements',columns:['main:i'],fromSeq:12,toSeq:33}},
  {id:'scope-100',route:'function',code:program('int f(int x){int y=x+1;return y;}',
    'int x=0;\n'+'x=f(x);\n'.repeat(100)),
    options:{table:'calls',columns:['main:x','f#100:x','f#100:y'],fromSeq:496,limit:5}},
  {id:'stop-and-cutoff',code:makeWhile('i>=0'),limits:{events:6},
    options:{table:'loops',columns:['main:i','main:unknown'],limit:1}}
];
const engine=engines(), index=[];
fs.mkdirSync(out,{recursive:true});
const save=(name,data)=>fs.writeFileSync(path.join(out,name),
  typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
for(const request of requests){
  const {id,options,code}=request;
  const {record}=engine.run(request);
  const table=api.projectTrace(record,options);
  if(id==='compressed-flow')assert(table.data.rows.some(r=>r.flow.state==='omitted-from-flow'));
  if(id==='scope-100'){
    assert.deepEqual(table.data.rows.map(r=>r.id),[100]);
    assert.equal(table.data.rows[0].final['f#100:y'].value,100);
  }
  if(id==='stop-and-cutoff'){
    assert.equal(table.execution.state,'safety-stop');
    assert.equal(table.coverage.complete,false);
    assert.equal(table.range.truncated,false);
  }
  const recordFile=id+'.record.json', projection=id+'.table.json', source=id+'.c';
  save(source,code+'\n');
  save(recordFile,record);
  save(projection,table);
  save(id+'.columns.json',api.listColumns(record,{limit:256}));
  index.push({source,record:recordFile,options,projection,...(request.limits?{traceTestLimits:request.limits}:{})});
}
save('INDEX.json',index);
console.log(JSON.stringify({pairs:index.length}));
