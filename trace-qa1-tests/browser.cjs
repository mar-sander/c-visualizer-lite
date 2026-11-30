'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('../trace-tests/playwright-shim.cjs'),{host}=require('./host.cjs');
const {main,fnMain}=require('../trace-tests/engine.cjs');
const out=process.argv[2];
if(!out) throw Error('Usage: node browser.cjs EVIDENCE');
const simple=main('int x=1;\nx=x+2;\nprintf("%d",x);');
const withInput=main('int x,y;\nprintf("X ");\nscanf("%d",&x);\nprintf("%d Y ",x);\nscanf("%d",&y);\nprintf("%d",x+y);');
const func=fnMain('int f(int a){return a+1;}','int x,y;\nscanf("%d",&x);\ny=f(x);\nprintf("%d",y);');
const policy={events:1,bytes:1048576,cells:80000};
const read=p=>p.evaluate(()=>getCurrentNormalTrace());
const outcome=p=>p.evaluate(()=>cVisualizerLiteResult);
const settle=p=>p.waitForFunction(()=>!pendingInputInjection&&!pendingRunSuccess&&!resultReveal);
const enabled=(p,options={})=>p.evaluate(options=>configureNormalTraceForTest(options),options);
async function run(p,code,input=''){
  await p.evaluate(({code,input})=>{
    editor.setValue(code);scanfInput.value=input;runCode();
  },{code,input});
  await settle(p);
}
async function edit(p,input){
  await p.evaluate(input=>{scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));},input);
}
async function submit(p,input){
  await edit(p,input);
  await p.evaluate(()=>submitInput());
  await settle(p);
}
async function traceState(p,expected){
  const log=await read(p);
  assert(log&&log.execution.state===expected, JSON.stringify(log?.execution));
  return log;
}
const tests={
  async 'default-off-normal-flow'(p){
    await run(p,simple);
    assert.equal(await read(p),null);
    assert.equal((await outcome(p)).output,'3');
    await p.locator('.result-flow-button').click();
    await p.locator('#step-next').click();
    await p.locator('#step-prev').click();
    assert.equal(await p.evaluate(()=>activeStep),0);
    await p.evaluate(()=>showResultPage());
    assert.equal(await read(p),null);
  },
  async 'successive-input-and-generations'(p){
    await enabled(p);
    await run(p,withInput);
    const start=await traceState(p,'waiting-input');
    await submit(p,'4');
    const middle=await traceState(p,'waiting-input');
    await submit(p,'4\n5');
    const end=await traceState(p,'completed');
    assert.deepEqual([start.runId,middle.runId,end.runId],[start.runId,start.runId,start.runId]);
    assert.deepEqual([start.revision,middle.revision,end.revision],[0,1,2]);
    assert(middle.inputGeneration>start.inputGeneration&&end.inputGeneration>middle.inputGeneration);
    assert.equal(end.events.filter(e=>e.kind==='scanf').length,2);
    assert.equal(end.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),'X 4 Y 9');
  },
  async 'repeated-input-and-new-run'(p){
    await enabled(p);
    await run(p,withInput,'4\n5');
    const old=await traceState(p,'completed');
    const toggle=p.locator('#scanf-accordion-toggle');
    if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click();
    await submit(p,'4\n5');
    const same=await traceState(p,'completed');
    assert.equal(same.runId,old.runId);
    assert.equal(same.revision,old.revision+1);
    assert.deepEqual(same.events,old.events);
    await p.evaluate(()=>runCode());
    await settle(p);
    const next=await traceState(p,'completed');
    assert(next.runId>same.runId);
    assert.equal(next.revision,0);
  },
  async 'stale-animation-and-code-edit'(p){
    await enabled(p);
    await run(p,withInput);
    await edit(p,'11');
    await p.evaluate(()=>{submitInput();window.olderCommit=pendingInputInjection?.onComplete;});
    assert.equal(await read(p),null);
    await run(p,simple);
    const next=await traceState(p,'completed');
    await p.evaluate(()=>window.olderCommit?.());
    assert.deepEqual(await read(p),next);
    await p.evaluate(()=>editor.setValue(editor.getValue()+'\n'));
    assert.equal(await read(p),null);
  },
  async 'history-restore-clears-trace'(p){
    await enabled(p);
    await run(p,simple);
    const first=await traceState(p,'completed');
    await run(p,withInput,'2\n5');
    await traceState(p,'completed');
    const before=await p.evaluate(()=>JSON.parse(localStorage.getItem(HISTORY_KEY)));
    await p.evaluate(()=>{selectedHistoryId=historyEntries[1].id;renderHistory();historyDialog.showModal();});
    await p.locator('.history-restore').click();
    assert.equal(await read(p),null);
    assert.equal(await p.evaluate(()=>scanfInput.value),'');
    await p.evaluate(()=>runCode());
    await settle(p);
    const restored=await traceState(p,'completed');
    assert(restored.runId>first.runId);
    assert.equal((await outcome(p)).output,'3');
    assert(!JSON.stringify(before).includes('lite-trace/1'));
  },
  async 'function-confirm-cancel-wait-and-return'(p){
    await enabled(p);
    await run(p,simple);
    const a=await traceState(p,'completed');
    await run(p,func);
    assert.equal(await read(p),null);
    await p.locator('.function-assist-cancel').click();
    assert.equal(await read(p),null);
    await run(p,func);
    await p.locator('.function-assist-accept').click();
    await settle(p);
    assert.equal(await p.evaluate(()=>functionAssistAttempt.lastWaiting.inputRequest.ordinal),1);
    await submit(p,'8');
    assert.equal(await p.evaluate(()=>functionAssistResult.output),'9');
    assert.equal(await read(p),null);
    await run(p,simple);
    const b=await traceState(p,'completed');
    assert(b.runId>a.runId);
  },
  async 'input-error-clears-and-recomputes'(p){
    await enabled(p);
    await run(p,withInput);
    const a=await traceState(p,'waiting-input');
    await submit(p,'invalid');
    const error=await traceState(p,'error');
    assert.equal(error.runId,a.runId);
    assert.equal(error.execution.reason,'input-error');
    assert(!error.events.some(e=>e.kind==='scanf'));
    await submit(p,'5\n7');
    const b=await traceState(p,'completed');
    assert.equal(b.events.filter(e=>e.kind==='scanf').length,2);
    assert.equal((await outcome(p)).output,'X 5 Y 12');
  },
  async 'record-cutoff-and-next-input'(p){
    await enabled(p,{limits:policy});
    await run(p,withInput);
    const a=await traceState(p,'waiting-input');
    assert.deepEqual(a.coverage,{complete:false,afterSeq:1,reason:'event-cap'});
    await submit(p,'1\n2');
    const b=await traceState(p,'completed');
    assert.deepEqual(b.coverage,a.coverage);
    assert.equal(b.revision,a.revision+1);
    assert.equal((await outcome(p)).output,'X 1 Y 3');
  },
  async 'fault-never-brings-back-old-run'(p,width){
    await enabled(p);
    await run(p,simple);
    await traceState(p,'completed');
    const reference=await outcome(p);
    const name={390:'create',900:'normalStep',1440:'finish'}[width];
    await p.evaluate(name=>configureNormalTraceForTest({factory(identity,limits){
      if(name==='create') throw Error('isolated');
      const r=LiteTraceRecorder.create(identity,limits);
      r[name]=()=>{throw Error('isolated');};
      return r;
    }}),name);
    await run(p,simple);
    assert.equal(await read(p),null);
    assert.deepEqual(await outcome(p),reference);
  },
  async 'projection-does-not-mutate-application'(p){
    await enabled(p);
    await run(p,simple);
    await traceState(p,'completed');
    const result=await p.evaluate(()=>{
      const current=getCurrentNormalTrace(),existing=cVisualizerLiteResult,history=localStorage.getItem(HISTORY_KEY);
      const serialized=JSON.stringify(current),parsed=LiteTraceCore.parse(serialized);
      const columns=['main:x'];
      for(let i=0;i<20;i++){
        LiteTraceCore.project(parsed,{columns,limit:i});
        LiteTraceCore.project(current,{table:'loops',columns});
      }
      return {sameRecord:current===getCurrentNormalTrace(),sameEngine:existing===cVisualizerLiteResult,
        sameHistory:history===localStorage.getItem(HISTORY_KEY),sameJSON:serialized===JSON.stringify(current),
        stored:Object.keys(localStorage)};
    });
    assert(result.sameRecord&&result.sameEngine&&result.sameHistory&&result.sameJSON);
    assert(!result.stored.some(key=>/trace/i.test(key)));
  }
};
(async()=>{
  const {server,url}=await host({integrated:path.join(__dirname,'..')});
  let browser;
  const rows=[];
  fs.mkdirSync(out,{recursive:true});
  try{
    browser=await chromium.launch({headless:true});
    for(const width of [390,900,1440]){
      for(const [id,perform] of Object.entries(tests)){
        const context=await browser.newContext({viewport:{width,height:width===390?844:1000},reducedMotion:'reduce'});
        const p=await context.newPage(),errors=[];
        p.on('pageerror',e=>errors.push(e.message));
        try{
          await p.goto(url('integrated'));
          await perform(p,width);
          assert.deepEqual(errors,[]);
          rows.push({id,width,status:'PASS'});
        }catch(error){rows.push({id,width,status:'FAIL',diagnostic:error.stack,errors});}
        finally{await context.close();}
      }
    }
    const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
    fs.writeFileSync(path.join(out,'browser-journeys.json'),JSON.stringify({browser:browser.version(),counts,rows},null,2)+'\n');
    console.log(JSON.stringify({counts,firstFailures:rows.filter(r=>r.status==='FAIL').slice(0,6)},null,2));
    if(counts.FAIL)process.exitCode=1;
  }finally{if(browser)await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
