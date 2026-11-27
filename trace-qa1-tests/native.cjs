'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawnSync}=require('node:child_process'),{createEngine}=require('../trace-tests/engine.cjs');
const {SEED,generate}=require('./generated.cjs');
const core=require('../trace-core.js'),recorder=require('../trace-recorder.js');
const destination=process.argv[2];
if(!destination) throw Error('Usage: node native.cjs EVIDENCE');
const cases=generate().filter(test=>test.native);
const runBounded=(command,args,seconds)=>spawnSync('/bin/sh',['-c',
  'ulimit -t "$1"; ulimit -v 786432; ulimit -f 32768; shift; exec "$@"','qa1-native',String(seconds),command,...args],{
    encoding:'utf8',timeout:30000,maxBuffer:1024*1024,env:{...process.env,LC_ALL:'C'}
});
const compiler=runBounded('gcc',['--version'],3);
if(compiler.status!==0) throw Error('GCC unavailable');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'trace-qa1-c17-'));
let rows;
try{
  const program=path.join(temp,'fixture.c');
  const executable=path.join(temp,'fixture');
  const functions=cases.map((test,i)=>{
    const marker=test.native.map(item=>item.type==='double'?'%.17e':'%d').join(',');
    const names=test.native.map(item=>item.name).join(',');
    const source=test.code.replace(/^#include <stdio\.h>\n/,'');
    const probe='printf("|'+marker+'",'+names+');\n';
    const end=source.lastIndexOf('\nreturn 0;\n}');
    assert(end>=0);
    return '#define main case_'+i+'\n#define f helper_'+i+'\n'+source.slice(0,end)+'\n'+probe+source.slice(end)+
      '\n#undef f\n#undef main\n';
  });
  fs.writeFileSync(program,'#include <stdio.h>\n'+functions.join('\n')+'\nint main(void){\n'+
    cases.map((_,i)=>'case_'+i+'();putchar(0);').join('\n')+'\nreturn 0;\n}\n');
  const build=runBounded('gcc',['-std=c17','-O0','-fno-builtin','-Wall','-Wextra','-Werror=implicit-function-declaration',program,'-o',executable],24);
  if(build.status!==0) throw Error(build.stderr||String(build.error));
  const native=runBounded(executable,[],3);
  if(native.status!==0) throw Error(native.stderr||String(native.error));
  const chunks=native.stdout.split('\0');
  assert.equal(chunks.length,cases.length+1);
  const engine=createEngine(path.resolve(__dirname,'..'));
  rows=cases.map((test,i)=>{
    try{
      const cut=chunks[i].lastIndexOf('|');
      const stdout=chunks[i].slice(0,cut);
      const values=chunks[i].slice(cut+1).split(',').map(Number);
      const {result,log}=engine.run(test,recorder.create({runId:i+1,revision:0,codeGeneration:0,inputGeneration:0}));
      const fields=test.native.map(x=>x.name);
      let observed;
      if(test.route==='function'){
        assert.equal(result.status,'completed');
        observed=fields.map(name=>result.variables.find(v=>v.name===name).value);
      }else{
        assert.equal(log.execution.state,'completed');
        const columns=fields.map(name=>'main:'+name);
        const projected=core.project(log,{columns}).rows.at(-1).after;
        observed=columns.map(id=>projected[id].value);
      }
      assert.equal(stdout,test.output);
      assert.equal(result.output,stdout);
      assert.deepEqual(values,test.native.map(x=>x.value));
      assert.deepEqual(observed,values);
      return {id:test.id,route:test.route||'normal',status:'PASS',stdout,values};
    }catch(error){return {id:test.id,status:'FAIL',diagnostic:error.message,code:test.code};}
  });
}finally{fs.rmSync(temp,{recursive:true,force:true});}
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(destination,{recursive:true});
fs.writeFileSync(path.join(destination,'native.json'),JSON.stringify({seed:SEED,compiler:compiler.stdout.split('\n')[0],counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,firstFailures:rows.filter(r=>r.status==='FAIL').slice(0,4)}));
if(counts.FAIL) process.exitCode=1;
