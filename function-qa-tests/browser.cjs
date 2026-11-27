'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {pathToFileURL}=require('node:url');
const {checks}=require('./oracle.cjs'), {main,fnMain}=require('./engine.cjs');
const {originals}=require('./research-cases.cjs'),{chromium}=require('./playwright-shim.cjs');
const {assert,count}=checks();
const [source,out,preview,sha]=process.argv.slice(2);
if(!out) throw Error('Usage: node browser.cjs CANDIDATE EVIDENCE [PREVIEW.html COMMIT]');
const root=path.resolve(source);
const data=fnMain('int f(int p,int q){return p+q;}',
  'int a,b,result;\nprintf("A ");\nscanf("%d",&a);\nprintf("B ");\nscanf("%d",&b);\nresult=f(a,b);\nprintf("sum=%d\\n",result);');
const snapshotCase=originals.find(r=>r.id.startsWith('snapshot')).code;
const outputCase=originals.find(r=>r.id.startsWith('output')).code;
const server=http.createServer((req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1');
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
    if(!file.startsWith(root+path.sep)) return res.writeHead(403).end();
    const type={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mp4':'video/mp4'}[path.extname(file)];
    let bytes=fs.readFileSync(file);
    if(url.pathname==='/function-execution-core.js' && req.headers['x-funcqa-small-recording']==='1'){
      const expected='steps:5000, variablesPerFrame:128';
      const text=bytes.toString('utf8');
      if(!text.includes(expected)) throw Error('Missing isolated core budget anchor');
      bytes=Buffer.from(text.replace(expected,'steps:7, variablesPerFrame:128'));
    }
    res.writeHead(200,{'Content-Type':type||'application/octet-stream'}).end(bytes);
  }catch(_error){res.writeHead(404).end();}
});
const fixtures=[];
const add=(id,test)=>fixtures.push({id,test});
async function run(page,code,input=''){
  await page.evaluate(({source,input})=>{editor.setValue(source);scanfInput.value=input;runCode();},{source:code,input});
}
async function accept(page){
  await page.locator('.function-assist-accept').click();
  await settle(page);
}
async function settle(page){
  await page.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
}
async function input(page,value){
  await page.evaluate(value=>{
    scanfInput.value=value;
    scanfInput.dispatchEvent(new Event('input',{bubbles:true}));
    submitInput();
  },value);
  await settle(page);
}
async function instrumentHistory(page){
  await page.evaluate(()=>{
    window.attemptedQaHistory=[];
    const save=saveHistory;
    saveHistory=(code,kind,result,warnings)=>{
      window.attemptedQaHistory.push({kind,output:result.output,variables:result.variables,warnings});
      return save(code,kind,result,warnings);
    };
  });
}
for(const width of [390,900,1440]){
  add('function/normal-session-'+width,async open=>{
    const page=await open(width);
    await run(page,data);await accept(page);
    assert.equal(await page.evaluate(()=>functionAssistAttempt.lastWaiting.inputRequest.ordinal),1);
    await input(page,'4');
    assert.equal(await page.evaluate(()=>functionAssistAttempt.lastWaiting.inputRequest.ordinal),2);
    await input(page,'4\n4');
    const prepared=await page.evaluate(()=>functionAssistResult);
    assert.equal(prepared.output,'A B sum=8\n');
    assert.equal(prepared.steps.filter(s=>s.functionEvent==='scanf').length,2);
    assert.equal(prepared.steps.find(s=>s.functionEvent==='return').scopesAtStep[1].scopeId,'f#1');
    await page.locator('.result-flow-button').click();
    await page.locator('#step-next').click();
    await page.locator('#step-prev').click();
    assert.equal(await page.evaluate(()=>activeStep),0);
    assert.deepEqual(await page.evaluate(()=>functionAssistResult),prepared);
    await input(page,'7\n5');
    assert.equal(await page.evaluate(()=>functionAssistResult.output),'A B sum=12\n');
    await page.evaluate(()=>{selectedHistoryId=historyEntries[0].id;renderHistory();historyDialog.showModal();});
    await page.locator('.history-restore').click();
    assert.equal(await page.evaluate(()=>scanfInput.value),'');
    assert.equal(await page.evaluate(()=>functionAssistResult),null);
    await run(page,main('int x=2;\nprintf("%d",x);'));await settle(page);
    assert.equal(await page.evaluate(()=>cVisualizerLiteResult.output),'2');
    assert.equal(await page.evaluate(()=>functionAssistResult),null);
  });
}
add('function/stop-snapshot-history-keeps-committed-value',async open=>{
  const page=await open(390);
  await instrumentHistory(page);await run(page,snapshotCase);await accept(page);
  const received=await page.evaluate(()=>({
    attempt:functionAssistAttempt.status,entry:historyEntries[0],saved:attemptedQaHistory.at(-1),
    steps:currentSteps.length,feedback:$('feedback').textContent
  }));
  assert.equal(received.attempt,'ERROR');
  assert.equal(received.entry.kind,'check');
  assert.deepEqual(received.entry.variables.find(x=>x[0]==='v0'),['v0','326']);
  assert.deepEqual(received.saved.variables,received.entry.variables);
  assert.equal(received.steps,0);
  assert(received.entry.warnings.join().includes('331'));
  await run(page,data,'9\n2');await accept(page);
  assert.equal(await page.evaluate(()=>functionAssistResult.output),'A B sum=11\n');
});
add('function/stop-stdout-lock-protection',async open=>{
  const page=await open(1440);
  await instrumentHistory(page);
  await run(page,data,'3\n4');await accept(page);
  await page.evaluate(()=>{historyEntries[0].locked=true;persistHistory();});
  const history=await page.evaluate(()=>historyEntries);
  await run(page,outputCase);await accept(page);
  const received=await page.evaluate(()=>({attempt:functionAssistAttempt.status,last:attemptedQaHistory.at(-1),history:historyEntries,
    label:$('feedback').textContent}));
  assert.equal(received.attempt,'ERROR');
  assert.equal(received.last.kind,'check');
  assert.equal(received.last.output,(' '.repeat(63)+'0').repeat(62*16));
  // Existing history import cap is 60,000 characters, so this check entry stays out.
  assert.deepEqual(received.history,history);
  assert(received.label.includes('保存できませんでした'));
});
add('function/input-reanalysis-cannot-skip-budget',async open=>{
  const page=await open(900,true);
  await instrumentHistory(page);
  const code=fnMain('int f(int a,int b){return a+b;}',
    'int a,b,x;\nscanf("%d",&a);\nprintf("a=%d",a);\nscanf("%d",&b);\nprintf("b=%d",b);\nx=f(a,b);');
  await run(page,code);await accept(page);
  assert.equal(await page.evaluate(()=>functionAssistAttempt.lastWaiting.inputRequest.ordinal),1);
  await input(page,'9');
  assert.equal(await page.evaluate(()=>functionAssistAttempt.lastWaiting.inputRequest.ordinal),2);
  await input(page,'9\n2');
  const stopped=await page.evaluate(()=>attemptedQaHistory.at(-1));
  assert.equal(await page.evaluate(()=>functionAssistAttempt.status),'ERROR');
  assert.equal(stopped.output,'a=9');
  assert.deepEqual(stopped.variables,[['a','9'],['b','2'],['x','未初期化']]);
  await run(page,code,'9\n2');await accept(page);
  assert.deepEqual(await page.evaluate(()=>attemptedQaHistory.at(-1)),stopped);
});
add('function/confirmation-cancel-repeat',async open=>{
  const page=await open(900);
  await run(page,data,'2\n3');
  await page.locator('.function-assist-cancel').click();
  assert.equal(await page.evaluate(()=>functionAssistResult),null);
  assert.equal(await page.evaluate(()=>historyEntries.length),0);
  await run(page,data,'2\n3');await accept(page);
  assert.equal(await page.evaluate(()=>functionAssistResult.output),'A B sum=5\n');
});
if(preview) for(const width of [390,900,1440]) add('preview/file-'+width,async open=>{
  const page=await open(width,false,pathToFileURL(path.resolve(preview)).href);
  assert.equal(await page.locator('meta[name="source-commit"]').getAttribute('content'),sha);
  assert.equal(await page.evaluate(()=>document.querySelector('video source').src.startsWith('data:video/mp4;base64,')),true);
  await run(page,data,'3\n4');await accept(page);
  assert.equal(await page.evaluate(()=>functionAssistResult.output),'A B sum=7\n');
  await page.locator('.result-flow-button').click();
  await page.locator('#step-next').click();
  assert.equal(await page.evaluate(()=>activeStep),1);
  await run(page,snapshotCase);await accept(page);
  assert.equal(await page.evaluate(()=>functionAssistAttempt.status),'ERROR');
  assert.deepEqual(await page.evaluate(()=>historyEntries[0].variables.find(v=>v[0]==='v0')),['v0','326']);
});
(async()=>{
  await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
  const base='http://127.0.0.1:'+server.address().port+'/index.html';
  const rows=[];
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    for(const {id,test} of fixtures){
      const contexts=[],errors=[];
      const open=async(width,small=false,url=base)=>{
        const context=await browser.newContext({viewport:{width,height:980},reducedMotion:'reduce',timezoneId:'Asia/Tokyo',
          ...(small?{extraHTTPHeaders:{'x-funcqa-small-recording':'1'}}:{})});
        contexts.push(context);
        const page=await context.newPage();
        page.setDefaultTimeout(10000);
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(url);
        return page;
      };
      try{await test(open);assert.deepEqual(errors,[]);rows.push({id,status:'PASS'});}
      catch(error){rows.push({id,status:'FAIL',error:error.stack});}
      finally{await Promise.all(contexts.map(c=>c.close()));}
    }
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify({browser:browser.version(),assertions:count(),rows},null,2)+'\n');
    console.log(JSON.stringify(rows));
    if(rows.some(r=>r.status==='FAIL')) process.exitCode=1;
  }finally{if(browser)await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
