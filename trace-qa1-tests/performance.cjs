'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks'),{spawnSync}=require('node:child_process');
const {createEngine,main,fnMain}=require('../trace-tests/engine.cjs');
const {forLoop,whileLoop}=require('./generated.cjs');
const finalRoot=path.resolve(__dirname,'..');
const workloads={
  small:{code:main('int x=2,y=3;\nx=x+y;\nprintf("%d",x);')},
  while500:{code:main('int i=0;\n'+whileLoop('i<500','i++;')+'\nprintf("%d",i);')},
  arrays:{code:main('int a[40]={3},i;\n'+forLoop('i=0;i<39;i++','a[i+1]=a[i]+i;')+'\nprintf("%d",a[39]);')},
  nested:{code:main('int i,j,s=0;\n'+forLoop('i=0;i<14;i++',forLoop('j=0;j<21;j++','s=s+i-j;'))+'\nprintf("%d",s);')},
  longStdout:{code:main('int i;\n'+forLoop('i=0;i<82;i++','printf("'+('X'.repeat(380))+'%d\\t",i);'))},
  realEngineStop:{code:main('int i;\n'+forLoop('i=0;i<150;i++','printf("'+('Y'.repeat(600))+'");'))},
  recordedPrefix:{code:main('int i;\n'+forLoop('i=0;i<29;i++','printf("'+('仮'.repeat(650))+'");')),
    limits:{events:210,bytes:21000,cells:80000}},
  input:{code:main('int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf("B ");\nscanf("%d",&y);\nprintf("%d",x+y);'),
    inputs:['','3','3\n7']},
  call100:{route:'function',code:fnMain('int f(int p){return p+1;}','int x=0;\n'+'x=f(x);\n'.repeat(100)+'printf("%d",x);')},
  functionLimit:{route:'function',code:fnMain('int f(int p){return p+1;}','int x=0;\n'+'x=f(x);\n'.repeat(101)+'printf("%d",x);')}
};
const rounds=30,warmups=6;
function summarize(values){
  const numbers=[...values].sort((a,b)=>a-b);
  const median=(numbers[Math.floor((numbers.length-1)/2)]+numbers[Math.ceil((numbers.length-1)/2)])/2;
  const mean=numbers.reduce((n,t)=>n+t,0)/numbers.length;
  const to3=x=>+x.toFixed(3);
  return {median:to3(median),p95:to3(numbers[Math.ceil(.95*numbers.length)-1]),max:to3(numbers.at(-1)),
    min:to3(numbers[0]),stdev:to3(Math.sqrt(numbers.reduce((s,n)=>s+(n-mean)**2,0)/numbers.length))};
}
function worker(repo,name,mode){
  const engine=createEngine(repo),fixture=workloads[name],observation=mode.endsWith('-on');
  const core=observation?require(path.resolve(repo,'trace-core.js')):null;
  const recorder=observation?require(path.resolve(repo,'trace-recorder.js')):null;
  function run(){
    let result,log,objects;
    const times={capture:0,parse:0,statements:0,loops:0,range:0};
    for(const [revision,input] of (fixture.inputs||['']).entries()){
      let start=performance.now();
      ({result,log}=engine.run({...fixture,input},recorder?.create({runId:1,revision,codeGeneration:0,inputGeneration:revision},fixture.limits)));
      times.capture+=performance.now()-start;
      if(!core)continue;
      assert(core.isRecord(log),name+' lost the log');
      const columns=name==='arrays'?['main:i','main:a[15]']:['main:i','main:x'];
      start=performance.now();
      const parsed=core.parse(JSON.stringify(log));
      times.parse+=performance.now()-start;
      start=performance.now();
      const statements=core.project(parsed,{columns});
      times.statements+=performance.now()-start;
      start=performance.now();
      const loops=core.project(parsed,{table:'loops',columns});
      times.loops+=performance.now()-start;
      start=performance.now();
      const fromSeq=Math.max(1,Math.floor(log.events.length/2));
      const range=core.project(parsed,{table:'loops',columns,fromSeq,toSeq:fromSeq+12,limit:6});
      times.range+=performance.now()-start;
      objects={parsed,statements,loops,range};
    }
    return {result,log,objects,times};
  }
  for(let i=0;i<warmups;i++)run();
  const samples=[];
  let latest;
  for(let i=0;i<rounds;i++){
    latest=null;
    global.gc();
    const before=process.memoryUsage().heapUsed;
    latest=run();
    global.gc();
    samples.push({...latest.times,heapKiB:(process.memoryUsage().heapUsed-before)/1024});
  }
  const {result,log}=latest;
  return {workload:name,mode,rounds,warmups,
    metrics:Object.fromEntries(Object.keys(samples[0]).map(key=>[key,summarize(samples.map(s=>s[key]))])),
    peakRssKiB:process.resourceUsage().maxRSS,steps:result.steps.length,stdout:result.output.length,
    terminal:result.status||result.executionStop?.stopKind||(result.inputRequired?'waiting-input':'completed'),
    events:log?.events.length,bytes:log?.budget.bytes,coverage:log?.coverage,samples};
}
if(process.argv[2]==='worker'){
  console.log(JSON.stringify(worker(...process.argv.slice(3))));
}else{
  const [baseline,trace,func,out]=process.argv.slice(2);
  if(!out)throw Error('Usage: node performance.cjs BASE TRACE1 FUNC_QA EVIDENCE');
  const normal=[['base',baseline],['trace1-off',trace],['trace1-on',trace],['combined-off',finalRoot],['combined-on',finalRoot]];
  const fn=[['base',baseline],['func-qa',func],['combined-off',finalRoot]];
  const rows=[];
  for(const [i,[name,test]] of Object.entries(Object.entries(workloads))){
    const modes=[...(test.route==='function'?fn:normal)];
    if(Number(i)%2)modes.reverse();
    for(const [mode,repo] of modes){
      const args=['--expose-gc','--max-old-space-size=448',__filename,'worker',repo,name,mode];
      const child=spawnSync(process.execPath,args,{encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
      if(child.status!==0)throw Error(name+' '+mode+': '+(child.stderr||child.error));
      rows.push(JSON.parse(child.stdout));
      fs.mkdirSync(out,{recursive:true});
      fs.writeFileSync(path.join(out,'performance.json'),JSON.stringify({environment:{node:process.version,cpu:os.cpus()[0]?.model,
        platform:os.platform(),arch:os.arch(),kernel:os.release(),cpus:os.availableParallelism()},rows},null,2)+'\n');
    }
    console.log('Measured',name);
  }
}
