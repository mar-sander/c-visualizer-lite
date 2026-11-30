'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{createEngine}=require('./engine.cjs');
const {SEED,generate}=require('./fixtures.cjs'),{decode}=require('./oracle.cjs');
const trace=require('../function-trace.js');
const out=process.argv[2];
if(!out)throw Error('Usage: node native.cjs EVIDENCE');
const all=generate().filter(t=>t.native);
const distribution=Object.groupBy(all,t=>t.family);
const cases=Object.values(distribution).flatMap((items,index)=>items.slice(0,index<4?32:31));
assert.equal(cases.length,500);
const exec=(cmd,args,seconds)=>spawnSync('/bin/sh',['-c',
  'ulimit -t "$1"; ulimit -v 786432; ulimit -f 32768; shift; exec "$@"','native-function-trace',String(seconds),cmd,...args],
  {encoding:'utf8',timeout:35000,maxBuffer:1048576,env:{...process.env,LC_ALL:'C'}});
const version=exec('gcc',['--version'],3);
if(version.status!==0)throw Error('GCC unavailable');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lite-function-trace-c17-'));
const rows=[];
try{
  const src=path.join(temp,'program.c'),exe=path.join(temp,'reference');
  const casesSource=cases.map((t,i)=>{
    const prepared=t.code.replace(/^#include <(?:stdio|math)\.h>\n/gm,'');
    const probe=t.expected.storage==='int'?'printf("~%d",dst);':'printf("~%.17e",dst);';
    const step=prepared.lastIndexOf('return 0;');
    assert(step>=0);
    return '#define main test_'+i+'\n#define f test_f_'+i+'\n#define g test_g_'+i+'\n'+
      prepared.slice(0,step)+probe+'\n'+prepared.slice(step)+'\n#undef g\n#undef f\n#undef main\n';
  }).join('\n');
  const driver='int main(void){\n'+cases.map((_,i)=>'test_'+i+'();putchar(0);').join('\n')+'\nreturn 0;\n}\n';
  fs.writeFileSync(src,'#include <stdio.h>\n#include <math.h>\n'+casesSource+driver);
  const build=exec('gcc',['-std=c17','-O0','-fno-builtin','-Wall','-Wextra','-Werror=implicit-function-declaration',src,'-lm','-o',exe],25);
  if(build.status!==0)throw Error(build.stderr||String(build.error));
  const run=exec(exe,[],4);
  if(run.status!==0)throw Error(run.stderr||String(run.error));
  const answers=run.stdout.split('\0');
  assert.equal(answers.length,cases.length+1);
  const engine=createEngine(path.join(__dirname,'..'));
  for(const [index,test] of cases.entries()){
    try{
      const cut=answers[index].lastIndexOf('~'),stdout=answers[index].slice(0,cut);
      const observed=Number(answers[index].slice(cut+1)),r=engine.function(test);
      assert.equal(r.product.status,'completed');
      assert.equal(stdout,test.expected.output);assert.equal(r.product.output,stdout);
      assert.equal(observed,test.expected.targetValue);
      const projected=trace.project(trace.parse(JSON.stringify(r.record)),{columns:['main:dst'],limit:100}).rows.at(-1);
      assert.equal(decode(projected.after['main:dst'].value),observed);
      rows.push({id:test.id,status:'PASS',stdout,mainTarget:observed});
    }catch(error){rows.push({id:test.id,status:'FAIL',error:error.message,code:test.code});}
  }
}finally{fs.rmSync(temp,{recursive:true,force:true});}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'native.json'),JSON.stringify({seed:SEED,compiler:version.stdout.split('\n')[0],
  flags:'-std=c17 -O0 -fno-builtin -lm; 768 MiB vmem; 35s wall timeout; bounded CPU/output',counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,first:rows.filter(r=>r.status==='FAIL').slice(0,4)}));
if(counts.FAIL)process.exitCode=1;
