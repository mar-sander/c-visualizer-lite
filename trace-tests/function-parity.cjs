'use strict';
// Compatibility-only expectations for the fixed Function Assist core.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {createEngine,fnMain}=require('./engine.cjs');
const {create}=require('../trace-recorder.js');
const [base,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node trace-tests/function-parity.cjs BASELINE EVIDENCE');
const root=path.resolve(__dirname,'..');
const baseline=createEngine(base), product=createEngine(root);
assert(fs.readFileSync(path.join(root,'function-execution-core.js')).equals(fs.readFileSync(path.join(base,'function-execution-core.js'))));
const vars=Array.from({length:128},(_,i)=>'v'+i+'='+i).join(',');
const assignments=Array.from({length:340},(_,i)=>'v0='+(i+1)+';').join('\n');
const prints=Array(64).fill('printf("'+('%64d'.repeat(16))+'",'+Array(16).fill(0).join(',')+');').join('\n');
const cases=[
  {id:'call-limit',code:fnMain('int f(int x){return x+1;}','int x=0;\n'+Array(101).fill('x=f(x);').join('\n')),
    expected:'CALL_LIMIT',check:result=>({calls:result.metrics.calls})},
  {id:'snapshot-terminal-uncommitted-value',code:fnMain('int f(int x){return x;}','int '+vars+';\n'+assignments+'\nv0=f(v0);'),
    expected:'RECORD_LIMIT',check:result=>{
      const a=result.steps.at(-2).scopesAtStep[0].variables.find(x=>x.name==='v0').value;
      const b=result.variables.find(x=>x.name==='v0').value;
      assert.deepEqual([a,b],[326,326]);
      return {lastCommitted:a,productFinal:b};
    }},
  {id:'output-terminal-uncommitted-value',code:fnMain('int f(void){return 1;}','int x;\nx=f();\n'+prints),
    expected:'RECORD_LIMIT',check:result=>{
      const a=result.steps.at(-2).outputAtStep.length,b=result.output.length;
      assert.deepEqual([a,b],[63488,63488]);
      assert.equal(result.output,result.steps.at(-2).outputAtStep);
      return {lastCommittedCharacters:a,productFinalCharacters:b};
    }},
  {id:'input-wait-function-route',code:fnMain('int f(int x){return x;}','int x,y;\nscanf("%d",&x);\ny=f(x);'),
    expected:null,check:result=>{assert.equal(result.status,'waiting-input');return {inputRequest:result.inputRequest};}}
];
const rows=[];
for(const [i,c] of cases.entries()){
  try{
    const test={code:c.code,route:'function'};
    const before=baseline.run(test).result;
    const after=product.run(test,create({runId:i+1,revision:0,codeGeneration:0,inputGeneration:0}));
    assert.equal(after.log,undefined);
    assert.equal(JSON.stringify(after.result),JSON.stringify(before));
    assert.equal(after.result.diagnostics[0]?.code||null,c.expected);
    rows.push({id:c.id,status:'PASS',outcome:c.check(after.result),code:c.code});
  }catch(error){
    rows.push({id:c.id,status:'FAIL',error:error.stack});
  }
}
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'function-parity.json'),JSON.stringify(rows,null,2)+'\n');
console.log(rows.map(({code,...row})=>row));
if(rows.some(row=>row.status==='FAIL')) process.exitCode=1;
