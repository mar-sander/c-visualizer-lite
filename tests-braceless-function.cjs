'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const [url, , out] = process.argv.slice(2);
const program = (body, main = 'int result;\nresult=f();\nprintf("%d\\n",result);') =>
  '#include <stdio.h>\nint f(void){\n' + body + '\n}\nint main(void){\n' + main + '\nreturn 0;\n}';
const rows = [], pageErrors = [];

function native(code, input){
  const file=path.join(out,'braceless-reference');
  const compile=spawnSync('gcc',['-std=c11','-x','c','-','-o',file],{input:code,encoding:'utf8',timeout:5000});
  assert.equal(compile.status,0,compile.stderr || compile.error?.message);
  const run=spawnSync(file,[],{input:input+'\n',encoding:'utf8',timeout:2500});
  assert.equal(run.status,0,run.stderr || run.error?.message);
  return run.stdout;
}

const pairs=[
  ['if, else-if, else and comments',
    'int i=2;\nif(i==0) i=4;\nelse if(i==1) i=5;\nelse /* } else ; */ i=6;\nreturn i;',
    'int i=2;\nif(i==0){i=4;}\nelse if(i==1){i=5;}\nelse {i=6;}\nreturn i;'],
  ['dangling else binds the nearest if',
    'int i=0;\nif(1)\n  if(0) i=4;\nelse i=5;\nreturn i;',
    'int i=0;\nif(1){if(0){i=4;}else{i=5;}}\nreturn i;'],
  ['direct for and direct while',
    'int i=0, n=0;\nfor(i=0;i<3;i++)\n\n  n++;\nwhile(n<6) n++;\nreturn n;',
    'int i=0, n=0;\nfor(i=0;i<3;i++){n++;}\nwhile(n<6){n++;}\nreturn n;'],
  ['do with nested if and trailing while',
    'int i=0;\ndo if(i==0) i++; else i=i+2;\nwhile(i<4);\nreturn i;',
    'int i=0;\ndo {if(i==0){i++;}else{i=i+2;}}\nwhile(i<4);\nreturn i;'],
  ['break binds loop, literals keep their boundaries',
    'int i=0;\nwhile(i<5){\n  i++;\n  if(i==3) if(\';\'!=\'}\') break;\n}\nreturn i;',
    'int i=0;\nwhile(i<5){\n  i++;\n  if(i==3){if(\';\'!=\'}\'){break;}}\n}\nreturn i;',
    'int result;\nresult=f();\nif(result>0) printf("else } ; %d\\n",result);',
    'int result;\nresult=f();\nif(result>0){printf("else } ; %d\\n",result);}'],
  ['scanf body with a following statement',
    'int i=0,n=0;\nfor(i=0;i<1;i++) scanf("%d",&n);\nreturn n;',
    'int i=0,n=0;\nfor(i=0;i<1;i++){scanf("%d",&n);}\nreturn n;',
    undefined,undefined,'8']
];

