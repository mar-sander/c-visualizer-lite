'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {createEngine,main,fnMain} = require('./trace-tests/engine.cjs');
const {reciprocal} = require('./tests-do1-fixtures.js');
const normalTrace = require('./trace-recorder.js');
const traceCore = require('./trace-core.js');
const functionTrace = require('./function-trace.js');
const notebook = require('./trace-ui-model.js');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const out = process.argv[4] || process.cwd();
const url = process.argv[2];
const rows = [];
const identity = {runId:1,revision:0,codeGeneration:0,inputGeneration:0};
const engine = createEngine(__dirname);
const branch = main('int mode,n;\nscanf("%d",&mode);\nif(mode==1){\nscanf("%d",&n);\nprintf("%d\\n",n);\n}else{\nprintf("SKIP\\n");\n}');
const sumInput = main('int i,n,sum=0;\nfor(i=1;i<=3;i++){\nscanf("%d",&n);\nsum=sum+n;\n}\nprintf("%d\\n",sum);');
const nested = main('int i=1,j,sum=0;\ndo{\nj=1;\ndo{\nsum=sum+i*j;\nj++;\n}while(j<=3);\ni++;\n}while(i<=2);\nprintf("%d\\n",sum);');
const math = '#include <math.h>\n'+main('double x;\nx=sin((float)1);\nprintf("%f\\n",x);');
const division = main('int a=3,b=2;\nfloat x,y;\nx=(float)a/b;\ny=(float)(a/b);\nprintf("%f\\n",x);\nprintf("%f\\n",y);');
const sumTo = fnMain('int sum_to(int n){\nint i=1,sum=0;\ndo{\nsum=sum+i;\ni++;\n}while(i<=n);\nreturn sum;\n}',
  'int result;\nresult=sum_to(5);\nprintf("%d\\n",result);');
const readValue = fnMain('float read_value(void){\nint n;\ndo{\nscanf("%d",&n);\n}while(n==0);\nreturn (float)n/2;\n}',
  'float result;\nresult=read_value();\nprintf("%f\\n",result);');
const reciprocalOutput = 'n を入力：'.repeat(3)+'4 の逆数は0.250000\n';
const fixtures = [
  ['01',reciprocal,'0\n0\n4',reciprocalOutput],
  ['02',branch,'1\n12','12\n'],
  ['02 skip',branch,'2','SKIP\n'],
  ['03',sumInput,'2\n3\n4','9\n'],
  ['04',nested,'','18\n'],
  ['05',math,'','0.841471\n'],
  ['06',division,'','1.500000\n1.000000\n'],
  ['07',sumTo,'','15\n','function'],
  ['08',readValue,'0\n3','1.500000\n','function']
];
const list = values => Array.from(values);
async function test(name,check){
  try{await check();rows.push({name,pass:true});}
  catch(error){rows.push({name,pass:false,error:error.stack});}
}
function run(code,input='',route='normal',options={},executor=engine){
  const recorder=route==='function'?functionTrace:normalTrace;
  const observer=recorder.create(identity,route==='normal'?{...traceCore.LIMITS,...options}:options);
  const capture=executor.run({code,input,route},observer,route==='function'?recorder:null);
  const log=route==='function'?recorder.finish(observer,capture.result):capture.log;
  assert(log,'TRACE validation rejected observed execution');
  return {result:capture.result,log};
}
function loopRows(log,columns=[]){
  return (log.route==='function'?functionTrace:traceCore).project(log,{table:'loops',columns}).rows;
}

