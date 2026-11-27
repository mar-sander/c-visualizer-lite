'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createEngine}=require('./engine.cjs'),{verify,decode}=require('./oracle.cjs'),{SEED,generate}=require('./fixtures.cjs');
const [baseline,out]=process.argv.slice(2),root=path.resolve(__dirname,'..');
if(!out)throw Error('Usage: node generated.cjs QA1 EVIDENCE');
const prior=createEngine(baseline),candidate=createEngine(root);
let checks=0;
const rows=generate().map((test,index)=>{
  try{
    const old=prior.disabled(test);
    const off=candidate.disabled(test);
    const {product,record}=candidate.function(test,undefined,undefined,{runId:index+1,revision:0,codeGeneration:0,inputGeneration:0});
    assert.deepEqual(off,old);assert.deepEqual(product,old);
    assert(record,'missing record');
    assert(record.coverage.complete);
    const result=verify(old,structuredClone(record),test.input);
    checks+=result.checks;
    const {expected}=test;
    assert.equal(product.status,expected.status);
    assert.equal(product.output,expected.output);
    assert.equal(result.calls.length,expected.calls);
    for(const row of result.calls){
      assert.deepEqual(row.bindings.map(b=>decode(b.bound[1])),expected.bindings);
      assert.equal(decode(row.returning.converted[1]),expected.returnValue);
      assert.equal(decode(row.returning.source[1]),expected.returnSource);
      assert.equal(row.returning.expression,expected.retExpression);
      assert.equal(decode(row.final[row.scopeId+':'+expected.localName].value),expected.localValue);
      assert.equal(decode(row.restore.write.after.value),expected.targetValue);
    }
    if(expected.branch!==null)assert.equal(result.doc.events.find(e=>e.kind==='branch-decision').decision.result,expected.branch);
    return {id:test.id,status:'PASS',events:result.doc.events.length};
  }catch(error){return {id:test.id,status:'FAIL',message:error.message,code:test.code,input:test.input};}
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'generated.json'),JSON.stringify({seed:SEED,checks,counts,rows},null,2)+'\n');
console.log(JSON.stringify({seed:SEED,counts,checks,first:rows.filter(r=>r.status==='FAIL').slice(0,7)},null,2));
if(counts.FAIL)process.exitCode=1;
