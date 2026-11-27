'use strict';

const assert = require('node:assert/strict');
const {chromium} = require('../function-trace-tests/playwright-shim.cjs');
const {host} = require('../trace-qa1-tests/host.cjs');
const {root, main, program, report} = require('../unified-trace-tests/support.cjs');

const out=process.argv[2];
if(!out) throw Error('Usage: node browser.cjs EVIDENCE');
const f='int audit_f(int v){int s=v+2;return s;}';
const direct=main('int x=4;\nprintf("%d",x);');
const staged=main('int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf("B ");\nscanf("%d",&y);\nprintf("%d",x+y);');
const fn=program(f,'int x;\nscanf("%d",&x);\nx=audit_f(x);\nprintf("%d",x);');
const settle=page=>page.waitForFunction(()=>!pendingInputInjection&&!pendingRunSuccess&&!resultReveal);
const identity=page=>page.evaluate(()=>LiteTraceProjection.getCurrentTrace()?.identity??null);
const enable=page=>page.evaluate(()=>{
  configureNormalTraceForTest({});
  configureFunctionTraceForTest({});
});
async function run(page,code,input=''){
  await page.evaluate(({code,input})=>{
    editor.setValue(code);
    scanfInput.value=input;
    runCode();
  },{code,input});
  await settle(page);
}
async function edit(page,input){
  await page.evaluate(value=>{
    scanfInput.value=value;
    scanfInput.dispatchEvent(new Event('input',{bubbles:true}));
  },input);
}
async function send(page,input){
  await edit(page,input);
  await page.evaluate(()=>submitInput());
  await settle(page);
}
async function approve(page){
  await page.locator('.function-assist-accept').click();
  await settle(page);
}

