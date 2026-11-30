'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {createEngine,main}=require('./engine.cjs');
const {fmt,loop,branch}=require('./research/tests/fixtures.cjs');
const {project,LIMITS:DEFAULT}=require('../trace-core.js');
const {create,createSession}=require('../trace-recorder.js');
const many=Array.from({length:96},(_,i)=>'v'+i+'='+i).join(',');
const arrays=Array.from({length:6},(_,i)=>'int a'+i+'[100]={'+(i+1)+'};').join('\n');
const scanfBody='int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf("B ");\nscanf("%d",&y);\n'+fmt('x+y');
const workloads={
  tiny:{code:main('int a=2,b=3;\n'+fmt('a+b'))},
  medium:{code:main('int i,total=0;\n'+loop('for(i=0;i<38;i++)',branch('i%3==0','total=total+i;','total=total-i;'))+'\n'+fmt('total'))},
  longStdout:{code:main('int i;\n'+loop('for(i=0;i<50;i++)','printf("'+('Z'.repeat(300))+'%d\\n",i);'))},
  manyScalars:{code:main('int '+many+';\nint i;\n'+loop('for(i=0;i<60;i++)','v0=v0+i;')+'\n'+fmt('v0'))},
  largeArrays:{code:main(arrays+'\nint i;\n'+loop('for(i=0;i<60;i++)','a0[i]=a1[i]+i;')+'\n'+fmt('a0[59]'))},
  compressed500:{code:main('int i=0;\n'+loop('while(i<500)','i++;')+'\n'+fmt('i'))},
  stagedNormal:{code:main(scanfBody),inputs:['','4','4\n5']},
  traceCap:{code:main('int i;\n'+loop('for(i=0;i<60;i++)','printf("'+('Q'.repeat(490))+'");')+'\n'+fmt('i')),
    limits:{...DEFAULT,events:180,bytes:120*1024}},
  actualEngineCap:{code:main('int i;\n'+loop('for(i=0;i<230;i++)','printf("'+('Q'.repeat(490))+'");')+'\n'+fmt('i'))}
};
const rounds=25,warmups=5;
function medianP95(values,places=3) {
  const v=values.slice().sort((a,b)=>a-b);
  return {median:Number(v[Math.floor(v.length/2)].toFixed(places)),
    p95:Number(v[Math.ceil(0.95*v.length)-1].toFixed(places))};
}
function worker(enginePath,workloadName,mode) {
  const engine=createEngine(enginePath),workload=workloads[workloadName];
  const record=mode==='enabled', columns=workloadName==='largeArrays'?['main:a0[0]','main:i']:['main:i'];
  function execute() {
    let captured;
    const times={engineWithCaptureMs:0,statementsMs:0,loopsMs:0,rangeMs:0};
    for(const [revision,input] of (workload.inputs||['']).entries()) {
      let start=performance.now();
      const observer=record?create({runId:1,revision,codeGeneration:0,inputGeneration:revision},workload.limits):null;
      captured=engine.run({...workload,input},observer);
      times.engineWithCaptureMs+=performance.now()-start;
      if(!record) continue;
      const doc=captured.log;
      start=performance.now();
      const statements=project(doc,{columns});
      times.statementsMs+=performance.now()-start;
      start=performance.now();
      const loops=project(doc,{table:'loops',columns});
      times.loopsMs+=performance.now()-start;
      const fromSeq=Math.max(1,Math.floor(doc.events.length/2));
      start=performance.now();
      const range=project(doc,{table:'loops',columns,fromSeq,toSeq:fromSeq+30,limit:8});
      times.rangeMs+=performance.now()-start;
      captured.projections={statements,loops,range};
    }
    return {...captured,times};
  }
  for(let i=0;i<warmups;i++) execute();
  const samples=[];
  let latest;
  for(let i=0;i<rounds;i++) {
    latest=undefined;
    global.gc();
    const before=process.memoryUsage().heapUsed;
    latest=execute();
    global.gc();
    const heapDelta=process.memoryUsage().heapUsed-before;
    samples.push({...latest.times,heapDelta});
  }
  const {result,log,projections}=latest;
  return {workloadName,mode,revisions:workload.inputs?.length||1,runs:rounds,warmups,
    engineWithCaptureMs:medianP95(samples.map(x=>x.engineWithCaptureMs)),
    statementsMs:medianP95(samples.map(x=>x.statementsMs)),
    loopsMs:medianP95(samples.map(x=>x.loopsMs)),
    rangeMs:medianP95(samples.map(x=>x.rangeMs)),
    retainedHeapDeltaKiB:medianP95(samples.map(x=>x.heapDelta/1024),1),
    peakProcessRssKiB:process.resourceUsage().maxRSS,
    productSteps:result.steps.length,productOutputChars:result.output.length,
    productStatus:result.status||result.executionStop?.stopKind||(result.inputRequired?'waiting-input':'completed'),
    capturedEvents:log?.events.length??null,recordBytes:log ? Buffer.byteLength(JSON.stringify(log)):null,
    tableBytes:projections ? Buffer.byteLength(JSON.stringify(projections)):null, coverage:log?.coverage??null,
    samples};
}
function retention(enginePath){
  const engine=createEngine(enginePath);
  const session=createSession();
  const notes=[];
  for(let n=1;n<=180;n++){
    session.clear();
    const attempt={runId:n,editGeneration:0,inputGeneration:0};
    const token=session.begin('run',attempt);
    const {log}=engine.run(workloads.medium,token.recorder);
    token.publish(log);
    if(session.read(attempt)!==log || session.read({runId:n-1})!==null) throw Error('TRACE retention mismatch');
    if(n%30===0){
      global.gc();
      notes.push({runs:n,heapKiB:Math.round(process.memoryUsage().heapUsed/1024),rssKiB:process.resourceUsage().maxRSS});
    }
  }
  session.clear();
  global.gc();
  return {notes,afterClearHeapKiB:Math.round(process.memoryUsage().heapUsed/1024)};
}
if(process.argv[2]==='worker') console.log(JSON.stringify(worker(...process.argv.slice(3))));
else if(process.argv[2]==='retention') console.log(JSON.stringify(retention(process.argv[3])));
else {
  const [base,out]=process.argv.slice(2),observed=path.resolve(__dirname,'..');
  if(!out) throw Error('Usage: node benchmark.cjs BASELINE EVIDENCE');
  const results=[];
  for(const name of Object.keys(workloads)) {
    for(const mode of ['baseline','disabled','enabled']) {
      const child=cp.spawnSync(process.execPath,['--expose-gc','--max-old-space-size=384',__filename,
        'worker',mode==='baseline'?base:observed,name,mode],{encoding:'utf8',timeout:45000,maxBuffer:1024*1024});
      if(child.status!==0) throw Error(name+' '+mode+': '+(child.stderr||child.error));
      results.push(JSON.parse(child.stdout));
    }
    console.log('Measured '+name);
  }
  const retention=cp.spawnSync(process.execPath,['--expose-gc','--max-old-space-size=384',__filename,
    'retention',observed],{encoding:'utf8',timeout:45000,maxBuffer:1024*1024});
  if(retention.status!==0) throw Error(retention.stderr||retention.error);
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'benchmark.json'),JSON.stringify({retention:JSON.parse(retention.stdout),node:process.version,platform:os.platform(),arch:os.arch(),
    kernel:os.release(),cpu:os.cpus()[0]?.model||null,logicalCPUs:os.availableParallelism(),results},null,2)+'\n');
}
