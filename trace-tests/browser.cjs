'use strict';
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {assert,count}=require('./research/tests/counted-checks.cjs').countedChecks();
const {main,fnMain}=require('./engine.cjs');
const {chromium}=require('./playwright-shim.cjs');
const [baseline,out]=process.argv.slice(2).map(p=>path.resolve(p));
if(!out) throw Error('Usage: node trace-tests/browser.cjs BASELINE EVIDENCE');
const candidate=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
  try{
    const [,version,...parts]=new URL(req.url,'http://127.0.0.1').pathname.split('/');
    const root=version==='base'?baseline:version==='candidate'?candidate:null;
    if(!root) return res.writeHead(404).end();
    const file=path.resolve(root,...parts);
    if(!file.startsWith(root+path.sep)) return res.writeHead(403).end();
    const data=fs.readFileSync(file);
    const media={'.html':'text/html','.js':'text/javascript','.css':'text/css','.mp4':'video/mp4'};
    res.writeHead(200,{'Content-Type':media[path.extname(file)]||'application/octet-stream'}).end(data);
  }catch(_error){res.writeHead(404).end();}
});
const tests=[];
const existingFont='https://fonts.googleapis.com/css2?family=Playfair+Display+SC:ital,wght@0,400;0,700;0,900;1,400;1,700;1,900&display=swap';
const check=(id,fn)=>tests.push({id,fn});
const sum=main('int i,s=0;\nfor(i=1;i<=8;i++){\ns=s+i;\n}\nprintf("%d\\n",s);');
const inputCase=main('int x,y;\nscanf("%d",&x);\nprintf("X=%d:",x);\nscanf("%d",&y);\nprintf("S=%d",x+y);');
const functionCase=fnMain('int f(int x){return x+1;}','int y;\ny=f(2);\nprintf("%d",y);');
const begin=async(page,code,input='')=>page.evaluate(({code,input})=>{
  editor.setValue(code);scanfInput.value=input;runCode();
},{code,input});
const done=page=>page.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
const fill=(page,input,submit=true)=>page.evaluate(({input,submit})=>{
  scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));if(submit)submitInput();
},{input,submit});
const get=page=>page.evaluate(()=>getCurrentNormalTrace());
const configure=(page,options={})=>page.evaluate(options=>configureNormalTraceForTest(options),options);
const product=page=>page.evaluate(()=>({result:cVisualizerLiteResult,summary:$('summary-output').textContent,
  steps:currentSteps,waitingCode,feedback:$('feedback').textContent,
  history:historyEntries.map(({id,timestamp,...entry})=>entry),storageKeys:Object.keys(localStorage).sort()}));