async function check(name, exercise){
  try{
    const data=await exercise();
    rows.push({name,pass:true,...data});
  }catch(error){
    rows.push({name,pass:false,error:error.stack});
  }
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:950},reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>pageErrors.push(e.message));
    await page.goto(url);
    async function run(code,input=''){
      await page.evaluate(({code,input})=>{
        editor.setValue(code);
        scanfInput.value=input;
        scanfInput.dispatchEvent(new Event('input',{bubbles:true}));
      },{code,input});
      await page.locator('#visualize').click();
      const accept=page.locator('.function-assist-accept');
      if(await accept.count()) await accept.click();
      await page.waitForFunction(()=>!pendingRunSuccess && !pendingInputInjection && !resultReveal);
      assert.equal(await page.evaluate(()=>editor.getValue()),code);
    }
    for(const [name,body,braced,main,bracedMain,input=''] of pairs){
      await check(name,async()=>{
        const code=program(body,main),reference=program(braced,bracedMain ?? main);
        const expected=native(reference,input);
        assert.equal(native(code,input),expected);
        await run(reference,input);
        const prior=await page.evaluate(()=>({output:finalState?.output,variables:finalState?.variables}));
        assert.equal(prior.output,expected);
        await run(code,input);
        const current=await page.evaluate(()=>({output:finalState?.output,variables:finalState?.variables}));
        assert.deepEqual(current,prior);
        assert.equal(await page.locator('.partial-status').count(),0);
        return {stdout:current.output};
      });
    }

    await check('call in an if condition and math in a single statement',async()=>{
      const code='#include <math.h>\n'+program('return 1;',
        'int i=0;\nif(f()) i=(int)sqrt(4);\nprintf("%d\\n",i);');
      await run(code);
      assert.equal(await page.locator('.result-value').textContent(),native(code,''));
    });

    await check('braceless function loop safety stop retains the observed prefix',async()=>{
      const code=program('int i=0;\nwhile(1) i++;\nreturn i;');
      await run(code);
      await page.locator('.partial-open-button').click();
      assert.match(await page.locator('.partial-status').innerText(),/反復回数の上限/);
      await page.getByRole('button',{name:'TRACE TABLE',exact:true}).click();
      assert.equal(await page.locator('.trace-notebook').count(),1);
      await page.getByRole('button',{name:'STEP 1へ →',exact:true}).click();
      await page.locator('#step-slider').fill(await page.locator('#step-slider').getAttribute('max'));
      assert.equal(await page.locator('#step-next').isDisabled(),true);
      assert.equal(await page.evaluate(()=>currentSteps.at(-1).loopDecision.next),'limit');
    });

    await check('owned lines, TRACE and restored source',async()=>{
      const code=program('int i=0;\nwhile(i<3)\n  i++;\nreturn i;');
      await run(code);
      const captured=await page.evaluate(()=>{
        const loop=LiteTraceProjection.getCurrentTrace().record;
        const events=loop.events.filter(e=>e.kind==='loop-condition');
        return {lines:events.map(e=>e.line),states:events.map(e=>e.decision.result),
          body:currentSteps.findIndex(step=>step.functionEvent==='update')};
      });
      assert.deepEqual(captured.lines,[4,4,4,4]);
      assert.deepEqual(captured.states,[true,true,true,false]);
      await page.getByRole('button',{name:'TRACE TABLE',exact:true}).click();
      await page.getByRole('button',{name:'STEP 1へ →',exact:true}).click();
      await page.locator('#step-slider').fill(String(captured.body+1));
      assert.equal(await page.locator('.step-code code').textContent(),'  i++;');
      await page.locator('#history-open').click();
      await page.locator('.history-restore').click();
      assert.equal(await page.evaluate(()=>editor.getValue()),code);
    });

    await check('function INPUT resumes the single loop body',async()=>{
      const code=program('int i=0,n=0;\nfor(i=0;i<1;i++) scanf("%d",&n);\nreturn n;');
      await run(code);
      assert.equal(await page.locator('.waiting-state').count(),1);
      await page.locator('#scanfInput').fill('7');
      await page.locator('#input-submit').click();
      await page.waitForFunction(()=>finalState?.output==='7\n');
      assert.equal(await page.evaluate(()=>editor.getValue()),code);
    });

    for(const [name,body,error,line] of [
      ['missing do semicolon','int i=0;\ndo i++;\nwhile(i<3)\nreturn i;','DO_TAIL',5],
      ['empty controlled statement','int i=0;\nif(1);\nreturn i;','BLOCK_FORM',4],
      ['local declaration in an unbraced branch','int i=0;\nif(1) int x=2;\nreturn i;','LOCAL_BLOCK_DECLARATION',4]
    ]){
      await check(name,async()=>{
        await run(program(body));
        assert.equal(await page.locator('.failure-state').count(),1);
        const marked=await page.evaluate(()=>[...errorLines]);
        assert(marked.includes(line-1));
        // Check the pre-execution engine verdict without running user statements again in the UI.
        const result=await page.evaluate(code=>FunctionExecutionCore.execute(code,{input:''}),program(body));
        assert.equal(result.diagnostics[0].code,error);
        assert.equal(result.diagnostics[0].lineNo,line);
        assert.equal(result.output,'');
      });
    }
  }finally{
    await browser.close();
    fs.rmSync(path.join(out,'braceless-reference'),{force:true});
    fs.writeFileSync(path.join(out,'braceless-function.json'),JSON.stringify({
      total:rows.length,passed:rows.filter(row=>row.pass).length,
      failed:rows.filter(row=>!row.pass).length,pageErrors,rows
    },null,2)+'\n');
  }
  if(rows.some(row=>!row.pass)||pageErrors.length) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
