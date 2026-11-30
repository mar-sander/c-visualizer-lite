'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {setImmediate:yieldJob}=require('node:timers/promises');
const {createEngine,main,fnMain}=require('../trace-tests/engine.cjs');
const core=require('../trace-core.js'),recorder=require('../trace-recorder.js');
const out=process.argv[2];
if(!out||!global.gc)throw Error('Usage: node --expose-gc durability.cjs EVIDENCE');
const engine=createEngine(path.resolve(__dirname,'..'));
const session=recorder.createSession(),code=main('int x,y,i;\nprintf("X ");\nscanf("%d",&x);\nprintf("Y ");\nscanf("%d",&y);\nfor(i=0;i<7;i++){\nx=x+y;\n}\nprintf("%d",x);');
const fn=fnMain('int f(int p){return p+1;}','int x;\nx=f(5);\nprintf("%d",x);');
const old=main('int j=4;\nwhile(j>0){\nj--;\n}\nprintf("%d",j);');
const samples=[],references=[];
let generation=0,publications=0,projections=0,functions=0;
function attempt(id,input,action){
  session.clear(action==='input');
  const token={runId:id,editGeneration:generation,inputGeneration:id};
  const scope=session.begin(action,token);
  const {log}=engine.run({code,input},scope.recorder);
  assert(core.isRecord(log));
  scope.publish(log);
  assert.equal(session.read(token),log);
  assert.equal(log.revision,action==='run'?0:input.includes('\n')?2:1);
  assert.equal(log.runId,action==='run'?id:id-log.revision);
  references.push(new WeakRef(log));
  publications++;
  return {scope,log,token};
}
async function memory(cycle){
  await yieldJob();
  global.gc();
  await yieldJob();
  global.gc();
  return {cycle,heapKiB:Math.round(process.memoryUsage().heapUsed/1024),
    rssKiB:Math.round(process.memoryUsage().rss/1024),peakRssKiB:process.resourceUsage().maxRSS,
    reachable:references.filter(ref=>ref.deref()).length,created:references.length};
}
(async()=>{
  for(let n=1;n<=120;n++){
    generation++;
    const a=attempt(n*3,'','run'),b=attempt(n*3+1,'4','input'),c=attempt(n*3+2,'4\n5','input');
    assert.equal(session.read(a.token),null);
    assert.equal(session.read(b.token),null);
    a.scope.publish(a.log);
    assert.equal(session.read(c.token),c.log);
    const oldJSON=JSON.stringify(c.log);
    for(let i=0;i<5;i++){
      const table=core.project(c.log,{table:i%2?'loops':'statements',columns:['main:x','main:y'],limit:i+1});
      assert(Object.isFrozen(table));
      projections++;
    }
    assert.equal(JSON.stringify(c.log),oldJSON);
    session.clear();
    const result=engine.run({route:'function',code:fn},recorder.create({runId:n*3+2,revision:0,codeGeneration:generation,inputGeneration:n*3+2}));
    assert.equal(result.result.output,'6');
    assert.equal(result.log,undefined);
    assert.equal(session.read(c.token),null);
    functions++;
    if(n%20===0){
      engine.run({code:old});
      samples.push(await memory(n));
    }
  }
  const final=await memory(121);
  const report={cycles:120,publications,projections,functions,samples,final};
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'durability.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
})().catch(error=>{console.error(error);process.exitCode=1;});
