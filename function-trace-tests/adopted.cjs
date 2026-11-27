'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createEngine}=require('./engine.cjs'),{verify}=require('./oracle.cjs');
const {manual}=require('../trace-tests/research/tests/fixtures.cjs'),
  {generate}=require('../trace-tests/research/tests/generated.cjs');
const [preceding,out]=process.argv.slice(2);
const source=path.resolve(__dirname,'..');
if(!out)throw Error('Usage: node adopted.cjs QA1 EVIDENCE');
const previous=createEngine(preceding),candidate=createEngine(source);
const examSource=fs.readFileSync(path.join(source,'tests-typed-functions.cjs'),'utf8');
const match=examSource.match(/\bEXAM05=("(?:\\.|[^"\\])*")/);
assert(match,'missing approved EXAM05 template');
const code=JSON.parse(match[1]);
const examFixture=require('../math-reference-data.json').formalCases.find(v=>v.case==='EXAM-05');
assert.equal(require('node:crypto').createHash('sha256').update(code).digest('hex'),examFixture.sourceSha256);
const exam={id:'published/EXAM05',route:'function',code,out:examFixture.stdout,input:examFixture.input};
const skipped=new Set(['function/unsupported-loop','function/unsupported-array']);
const rows=[...manual,...generate(),exam].filter(t=>t.route==='function').map(test=>{
  try{
    const old=previous.disabled(test),r=candidate.function(test);
    assert.deepEqual(r.product,old);
    assert(r.record,'missing Function record');
    verify(old,structuredClone(r.record),test.input);
    if(skipped.has(test.id)){
      assert.equal(old.status,'error');
      return {id:test.id,status:'SKIP',reason:'Unsupported callee loop or array; exact rejection tested, no supported execution'};
    }
    if(test.out!==undefined)assert.equal(old.output,test.out);
    return {id:test.id,status:'PASS',events:r.record.events.length};
  }catch(error){return {id:test.id,status:'FAIL',error:error.message,code:test.code};}
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'adopted.json'),JSON.stringify({counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,first:rows.filter(r=>r.status==='FAIL').slice(0,5)}));
if(counts.FAIL)process.exitCode=1;
