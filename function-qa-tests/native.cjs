'use strict';
// Only authored generated fixtures marked native are ever compiled.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {createEngine}=require('./engine.cjs'),{generate,SEED}=require('./generated.cjs');
const [base,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node native.cjs BASELINE EVIDENCE');
const tests=generate().filter(c=>c.native);
const env={...process.env,LC_ALL:'C'};
const version=spawnSync('gcc',['--version'],{encoding:'utf8',timeout:4000,maxBuffer:1024*1024,env});
let rows=[];
if(version.status!==0){
  rows=tests.map(({id})=>({id,status:'SKIP',reason:'GCC unavailable'}));
}else{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'funcqa-native-'));
  try{
    const file=path.join(temp,'reference.c'),binary=path.join(temp,'reference');
    const units=tests.map(({code},index)=>'#define main main_'+index+'\n#define f helper_'+index+'\n'+
      code.replace(/^#include\s+<(?:stdio|math)\.h>\r?\n/gm,'')+'\n#undef f\n#undef main\n');
    const wrapper='int main(void){\n'+tests.map((_,i)=>'main_'+i+'(); putchar(0);').join('\n')+'\nreturn 0;\n}';
    fs.writeFileSync(file,'#include <stdio.h>\n#include <math.h>\n'+units.join('\n')+wrapper);
    const bounded=(cmd,args,cpu)=>spawnSync('/bin/sh',['-c',
      'ulimit -t "$1"; ulimit -f 32768; ulimit -v 786432; shift; exec "$@"',
      'funcqa-native',String(cpu),cmd,...args],{encoding:'utf8',env,timeout:25000,maxBuffer:1024*1024});
    const compile=bounded('gcc',['-std=c17','-O0','-fno-builtin','-Werror=implicit-function-declaration',file,'-lm','-o',binary],20);
    if(compile.status!==0||compile.error) throw Error('GCC compilation failed: '+(compile.stderr||compile.error));
    const run=bounded(binary,[],3);
    if(run.status!==0||run.error) throw Error('GCC output failed: '+(run.stderr||run.error));
    const stdout=run.stdout.split('\0');
    assert.equal(stdout.length,tests.length+1);
    const baseline=createEngine(base), product=createEngine(path.resolve(__dirname,'..'));
    rows=tests.map((test,i)=>{
      const before=baseline.run(test.code),after=product.run(test.code);
      const raw=stdout[i],expected=test.answer;
      const status=[raw,before.result.output,after.result.output].every(value=>value===expected) &&
        before.result.ok && after.result.ok ? 'PASS':'FAIL';
      return {id:test.id,status,gcc:raw,expected,baseline:before.result.output,candidate:after.result.output};
    });
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(row=>row.status===s).length]));
const report={seed:SEED,compiler:version.stdout?.split('\n')[0]||null,
  options:'-std=c17 -O0 -fno-builtin -lm; 768 MiB vmem, 20/3s CPU, 25s wall, 1 MiB stdout',
  counts,rows};
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'native-reference.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(counts));
if(counts.FAIL) process.exitCode=1;
