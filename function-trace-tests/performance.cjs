'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const {createEngine,program,main}=require('./engine.cjs');
const {createEngine:createNormal}=require('../trace-tests/engine.cjs');
const {originals}=require('../function-qa-tests/research-cases.cjs');
const current=path.resolve(__dirname,'..');
const unit='int f(int p){int x=p+1;return x;}';
const locals=Array.from({length:92},(_,i)=>'int n'+i+'='+i+';').join('\n');
const workloads={
  short:{code:program(unit,'int x=0;\nx=f(x);\nprintf("%d",x);')},
  hundred:{code:program(unit,'int x=0;\n'+'x=f(x);\n'.repeat(100)+'printf("%d",x);')},
  manyLocals:{code:program('int f(int p){'+locals+'\nreturn n91+p;}','int x=0;\n'+'x=f(x);\n'.repeat(8)+'printf("%d",x);')},
  stagedInput:{code:program('int f(int a,int b){return a+b;}',
    'int a,b,x;\nprintf("A ");\nscanf("%d",&a);\nprintf("B ");\nscanf("%d",&b);\nx=f(a,b);\nprintf("%d",x);'),inputs:['','2','2\n4']},
  longStdout:{code:program(unit,'int x=0;\nx=f(x);\n'+('printf("'+('X'.repeat(1000))+'");\n').repeat(30))},
  realStop:originals.find(c=>c.id==='snapshot-terminal-uncommitted-value'),
  outputStop:originals.find(c=>c.id==='output-terminal-uncommitted-value'),
  traceCut:{code:program('int f(void){int x=0;'+'x=x;'.repeat(59)+'return x;}',
    'int x=0;\n'+'x=f();\n'.repeat(73))},
  while500:{normal:true,code:main('int i=0;\nwhile(i<500){\ni++;\n}\nprintf("%d",i);')},
  nestedFor:{normal:true,code:main('int i,j,s=0;\nfor(i=0;i<14;i++){\nfor(j=0;j<21;j++){\ns=s+i-j;\n}\n}\nprintf("%d",s);')}
};
const warmup=6,rounds=30;
function stats(values){
  const a=[...values].sort((x,y)=>x-y),mid=Math.floor(a.length/2);
  const avg=a.reduce((n,x)=>n+x,0)/a.length;
  const round=x=>+x.toFixed(3);
  return {median:round((a[mid]+a[Math.ceil(a.length/2)-1])/2),p95:round(a[Math.ceil(a.length*.95)-1]),
    max:round(a.at(-1)),min:round(a[0]),sd:round(Math.sqrt(a.reduce((n,x)=>n+(x-avg)**2,0)/a.length))};
}
function worker(root,id,mode){
  const test=workloads[id], enabled=mode.endsWith('-on');
  const engine=test.normal?createNormal(root):createEngine(root);
  const module=enabled?require(path.resolve(root,test.normal?'trace-core.js':'function-trace.js')):null;
  const v1=enabled&&test.normal?require(path.resolve(root,'trace-recorder.js')):null;
  const columns=test.normal?['main:i','main:s']:['main:x','f#1:x','f#1:p','f#1:n91'];
  function run(){
    let product,record,projected;
    const times={engine:0,parse:0,statements:0,detail:0};
    for(const [revision,input] of (test.inputs||['']).entries()){
      const identity={runId:1,revision,codeGeneration:0,inputGeneration:revision};
      let start=performance.now();
      if(test.normal){
        const out=engine.run({...test,input},v1?.create(identity));
        product=out.result;record=out.log;
      }else if(enabled)({product,record}=engine.function({...test,input},undefined,undefined,identity));
      else product=engine.disabled({...test,input});
      times.engine+=performance.now()-start;
      if(!enabled)continue;
      assert(record,'workload lost record: '+id);
      start=performance.now();
      const retained=module.parse(JSON.stringify(record));
      times.parse+=performance.now()-start;
      start=performance.now();
      const statements=module.project(retained,{columns});
      times.statements+=performance.now()-start;
      start=performance.now();
      const detail=module.project(retained,{table:test.normal?'loops':'calls',columns,limit:100});
      times.detail+=performance.now()-start;
      projected={retained,statements,detail};
    }
    return {product,record,projected,times};
  }
  for(let i=0;i<warmup;i++)run();
  const samples=[];
  let recent;
  for(let i=0;i<rounds;i++){
    recent=null;global.gc();
    const before=process.memoryUsage().heapUsed;
    recent=run();
    global.gc();
    samples.push({...recent.times,heapKiB:(process.memoryUsage().heapUsed-before)/1024});
  }
  const {product,record}=recent;
  return {id,mode,warmup,rounds,samples,stats:Object.fromEntries(Object.keys(samples[0]).map(key=>[key,stats(samples.map(s=>s[key]))])),
    peakRssKiB:process.resourceUsage().maxRSS,output:product.output.length,steps:product.steps.length,
    execution:product.status||product.executionStop?.stopKind||'completed',events:record?.events.length,
    coverage:record?.coverage,bytes:record?.budget.bytes,jsonBytes:record?Buffer.byteLength(JSON.stringify(record)):null,
    cells:record?.budget.cells,scopes:record?.budget.scopes};
}
if(process.argv[2]==='worker')console.log(JSON.stringify(worker(...process.argv.slice(3))));
else{
  const [base,out]=process.argv.slice(2);
  if(!out)throw Error('Usage: node performance.cjs QA1 EVIDENCE');
  const rows=[];
  for(const [i,[id,test]] of Object.entries(Object.entries(workloads))){
    const order=[['base-off',base],['final-off',current],['final-on',current]];
    if(test.normal)order.splice(1,0,['base-on',base]);
    if(Number(i)%2)order.reverse();
    for(const [mode,root] of order){
      const child=spawnSync(process.execPath,['--expose-gc','--max-old-space-size=448',__filename,'worker',root,id,mode],
        {encoding:'utf8',timeout:120000,maxBuffer:1048576});
      if(child.status!==0)throw Error(id+' '+mode+': '+(child.stderr||child.error));
      rows.push(JSON.parse(child.stdout));
      fs.mkdirSync(out,{recursive:true});
      fs.writeFileSync(path.join(out,'performance.json'),JSON.stringify({environment:{node:process.version,platform:os.platform(),
        arch:os.arch(),kernel:os.release(),cpu:os.cpus()[0]?.model},rows},null,2)+'\n');
    }
    console.log('Measured',id);
  }
}
