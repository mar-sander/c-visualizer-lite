'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {setImmediate:yieldJob}=require('node:timers/promises');
const {createEngine,program,main}=require('./engine.cjs');
const {createEngine:createNormal}=require('../trace-tests/engine.cjs');
const recorder=require('../trace-recorder.js');
const root=path.resolve(__dirname,'..'),out=process.argv[2];
if(!out||!global.gc)throw Error('Usage: node --expose-gc durability.cjs EVIDENCE');
const engine=createEngine(root),normalEngine=createNormal(root),t=engine.api;
const fn='int f(int p,int q){int x=p+q;return x;}';
const fixture={code:program(fn,'int a,b,x;\nprintf("A ");\nscanf("%d",&a);\nprintf("B ");\nscanf("%d",&b);\nx=f(a,b);\nprintf("%d",x);')};
const normal={code:main('int x=3;\nwhile(x>0){\nx--;\n}\nprintf("%d",x);')};
const regular=t.createSession(),limited=t.createSession({limits:{scopes:0}});
const broken=t.createSession({factory:()=>({event(){throw Error('isolated fault');}})});
const refs=[],samples=[];
let publications=0,projections=0,normalRuns=0,faults=0,errors=0,cuts=0;
function apply(session,attempt,action,input){
  const scope=session.begin(action,attempt,attempt.operationToken);
  const {product,record}=engine.attached({...fixture,input},scope.observer);
  scope.publish(record);
  assert.equal(session.read(attempt),record);
  return {scope,product,record};
}
async function measure(index){
  await yieldJob();global.gc();await yieldJob();global.gc();
  const m=process.memoryUsage();
  return {index,created:refs.length,reachable:refs.filter(ref=>ref.deref()).length,heapKiB:Math.round(m.heapUsed/1024),
    rssKiB:Math.round(m.rss/1024),peakRssKiB:process.resourceUsage().maxRSS};
}
(async()=>{
  for(let i=1;i<=120;i++){
    const session=i%4===0?limited:regular;
    const a={runId:i,editGeneration:i,inputGeneration:i*3,operationToken:1,cancelled:false};
    const x=apply(session,a,'run','');
    const remember=record=>{assert(record);refs.push(new WeakRef(record));publications++;};
    remember(x.record);assert.equal(x.record.revision,0);
    session.clear(true);a.inputGeneration++;a.operationToken++;
    const y=apply(session,a,'input','4');remember(y.record);assert.equal(y.record.revision,1);
    x.scope.publish(x.record);assert.equal(session.read(a),y.record);
    session.clear(true);a.inputGeneration++;a.operationToken++;
    const z=apply(session,a,'input',i%5===0?'4\nbad':'4\n6');
    remember(z.record);assert.equal(z.record.revision,2);
    if(i%5===0){assert.equal(z.product.status,'error');errors++;}
    else assert.equal(z.product.output,'A B 10');
    if(!z.record.coverage.complete){assert.equal(z.record.coverage.reason,'scope-cap');cuts++;}
    for(let j=0;j<5;j++){
      const part=t.project(z.record,{table:j%2?'calls':'statements',columns:['main:x','f#1:x'],limit:j+1});
      assert(Object.isFrozen(part.rows));projections++;
    }
    const identity={runId:i,revision:0,codeGeneration:i,inputGeneration:i};
    const v1=normalEngine.run(normal,recorder.create(identity));
    assert.equal(v1.log.schema,'lite-trace/1');assert.equal(v1.result.output,'0');normalRuns++;
    a.cancelled=true;session.clear();assert.equal(session.read(a),null);
    z.scope.publish(z.record);assert.equal(session.read(a),null);
    if(i%6===0){
      const b={...a,cancelled:false,operationToken:1};
      const attempt=apply(broken,b,'run','4\n6');
      assert.equal(attempt.product.output,'A B 10');
      assert.equal(attempt.record,null);faults++;broken.clear();
    }
    if(i%20===0)samples.push(await measure(i));
  }
  const final=await measure(121);
  const data={cycles:120,publications,projections,normalRuns,faults,errors,cuts,samples,final};
  fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'durability.json'),JSON.stringify(data,null,2)+'\n');
  console.log(JSON.stringify(data));
})().catch(error=>{console.error(error);process.exitCode=1;});
