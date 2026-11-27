'use strict';
// Only internally authored fixtures marked native. No source path or C source argument.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {manual}=require('./research/tests/fixtures.cjs'),{generate}=require('./research/tests/generated.cjs');
const {createEngine}=require('./engine.cjs');
const [baseline,destination]=process.argv.slice(2);
if(!destination) throw Error('Usage: node native-reference.cjs BASELINE EVIDENCE');
const inventory=[...manual,...generate()].filter(test=>test.native);
const trusted=inventory.filter(test=>test.route!=='function');
const excluded=inventory.filter(test=>test.route==='function');
const environment={...process.env,LC_ALL:'C'};
const timeout=25000,maxBuffer=1024*1024;
const version=spawnSync('gcc',['--version'],{encoding:'utf8',timeout:3000,maxBuffer,env:environment});
let results=[];
if(version.status!==0) results=trusted.map(test=>({id:test.id,status:'SKIP',reason:'GCC unavailable'}));
else {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lite-trace-native-'));
  try {
    const engine=createEngine(baseline), candidate=createEngine(path.resolve(__dirname,'..'));
    const core=require('../trace-core.js'), recorder=require('../trace-recorder.js');
    const source=path.join(temp,'references.c');
    const target=path.join(temp,'reference');
    const programs=trusted.map((test,index)=>{
      const body=test.code.replace(/^\s*#include\s*<(?:stdio|math)\.h>[^\n]*\n/gm,'');
      return '#define main case_'+index+'\n#define f helper_'+index+'\n'+body+'\n#undef f\n#undef main\n';
    });
    // NUL delimiters preserve empty stdout, whitespace and final newlines.
    const wrapper='int main(void){\n'+trusted.map((_,i)=>'case_'+i+'(); putchar(0);').join('\n')+'\nreturn 0;\n}';
    fs.writeFileSync(source,'#include <stdio.h>\n#include <math.h>\n'+programs.join('\n')+wrapper);
    const bounded=(command,args,seconds)=>spawnSync('/bin/sh',['-c',
      'ulimit -t "$1"; ulimit -f 32768; ulimit -v 786432; shift; exec "$@"',
      'trace-native',String(seconds),command,...args],{encoding:'utf8',env:environment,timeout,maxBuffer});
    const compile=bounded('gcc',['-std=c17','-O0','-fno-builtin','-Wall','-Wextra','-Werror=implicit-function-declaration',source,'-lm','-o',target],20);
    if(compile.status!==0||compile.error) throw Error('GCC: '+(compile.stderr||compile.error));
    const run=bounded(target,[],3);
    if(run.status!==0||run.error) throw Error('Reference run: '+(run.stderr||run.error));
    const rows=run.stdout.split('\0');
    assert.equal(rows.length,trusted.length+1);
    results=trusted.map((test,i)=>{
      const expected=test.out, baselineStdout=engine.run(test).result.output, nativeStdout=rows[i];
      const {log}=candidate.run(test,recorder.create({runId:i+1,revision:0,codeGeneration:0,inputGeneration:0}));
      const recordedStdout=core.project(log).rows.filter(event=>event.kind==='printf').map(event=>event.stdout).join('');
      return {id:test.id,status:[baselineStdout,nativeStdout,recordedStdout].every(value=>value===expected)?'PASS':'FAIL',
        expected,baselineStdout,nativeStdout,recordedStdout};
    });
  } finally {fs.rmSync(temp,{recursive:true,force:true});}
}
results.push(...excluded.map(({id})=>({id,status:'SKIP',reason:'Function TRACE excluded'})));
const report={compiler:version.stdout?.split('\n')[0]||null,options:'-std=c17 -O0 -fno-builtin -lm; 768 MiB vmem; 20s compile CPU; 3s run CPU; 25s per task wall timeout; 1 MiB output',
  counts:Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,results.filter(r=>r.status===s).length])),results};
fs.mkdirSync(destination,{recursive:true});
fs.writeFileSync(path.join(destination,'native-reference.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report.counts));
if(report.counts.FAIL) process.exitCode=1;
