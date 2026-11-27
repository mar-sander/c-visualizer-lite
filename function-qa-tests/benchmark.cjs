'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {createEngine,fnMain}=require('./engine.cjs'),{originals}=require('./research-cases.cjs');
const cases={
  normal:{code:fnMain('int f(int x){int y=x+1;return y;}','int x=5,y;\ny=f(x);\nprintf("%d\\n",y);')},
  longOutput:{code:fnMain('int f(void){return 1;}','int x;\nx=f();\n'+
    Array.from({length:40},(_,i)=>'printf("'+('X'.repeat(1022))+String(i).padStart(2,'0')+'");').join('\n'))},
  manyVariables:{code:fnMain('int f(int x){int '+Array.from({length:120},(_,i)=>'v'+i+'='+i).join(',')+';return v119+x;}',
    'int '+Array.from({length:120},(_,i)=>'w'+i+'='+i).join(',')+';\nw0=f(w1);\nprintf("%d",w0);')},
  nearCallLimit:{code:fnMain('int f(int x){return x+1;}','int x=0;\n'+'x=f(x);\n'.repeat(100)+'printf("%d",x);')},
  callLimit:{code:originals.find(r=>r.id==='call-limit').code},
  recordCells:{code:originals.find(r=>r.id==='snapshot-terminal-uncommitted-value').code},
  recordOutput:{code:originals.find(r=>r.id==='output-terminal-uncommitted-value').code},
  inputReanalysis:{code:fnMain('int f(int x,int y){return x+y;}',
    'int x,y,z;\nscanf("%d",&x);\nprintf("%d:",x);\nscanf("%d",&y);\nz=f(x,y);\nprintf("%d",z);'),inputs:['','2','2\n5']}
};
const rounds=25,warmups=6;
function percentile(values){
  const sorted=[...values].sort((a,b)=>a-b);
  return {median:+sorted[Math.floor(sorted.length/2)].toFixed(3),p95:+sorted[Math.ceil(sorted.length*0.95)-1].toFixed(3)};
}
function worker(checkout,scenario,version){
  const engine=createEngine(checkout),fixture=cases[scenario];
  function run(){
    let latest;
    for(const input of fixture.inputs||['']) latest=engine.run(fixture.code,input);
    return latest.result;
  }
  for(let i=0;i<warmups;i++)run();
  const samples=[];
  let last;
  for(let i=0;i<rounds;i++){
    last=undefined;
    global.gc();
    const before=process.memoryUsage().heapUsed;
    const now=performance.now();
    last=run();
    const elapsed=performance.now()-now;
    global.gc();
    samples.push({elapsed,heapKiB:(process.memoryUsage().heapUsed-before)/1024});
  }
  return {scenario,version,samples,warmups,rounds,
    elapsedMs:percentile(samples.map(v=>v.elapsed)),heapDeltaKiB:percentile(samples.map(v=>v.heapKiB)),
    peakRssKiB:process.resourceUsage().maxRSS,final:{status:last.status,metrics:last.metrics,stdout:last.output.length,first:last.variables[0]?.value}};
}
if(process.argv[2]==='worker'){
  console.log(JSON.stringify(worker(...process.argv.slice(3))));
}else{
  const [base,out]=process.argv.slice(2);
  if(!out) throw Error('Usage: node benchmark.cjs BASELINE EVIDENCE');
  const current=path.resolve(__dirname,'..'),results=[];
  for(const [index,scenario] of Object.keys(cases).entries()){
    const modes=index%2?[['candidate',current],['baseline',base]]:[['baseline',base],['candidate',current]];
    for(const [name,checkout] of modes){
      const sub=spawnSync(process.execPath,['--expose-gc','--max-old-space-size=384',__filename,'worker',checkout,scenario,name],
        {encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
      if(sub.status!==0) throw Error(scenario+' '+name+' '+(sub.stderr||sub.error));
      results.push(JSON.parse(sub.stdout));
    }
    console.log('Measured '+scenario);
  }
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'benchmark.json'),JSON.stringify({node:process.version,cpu:os.cpus()[0]?.model,
    kernel:os.release(),platform:os.platform(),arch:os.arch(),logicalCpus:os.availableParallelism(),results},null,2)+'\n');
}