async function checks(){
  for(const [id,code,input,output,route='normal'] of fixtures) await test('TEST '+id+' output and trace',()=>{
    assert.equal(engine.classify(code).route,route==='normal'?'NORMAL':'CONFIRM');
    const {result,log}=run(code,input,route);
    assert.equal(result.hasWarnings ?? !result.ok,false,JSON.stringify(result.diagnostics));
    assert.equal(result.output,output);
    assert.equal(log.execution.state ?? log.execution.status,'completed');
    if(id==='01') assert.deepEqual(loopRows(log).map(row=>row.condition),[true,true,false]);
    if(id==='04'){
      const entries=log.events.filter(e=>e.kind==='loop-enter').map(e=>e.loop);
      assert.deepEqual(entries.map(e=>[e.parent,e.parentIteration]),[[null,null],[1,1],[1,2]]);
      assert.equal(new Set(entries.map(e=>e.id)).size,3);
    }
    if(id==='06'){
      const casts=result.steps.filter(step=>step.castConversions?.length).flatMap(step=>step.castConversions);
      assert.deepEqual(list(casts.map(c=>c.sourceValue)),[3,1]);
    }
  });
  for(const [code,inputs,route] of [[reciprocal,['','0','0\n0','0\n0\n4'],'normal'],
    [branch,['','1','1\n12'],'normal'],[sumInput,['','2','2\n3','2\n3\n4'],'normal'],
    [readValue,['','0','0\n3'],'function']]){
    await test('progressive input ordinal and committed prefix '+inputs.at(-1)+' '+route,()=>{
      const results=inputs.map(input=>run(code,input,route));
      const complete=results.at(-1).log.events;
      for(const [index,{result,log}] of results.slice(0,-1).entries()){
        assert.equal(result.inputRequest.ordinal,index+1);
        assert.equal(log.execution.state ?? log.execution.status,'waiting-input');
        const count=log.events.findIndex(event=>event.kind==='input-wait');
        assert(count>=0);
        assert.deepEqual(log.events.slice(0,count),complete.slice(0,count));
        assert.equal(log.events.filter(event=>event.kind==='scanf').length,index);
      }
    });
  }
  await test('mixed normal loops, arrays and innermost break',()=>{
    const code=main('int i=0,j=0,a[2]={5,9},s=0;\nif(1){\ndo{\nfor(j=0;j<2;j++){\ns=s+a[(int)(0.5+j)];\nbreak;\n}\nwhile(j<1){\nj++;\n}\ni++;\n}while(i<2);\n}\nprintf("%d",s);');
    const {result,log}=run(code);
    assert.equal(result.output,'10',JSON.stringify(result.diagnostics));
    assert.equal(log.events.filter(e=>e.kind==='break').length,2);
    assert.equal(log.events.filter(e=>e.kind==='loop-enter').length,5);
    assert.equal(notebook.create(log,code).visits.length,5);
  });
  await test('do-while break has a row without a condition result',()=>{
    const code=main('int n=0;\ndo{\nn++;\nif(n==2){\nbreak;\n}\n}while(1);');
    const {log}=run(code);
    const observed=loopRows(log,['main:n']);
    assert.deepEqual(observed.map(row=>row.condition),[true,null]);
    assert.equal(observed[1].bodyAfter['main:n'].value,2);
    assert.equal(observed[1].conditionAt.state,'not-evaluated');
    const model=notebook.create(log,code);
    assert.equal(model.page(model.roots[0]).rows.length,2);
  });
  await test('Function Assist mixed nested scopes and post-test observations',()=>{
    const code=fnMain('int demo(void){\nint i=0,j=0,s=0;\ndo{\nfor(j=0;j<2;j++){\ns=s+1;\n}\nwhile(j<3){\nj++;\n}\ni++;\n}while(i<2);\nreturn s;\n}', 'int n;\nn=demo();\nprintf("%d",n);');
    const {result,log}=run(code,'','function');
    assert.equal(result.output,'4',JSON.stringify(result.diagnostics));
    const groups=log.events.filter(event=>event.kind==='loop-enter');
    assert.equal(groups.length,5);
    assert(new Set(groups.slice(1).map(event=>event.loop.parent)).has(groups[0].loop.visitId));
    assert.equal(loopRows(log).filter(row=>row.source.kind==='while' && row.end==='body-end').length,2);
  });
  await test('cast arguments, rounding, return and scoped float destination',()=>{
    const code=fnMain('float convert(double n){\nreturn (float)n;\n}',
      'float result;\nresult=convert((float)(double)16777217);\nprintf("%f",result);');
    const {result,log}=run(code,'','function');
    assert(result.ok,JSON.stringify(result.diagnostics));
    assert.equal(result.output,'16777216.000000');
    assert.equal(log.events.find(e=>e.kind==='call').call.bindings[0].source[0],'float');
  });
  await test('failed casts leave previous value and prevent subsequent execution',()=>{
    for(const expr of ['(int)9007199254740992.0','(float)(1.0/0.0)','(double)','(long)2']){
      const {result}=run(main('int n=7;\nn='+expr+';\nprintf("UNREACHED");'));
      assert(result.hasWarnings);
      assert.equal(result.output,'');
      assert.equal(new Map(result.variables).get('n'),'7');
    }
  });
  await test('nested scanf faults propagate without loop completion',()=>{
    const normal=main('int n=0;\nfor(n=0;n<2;n++){\ndo{\nscanf("%d",&n);\n}while(0);\n}\nprintf("UNREACHED");');
    const a=run(normal,'bad');
    assert.equal(a.result.executionStop.stopKind,'input-error');
    assert.equal(a.result.output,'');
    assert.equal(a.log.events.filter(e=>e.kind==='body-end').length,0);
    const b=run(readValue,'0\nbad','function');
    assert.equal(b.result.status,'error');
    assert.equal(b.result.diagnostics[0].functionName,'read_value');
    assert(b.result.diagnostics[0].callLineNo);
    assert(!b.result.steps.some(s=>s.functionEvent==='return-assign'));
  });
  await test('iteration, execution-record and trace caps are enforced under replay',()=>{
    const zeros=Array(499).fill('0').join('\n');
    assert.equal(run(reciprocal,zeros).result.inputRequest.ordinal,500);
    const a=run(reciprocal,zeros+'\n0\n4');
    assert.equal(a.result.executionStop.stopKind,'safety-limit');
    assert.equal(a.log.events.filter(e=>e.kind==='scanf').length,500);
    const b=run(sumInput,'2\n3\n4','normal',{events:8});
    assert.equal(b.log.coverage.reason,'event-cap');
    assert.equal(b.result.output,'9\n');
    const short = createEngine(__dirname,{limits:{steps:20},coreLimits:{steps:16}});
    const c=run(reciprocal,'0\n0\n0\n0\n4','normal',{},short);
    assert.equal(c.result.executionStop.stopKind,'recording-budget');
    const d=run(readValue,'0\n0\n0\n0\n3','function',{events:8},short);
    assert.equal(d.result.status,'safety-stop');
    assert.equal(d.log.coverage.reason,'event-cap');
  });
  const cc=spawnSync('gcc',['--version'],{encoding:'utf8'});
  if(cc.status!==0){
    rows.push({name:'Native reference compiler',skip:true,reason:'gcc unavailable'});
  }else for(const [id,code,input,output] of fixtures){
    await test('gcc defined C reference '+id,()=>{
      const prefix=path.join(out,'native-'+id.replace(' ','-'));
      fs.writeFileSync(prefix+'.c',code);
      const compiled=spawnSync('gcc',['-std=c17',prefix+'.c','-lm','-o',prefix],{encoding:'utf8'});
      assert.equal(compiled.status,0,compiled.stderr);
      const reference=spawnSync(prefix,{input:input+'\n',encoding:'utf8',timeout:3000});
      assert.equal(reference.status,0,reference.stderr);
      assert.equal(reference.stdout,output);
    });
  }
  if(!url) return;
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  try{
    for(const device of [
      {viewport:{width:1366,height:900}},
      {viewport:{width:393,height:873},isMobile:true,hasTouch:true,deviceScaleFactor:2.75}
    ]) await test('HTTP RUN, INPUT, STEP and TRACE at '+device.viewport.width,async()=>{
      const context=await browser.newContext({...device,reducedMotion:'reduce'});
      try{
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(url);
        await page.evaluate(code=>document.querySelector('.CodeMirror').CodeMirror.setValue(code),readValue);
        await page.locator('#visualize').click();
        await page.locator('.function-assist-accept').click({timeout:5000});
        const waiting=page.locator('.function-input-waiting .waiting-state');
        await waiting.waitFor({timeout:5000});
        const send=async text=>{
          await page.locator('#scanfInput').fill(text);
          await page.locator('#input-submit').click();
        };
        await send('0');
        await page.waitForFunction(()=>document.querySelector('.function-input-waiting .waiting-state')?.textContent.includes('2個目'));
        await send('0\n3');
        await page.locator('.result-flow-button').waitFor({timeout:8000});
        assert.equal(await page.locator('.result-value .input-notation').count(),2);
        await page.locator('.result-flow-button').click();
        await page.locator('.trace-disclosure').filter({hasText:'read_value'}).click({timeout:8000});
        await page.locator('.trace-visit tbody tr').last().waitFor({timeout:8000});
        assert.deepEqual(await page.locator('.trace-visit tbody tr').evaluateAll(rs=>rs.map(row=>row.dataset.result)),['yes','no']);
        const content=await page.locator('.trace-visit').innerText();
        assert(content.includes('DO-WHILE') && content.includes('後判定時'));
        await page.evaluate(()=>{
          activeStep=currentSteps.findIndex(step=>step.functionEvent==='return');
          renderStep();
        });
        assert((await page.locator('.function-assist-step').innerText()).includes('明示変換'));
        assert.deepEqual(errors,[]);
      }finally{await context.close();}
    });
  }finally{await browser.close();}
}
checks().catch(error=>rows.push({name:'Runner',pass:false,error:error.stack})).finally(()=>{
  const skipped=rows.filter(row=>row.skip).length;
  const total=rows.length-skipped;
  const passed=rows.filter(row=>row.pass).length;
  const failed=total-passed;
  fs.writeFileSync(path.join(out,'L-DO2-integration.json'),JSON.stringify({total,passed,failed,skipped,rows},null,2)+'\n');
  process.exitCode=failed?1:0;
});
