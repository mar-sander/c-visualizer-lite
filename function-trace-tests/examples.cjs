'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createEngine,program}=require('./engine.cjs');
const t=require('../function-trace.js');
const out=process.argv[2];
if(!out)throw Error('Usage: node examples.cjs EVIDENCE');
const engine=createEngine(path.resolve(__dirname,'..'));
const model=program('double f(int x){double z=x+0.5;return z;}',
  'int x=11,y=7;\ndouble src=3.75;\ny=f(src);\nx=f(y);\nprintf("%d|%d\\n",x,y);');
const staged=program('int f(int a,int b){int x=a+b;return x;}',
  'int a,b,x;\nprintf("first: ");\nscanf("%d",&a);\nprintf("second:\\t");\nscanf("%d",&b);\nx=f(a,b);\nprintf("%d",x);');
const terminal=program('double f(double p){return p;}',
  'int x=7;\ndouble d=9007199254740992.0;\nx=f(d);\nprintf("NOT REACHED");');
const cases=[
  {id:'completed-scope-lifetime',code:model,out:'3|3\n'},
  {id:'waiting-second-input',code:staged,input:'\n +4 ',out:'first: second:\t'},
  {id:'completed-input-revision',code:staged,input:'\n +4 \n4',out:'first: second:\t8',revision:1},
  {id:'invalid-input-revision',code:staged,input:'\n +4 \nbad',out:'first: second:\t',revision:2},
  {id:'cut-before-callee-entry',code:model,limits:{events:4},out:'3|3\n'},
  {id:'terminal-after-return',code:terminal,out:''}
];
const write=(file,content)=>fs.writeFileSync(path.join(out,file),JSON.stringify(content,null,2)+'\n');
fs.mkdirSync(out,{recursive:true});
for(const [i,test] of cases.entries()){
  const {record,product}=engine.function(test,test.limits,undefined,{runId:i+1,revision:test.revision||0,
    codeGeneration:0,inputGeneration:test.revision||0});
  const doc=t.parse(JSON.stringify(record));
  assert.equal(product.output,test.out);
  const columns=['main:x','main:y','main:a','f#1:x','f#1:z','f#2:z'];
  write(test.id+'.record.json',doc);
  write(test.id+'.statements.json',t.project(doc,{table:'statements',columns}));
  write(test.id+'.calls.json',t.project(doc,{table:'calls',columns}));
  fs.writeFileSync(path.join(out,test.id+'.c'),test.code);
  if(test.input)fs.writeFileSync(path.join(out,test.id+'.input.txt'),test.input);
}
write('examples-index.json',cases.map(({id,input,out,revision,limits})=>({id,input,out,revision,limits})));
console.log(JSON.stringify({fixtures:cases.length}));