for(const width of [390,900,1440]) check('ui/parity-at-'+width,async open=>{
  const pages=[await open('base',width),await open('candidate',width),await open('candidate',width)];
  await configure(pages[2]);
  for(const page of pages){await begin(page,sum);await done(page);}
  const states=await Promise.all(pages.map(product));
  assert.deepEqual(states[1],states[0]);
  assert.deepEqual(states[2],states[0]);
  assert.equal(await get(pages[1]),null);
  const trace=await get(pages[2]);
  assert.equal(trace.execution.state,'completed');
  const actual=await pages[2].evaluate(()=>{
    const doc=getCurrentNormalTrace();
    const options={table:'loops',columns:['main:i','main:s']};
    const active=LiteTraceCore.project(doc,options);
    const roundtrip=LiteTraceCore.project(LiteTraceCore.parse(JSON.stringify(doc)),options);
    return {active,roundtrip};
  });
  assert.deepEqual(actual.active,actual.roundtrip);
  assert.deepEqual(actual.active.rows.map(r=>r.condition),[true,true,true,true,true,true,true,true,false]);
  assert.equal(actual.active.rows.at(-1).conditionAt['main:s'].value,36);
  assert.equal(actual.active.rows.at(-1).bodyAfter.state,'not-evaluated');
  assert.equal(trace.flow.filter(l=>l.omission).length,1);
  for(const page of pages) await page.locator('.result-flow-button').click();
  for(const page of pages){await page.locator('#step-next').click();await page.locator('#step-prev').click();}
  assert.equal(await pages[2].evaluate(()=>activeStep),0);
  assert.deepEqual(await get(pages[2]),trace);
});
check('input/revisions-and-identical-values',async open=>{
  const baselinePage=await open('base'), page=await open();
  await configure(page);
  for(const p of [baselinePage,page]) {await begin(p,inputCase);await done(p);}
  const first=await get(page);
  assert.equal(first.execution.state,'waiting-input');
  assert.equal(first.revision,0);
  assert.deepEqual(await product(page),await product(baselinePage));
  for(const [i,input] of ['4','4\n4','4\nq','4\n5'].entries()){
    await fill(page,input,false);
    assert.equal(await get(page),null);
    await page.evaluate(()=>submitInput());
    await fill(baselinePage,input);
    await done(page);await done(baselinePage);
    assert.deepEqual(await product(page),await product(baselinePage));
    const doc=await get(page);
    assert.equal(doc.runId,first.runId);
    assert.equal(doc.revision,i+1);
    assert.equal(doc.events.filter(e=>e.kind==='scanf').length,[1,2,1,2][i]);
    assert.deepEqual(doc.events.filter(e=>e.kind==='scanf').map(e=>e.input.raw),[['4'],['4','4'],['4'],['4','5']][i]);
    assert.equal(doc.execution.state,['waiting-input','completed','error','completed'][i]);
  }
  const final=await get(page);
  await begin(page,inputCase,'4\n5');await done(page);
  const repeat=await get(page);
  assert(repeat.runId>final.runId);
  assert.equal(repeat.revision,0);
});
check('app/invalidate-after-restore-edit-and-pagehide',async open=>{
  const page=await open();await configure(page);
  await begin(page,sum);await done(page);
  assert(await get(page));
  await page.evaluate(()=>{selectedHistoryId=historyEntries[0].id;renderHistory();historyDialog.showModal();});
  await page.locator('.history-restore').click();
  assert.equal(await get(page),null);
  assert.equal(await page.evaluate(()=>scanfInput.value),'');
  await begin(page,sum);await done(page);
  await page.evaluate(()=>editor.setValue(editor.getValue()+'\n'));
  assert.equal(await get(page),null);
  await begin(page,sum);await done(page);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await get(page),null);
});
check('app/route-switch-cancel-confirm-diagnostic',async open=>{
  const page=await open();await configure(page);
  await begin(page,sum);await done(page);
  await begin(page,functionCase);
  assert.equal(await page.evaluate(()=>functionAssistAttempt.status),'CONFIRM');
  assert.equal(await get(page),null);
  await page.locator('.function-assist-cancel').click();
  assert.equal(await get(page),null);
  await begin(page,functionCase);
  await page.locator('.function-assist-accept').click();await done(page);
  assert.equal(await page.evaluate(()=>functionAssistResult.output),'3');
  assert.equal(await get(page),null);
  await begin(page,main('int x;\nx=unknownCallee(1);'));
  assert.equal(await page.evaluate(()=>functionAssistAttempt.status),'DIAGNOSTIC');
  assert.equal(await get(page),null);
});
check('app/old-animation-callback-cannot-publish',async open=>{
  const page=await open('candidate',900,'no-preference');await configure(page);
  await page.evaluate(code=>{
    editor.setValue(code);runCode();
    window.staleTraceCallback=pendingRunSuccess?.onComplete;
  },sum);
  assert(await page.evaluate(()=>typeof window.staleTraceCallback==='function'));
  assert.equal(await get(page),null);
  await page.evaluate(code=>{
    editor.setValue(code);runCode();window.staleTraceCallback();
  },main('printf("NEXT");'));
  assert.equal(await get(page),null);
  await done(page);
  assert.equal((await get(page)).events.find(e=>e.kind==='printf').stdout,'NEXT');
});
for(const fault of ['create','hook','finish','stale-finish']) check('app/observer-fault/'+fault,async open=>{
  const page=await open(), base=await open('base');
  await configure(page);await begin(page,sum);await done(page);
  assert(await get(page));
  await page.evaluate(which=>{
    const stale=getCurrentNormalTrace();
    configureNormalTraceForTest({factory(identity,limits){
      if(which==='create') throw new Error('TRACE test only');
      const observer=LiteTraceRecorder.create(identity,limits);
      if(which==='hook') observer.normalStep=()=>{throw new Error('TRACE test only');};
      if(which==='finish') observer.finish=()=>{throw new Error('TRACE test only');};
      if(which==='stale-finish') observer.finish=()=>stale;
      return observer;
    }});
  },fault);
  const next=main('int x=7;\nprintf("%d",x);');
  for(const [p,code] of [[base,sum],[base,next],[page,next]]){await begin(p,code);await done(p);}
  assert.deepEqual(await product(page),await product(base));
  assert.equal(await get(page),null);
});
check('app/trace-cap-and-no-engine-side-effects',async open=>{
  const page=await open(), base=await open('base');
  await configure(page,{limits:{events:7,bytes:1048576,cells:80000}});
  for(const p of [base,page]){await begin(p,sum);await done(p);}
  assert.deepEqual(await product(page),await product(base));
  const log=await get(page);
  assert.equal(log.events.length,7);
  assert.equal(log.coverage.reason,'event-cap');
  assert.equal(log.execution.state,'completed');
  const storage=await page.evaluate(()=>JSON.stringify(localStorage));
  assert(!storage.includes('lite-trace/1'));
  assert(!storage.includes('coverage'));
});

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  let browser;
  const results=[];
  try{
    browser=await chromium.launch({headless:true});
    for(const {id,fn} of tests){
      const contexts=[],errors=[],unexpected=[];
      async function open(version='candidate',width=900,reducedMotion='reduce'){
        const ctx=await browser.newContext({viewport:{width,height:960},reducedMotion,timezoneId:'Asia/Tokyo'});
        contexts.push(ctx);
        const page=await ctx.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        page.on('request',request=>{
          const preexistingFont=request.url()===existingFont && request.method()==='GET' && request.resourceType()==='stylesheet';
          if(!request.url().startsWith(url) && !preexistingFont) unexpected.push(request.url());
        });
        page.setDefaultTimeout(12000);
        await page.goto(url+version+'/index.html');
        return page;
      }
      try{
        await fn(open);
        assert.deepEqual(errors,[]);
        assert.deepEqual(unexpected,[]);
        results.push({id,status:'PASS'});
      }catch(error){results.push({id,status:'FAIL',error:error.stack});}
      finally{await Promise.all(contexts.map(c=>c.close()));}
    }
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify({browser:browser.version(),assertions:count(),results},null,2)+'\n');
    console.log(JSON.stringify(results));
    if(results.some(r=>r.status==='FAIL')) process.exitCode=1;
  }finally{if(browser) await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