const journeys={
  async 'off-run-flow-history' (page){
    await run(page,direct);
    assert.equal(await page.locator('.result-value').innerText(),'4');
    await page.locator('.result-flow-button').click();
    const before=await page.evaluate(()=>activeStep);
    await page.locator('#step-next').click();
    assert.equal(await page.evaluate(()=>activeStep),before+1);
    await page.locator('#step-prev').click();
    assert.equal(await page.evaluate(()=>activeStep),before);
    const status=await page.evaluate(()=>{
      renderHistory();
      historyDialog.showModal();
      const raw=localStorage.getItem(HISTORY_KEY);
      return [historyDialog.open,!!raw,raw.includes('lite-trace/'),normalTraceSession,functionTraceSession];
    });
    assert.deepEqual(status,[true,true,false,null,null]);
    assert.equal(await identity(page),null);
  },
  async 'normal-flow-link-and-replay' (page){
    await enable(page);
    await run(page,main('int i=0;\nwhile(i<18){\ni++;\n}\nprintf("%d",i);'));
    const result=await page.evaluate(()=>{
      const {record}=LiteTraceProjection.getCurrentTrace();
      const rows=LiteTraceProjection.projectTrace(record,{columns:['main:i']}).data.rows;
      const loop=LiteTraceProjection.projectTrace(record,{table:'loops',columns:['main:i']}).data.rows;
      return {count:loop.length, value:loop.at(-1).conditionAt['main:i'].value,
        hidden:rows.some(r=>r.flow.state==='omitted-from-flow'),
        noStep:rows.some(r=>r.flow.state==='no-flow-step'),
        bad:rows.filter(r=>r.flow.state==='visible'&&currentSteps[r.flow.step-1]?.lineNo!==r.line).length};
    });
    assert.deepEqual(result,{count:19,value:18,hidden:true,noStep:true,bad:0});
  },
  async 'normal-held-records-across-input-and-route-change' (page){
    await enable(page);
    await run(page,staged);
    const first=await identity(page);
    assert.equal(first.revision,0);
    await page.evaluate(()=>window.held=LiteTraceProjection.getCurrentTrace().record);
    await send(page,'3');
    const next=await identity(page);
    assert.equal(next.runId,first.runId);
    assert.equal(next.revision,1);
    await send(page,'3\n9');
    assert.equal((await identity(page)).revision,2);
    const states=await page.evaluate(()=>{
      const now=LiteTraceProjection.getCurrentTrace().record;
      const printed=now.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join('');
      return [held.revision,held.execution.state,now.revision,printed];
    });
    assert.deepEqual(states,[0,'waiting-input',2,'A B 12']);
    await run(page,fn,'2');
    await approve(page);
    assert.equal((await identity(page)).route,'function');
    assert.equal(await page.evaluate(()=>LiteTraceProjection.describeTrace(held).identity.route),'normal');
  },
  async 'function-scope-and-pagehide' (page){
    await enable(page);
    await run(page,fn);
    assert.equal(await identity(page),null);
    await approve(page);
    const waiting=await identity(page);
    assert.equal(waiting.route,'function');
    await send(page,'7');
    assert.equal((await identity(page)).revision,1);
    const values=await page.evaluate(()=>{
      const {record}=LiteTraceProjection.getCurrentTrace();
      const r=LiteTraceProjection.projectTrace(record,{table:'calls',columns:['audit_f#1:s']}).data.rows[0];
      window.held=record;
      dispatchEvent(new Event('pagehide'));
      return [r.final['audit_f#1:s'].value,r.restore.write.after.value,
        LiteTraceProjection.getCurrentTrace(),LiteTraceProjection.describeTrace(held).identity.revision];
    });
    assert.deepEqual(values,[9,9,null,1]);
  },
  async 'json-realm-and-persistence' (page){
    await enable(page);
    await run(page,direct);
    const result=await page.evaluate(()=>{
      const live=LiteTraceProjection.getCurrentTrace();
      const raw=localStorage.getItem(HISTORY_KEY), before=functionAssistRunId;
      const iframe=document.createElement('iframe');
      document.body.append(iframe);
      try{
        const obj=iframe.contentWindow.JSON.parse(JSON.stringify(live.record));
        let rejected=false;
        try{LiteTraceProjection.describeTrace(obj);}catch(error){rejected=error instanceof TypeError;}
        const accepted=LiteTraceProjection.parseTrace(JSON.stringify(obj));
        const part=LiteTraceProjection.projectTrace(accepted,{columns:['main:x'],limit:2}).data.rows;
        return [rejected,accepted!==live.record,part[0].after['main:x'].value,
          LiteTraceProjection.getCurrentTrace().record===live.record,raw===localStorage.getItem(HISTORY_KEY),
          before===functionAssistRunId];
      }finally{iframe.remove();}
    });
    assert.deepEqual(result,[true,true,4,true,true,true]);
  },
  async 'fault-recovery-and-confirmation-cancel' (page){
    await page.evaluate(()=>configureNormalTraceForTest({factory:()=>{throw Error('audit fault');}}));
    await run(page,direct);
    assert.equal(await identity(page),null);
    assert.equal(await page.locator('.result-value').innerText(),'4');
    await enable(page);
    await run(page,fn,'3');
    assert.equal(await identity(page),null);
    await page.locator('.function-assist-cancel').click();
    assert.equal(await identity(page),null);
    await run(page,direct);
    assert.equal((await identity(page)).route,'normal');
  }
};

(async()=>{
  const {server,url}=await host({candidate:root});
  const browser=await chromium.launch({headless:true});
  const widths=[320,390,480,600,768,900,901,1024,1280,1440],rows=[];
  try{
    for(const width of widths){
      for(const [name,test] of Object.entries(journeys)){
        const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'});
        const page=await context.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        try{
          await page.goto(url('candidate'));
          await test(page);
          assert.deepEqual(errors,[]);
          rows.push({id:name,width,status:'PASS'});
        }catch(error){
          rows.push({id:name,width,status:'FAIL',reason:error.stack,errors});
        }finally{await context.close();}
      }
      console.log('width done '+width);
    }
    report(out,'browser-final-audit.json',rows,{browser:browser.version(),widths,physicalDevice:false});
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
