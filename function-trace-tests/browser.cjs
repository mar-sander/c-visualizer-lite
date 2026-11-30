'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('./playwright-shim.cjs'),{host}=require('../trace-qa1-tests/host.cjs');
const {main,program}=require('./engine.cjs');
const [base,out,preview,sha]=process.argv.slice(2);
if(!out)throw Error('Usage: node browser.cjs QA1 EVIDENCE [PREVIEW.html COMMIT]');
const normal=main('int n=2;\nprintf("%d",n);');
const simple=program('double f(int p){double x=p+0.5;return x;}','int p=5,x=0;\nx=f(p);\nprintf("%d",x);');
const inputProgram=program('int f(int a,int b){return a+b;}',
  'int a,b,c;\nprintf("A ");\nscanf("%d",&a);\nprintf("B ");\nscanf("%d",&b);\nc=f(a,b);\nprintf("sum=%d\\n",c);');
const fail=program('int f(void){int p;return p;}','int x=7;\nx=f();\nprintf("BAD");');
const noEntry=program('int f(int p){return p;}','int x;\nx=f(1);');
const settle=p=>p.waitForFunction(()=>!pendingInputInjection&&!pendingRunSuccess&&!resultReveal);
const fn=p=>p.evaluate(()=>getCurrentFunctionTrace());
const nonFn=p=>p.evaluate(()=>getCurrentNormalTrace());
const enable=(p,fnOpts={},normalOpts={})=>p.evaluate(({fnOpts,normalOpts})=>{
  configureFunctionTraceForTest(fnOpts);configureNormalTraceForTest(normalOpts);
},{fnOpts,normalOpts});
async function run(p,code,input=''){
  await p.evaluate(({code,input})=>{editor.setValue(code);scanfInput.value=input;runCode();},{code,input});
  await settle(p);
}
async function accept(p){await p.locator('.function-assist-accept').click();await settle(p);}
async function edit(p,input){
  await p.evaluate(input=>{scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));},input);
}
async function submit(p,input){
  await edit(p,input);
  await p.locator('#input-submit').click();
  await settle(p);
}
function expectStatus(log,status){assert(log,'no function TRACE record');assert.equal(log.execution.status,status);return log;}
const tests={
  async 'default-off-same-ui-and-results'(p,control){
    for(const q of [p,control]){await run(q,simple);await accept(q);}
    assert.equal(await fn(p),null);assert.equal(await nonFn(p),null);
    const sample=page=>page.evaluate(()=>({product:functionAssistResult,result:document.querySelector('.result-value').innerText,
      geometry:[innerWidth,document.documentElement.scrollWidth,document.querySelector('.flow-panel').getBoundingClientRect().width],
      history:historyEntries.map(x=>({kind:x.kind,output:x.output,variables:x.variables,warnings:x.warnings}))}));
    assert.deepEqual(await sample(p),await sample(control));
    await p.locator('.result-flow-button').click();
    await p.locator('#step-next').click();
    await p.locator('#step-prev').click();
    assert.equal(await p.evaluate(()=>activeStep),0);
  },
  async 'normal-function-normal-routes-and-projection'(p){
    await enable(p);await run(p,normal);
    const a=await nonFn(p);
    assert(a&&a.route==='normal');assert.equal(await fn(p),null);
    await run(p,simple);assert.equal(await nonFn(p),null);assert.equal(await fn(p),null);await accept(p);
    const current=expectStatus(await fn(p),'completed');
    assert(current.runId>a.runId);
    const calls=await p.evaluate(()=>LiteFunctionTrace.project(getCurrentFunctionTrace(),{table:'calls',columns:['f#1:x','main:x']}));
    assert.deepEqual([calls.rows[0].final['f#1:x'].value,calls.rows[0].restore.write.after.value],[5.5,5]);
    await p.locator('.result-flow-button').click();
    assert.deepEqual(await fn(p),current);
    await run(p,normal);
    assert.equal(await fn(p),null);
    assert((await nonFn(p)).runId>current.runId);
  },
  async 'staged-input-and-wait-ordinals'(p){
    await enable(p);await run(p,inputProgram);await accept(p);
    const a=expectStatus(await fn(p),'waiting-input');
    assert.equal(a.execution.request.ordinal,1);
    await submit(p,' \n +4 ');
    const b=expectStatus(await fn(p),'waiting-input');
    assert.equal(b.execution.request.ordinal,2);
    await submit(p,' \n +4 \n4');
    const c=expectStatus(await fn(p),'completed');
    assert.deepEqual([a.revision,b.revision,c.revision],[0,1,2]);
    assert.equal(c.runId,a.runId);assert.equal(c.codeGeneration,a.codeGeneration);
    assert(c.inputGeneration>b.inputGeneration&&b.inputGeneration>a.inputGeneration);
    assert.deepEqual(c.events.filter(e=>e.kind==='scanf').map(e=>[e.input.raw,e.input.lineIndex,e.input.ordinal]),[[' +4 ',1,1],['4',2,2]]);
    assert.equal(c.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),'A B sum=8\n');
  },
  async 'same-input-reuse-and-new-run'(p){
    await enable(p);await run(p,inputProgram,'5\n6');await accept(p);
    const a=expectStatus(await fn(p),'completed');
    const before=await p.evaluate(()=>localStorage.getItem(HISTORY_KEY));
    const toggle=p.locator('#scanf-accordion-toggle');
    if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
    await p.locator('#input-submit').click();
    assert.deepEqual(await fn(p),a); // Existing no-op does not execute C again.
    await submit(p,'5\n6'); // An edit invalidates TRACE even when the existing result is reused.
    assert.equal(await fn(p),null);
    assert.equal(await p.evaluate(()=>localStorage.getItem(HISTORY_KEY)),before);
    await p.evaluate(()=>runCode());await settle(p);await accept(p);
    const b=expectStatus(await fn(p),'completed');
    assert(b.runId>a.runId);assert.equal(b.revision,0);
  },
  async 'stale-input-callback-after-edit-and-new-run'(p){
    await enable(p);await run(p,inputProgram);await accept(p);
    const a=expectStatus(await fn(p),'waiting-input');
    await edit(p,'3');
    await p.evaluate(()=>{submitInput();window.staleFn=pendingInputInjection?.onComplete;});
    assert.equal(await fn(p),null);
    await run(p,simple);await accept(p);
    const b=expectStatus(await fn(p),'completed');
    assert(b.runId>a.runId);
    await p.evaluate(()=>window.staleFn?.());
    assert.deepEqual(await fn(p),b);
    await p.evaluate(()=>editor.setValue(editor.getValue()+'\n'));
    assert.equal(await fn(p),null);
  },
  async 'cancel-confirmation-and-waiting'(p){
    await enable(p);await run(p,simple);
    await p.locator('.function-assist-cancel').click();
    assert.equal(await fn(p),null);
    await run(p,inputProgram);await accept(p);
    expectStatus(await fn(p),'waiting-input');
    await p.locator('.function-input-cancel').click();
    assert.equal(await fn(p),null);
    await run(p,normal);
    assert(await nonFn(p));
  },
  async 'safety-diagnostic-and-recovery'(p){
    await enable(p);await run(p,fail);await accept(p);
    const stopped=expectStatus(await fn(p),'error');
    assert.equal(stopped.execution.activeScopeId,'f#1');
    assert.equal(stopped.execution.diagnostic.code,'EXPRESSION_VALUE');
    assert.equal(stopped.events.at(-1).kind,'declare');
    assert.equal(await p.locator('.failure-state').count(),1);
    await run(p,noEntry);await accept(p);
    const ok=expectStatus(await fn(p),'completed');
    assert(ok.runId>stopped.runId);assert.equal(ok.revision,0);
  },
  async 'faults-and-cutoff-keep-product'(p){
    await enable(p);await run(p,simple);await accept(p);
    const baseline=await p.evaluate(()=>functionAssistResult);
    for(const phase of ['create','event','finish','publish']){
      await p.evaluate(phase=>{
        const factory=()=>{
          if(phase==='create')throw Error('isolated fault');
          return {[phase](){throw Error('isolated fault');}};
        };
        configureFunctionTraceForTest({factory,publish:phase==='publish'?()=>{throw Error('isolated fault');}:null});
      },phase);
      await p.evaluate(()=>runCode());await settle(p);await accept(p);
      assert.equal(await fn(p),null);assert.deepEqual(await p.evaluate(()=>functionAssistResult),baseline);
    }
    await enable(p,{limits:{scopes:0}});await p.evaluate(()=>runCode());await settle(p);await accept(p);
    const short=expectStatus(await fn(p),'completed');
    assert.equal(short.coverage.reason,'scope-cap');assert.equal(short.events.at(-1).kind,'call');
    assert.deepEqual(await p.evaluate(()=>functionAssistResult),baseline);
  },
  async 'history-restore-and-projection-no-persistence'(p){
    await enable(p);await run(p,simple);await accept(p);
    const initial=expectStatus(await fn(p),'completed');
    const evidence=await p.evaluate(()=>{
      const stored=localStorage.getItem(HISTORY_KEY),before=functionAssistResult,log=getCurrentFunctionTrace(),text=JSON.stringify(log);
      for(let i=0;i<20;i++)LiteFunctionTrace.project(log,{table:i%2?'calls':'statements',columns:['main:x'],limit:i});
      return {history:stored===localStorage.getItem(HISTORY_KEY),unchanged:before===functionAssistResult&&log===getCurrentFunctionTrace()&&text===JSON.stringify(log),
        persisted:stored.includes('lite-trace/2')||Object.keys(localStorage).some(k=>/trace/i.test(k))};
    });
    assert.deepEqual(evidence,{history:true,unchanged:true,persisted:false});
    await p.evaluate(()=>{selectedHistoryId=historyEntries[0].id;renderHistory();historyDialog.showModal();});
    await p.locator('.history-restore').click();
    assert.equal(await fn(p),null);assert.equal(await p.evaluate(()=>scanfInput.value),'');
    await p.evaluate(()=>runCode());await settle(p);await accept(p);
    assert((await fn(p)).runId>initial.runId);
  },
  async 'pagehide-clears-session-and-input-error'(p){
    await enable(p);await run(p,inputProgram);await accept(p);
    await submit(p,'not an int');
    const error=expectStatus(await fn(p),'error');
    assert.equal(error.execution.diagnostic.code,'SCANF_INTEGER');
    assert.equal(error.events.some(e=>e.kind==='scanf'),false);
    await p.evaluate(()=>dispatchEvent(new Event('pagehide')));
    assert.equal(await fn(p),null);
    await run(p,simple);await accept(p);assert((await fn(p)).runId>error.runId);
  }
};
(async()=>{
  const {server,url}=await host({base,candidate:path.resolve(__dirname,'..')});
  const browser=await chromium.launch({headless:true});
  const rows=[],widths=[320,390,900,901,1440];
  fs.mkdirSync(out,{recursive:true});
  try{
    for(const width of widths){
      for(const [id,test] of Object.entries(tests)){
        const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'});
        const page=await context.newPage(),errors=[];
        page.on('pageerror',reason=>errors.push(reason.message));
        try{
          await page.goto(url('candidate'));
          let control;
          if(id.startsWith('default-off')){control=await context.newPage();await control.goto(url('base'));}
          await test(page,control);
          assert.deepEqual(errors,[]);
          rows.push({id,width,status:'PASS'});
        }catch(error){rows.push({id,width,status:'FAIL',error:error.stack,errors});}
        finally{await context.close();}
      }
      if(preview){
        const ctx=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'});
        try{
          const page=await ctx.newPage();
          await page.goto(require('node:url').pathToFileURL(path.resolve(preview)).href);
          assert.equal(await page.locator('meta[name="source-commit"]').getAttribute('content'),sha);
          await run(page,simple);await accept(page);
          assert.equal(await fn(page),null);assert.equal(await page.evaluate(()=>functionAssistResult.output),'5');
          rows.push({id:'preview-same-candidate',width,status:'PASS'});
        }catch(error){rows.push({id:'preview-same-candidate',width,status:'FAIL',error:error.stack});}
        finally{await ctx.close();}
      }
      console.log('Finished width',width);
    }
    const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
    fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify({browser:browser.version(),counts,rows},null,2)+'\n');
    console.log(JSON.stringify({counts,first:rows.filter(r=>r.status==='FAIL').slice(0,8)},null,2));
    if(counts.FAIL)process.exitCode=1;
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
