'use strict';

const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const {createEngine,main}=require('./trace-tests/engine.cjs');
const Trace=require('./trace-recorder.js');
const Core=require('./trace-core.js');

const [url, , out]=process.argv.slice(2);
const exe=path.join(out,'normal-reference');
const rows=[], pageErrors=[];
const engine=createEngine(__dirname);
const gcd=String.raw`#include <stdio.h>

int main(void)
{
    int a = 520, b = 1;

    while (a != b) {
        if (a > b)
            a = a - b;
        else
            b = b - a;
    }

    printf("%d\n", a);
    return 0;
}
`;
const series=String.raw`#include <stdio.h>

int main(void)
{
    int i = 1, total = 0;

    while (i <= 1000) {
        if (i % 2 == 0)
            total += i;
        else
            total -= i;

        printf("%d : %d\n", i, total);
        i++;
    }

    return 0;
}
`;
const supplied=[
  ['GCD',gcd,gcd.replace('if (a > b)\n            a = a - b;\n        else\n            b = b - a;',
    'if (a > b) {\n            a = a - b;\n        } else {\n            b = b - a;\n        }'),[['a','20'],['b','1']]],
  ['1000 lines',series,series.replace('if (i % 2 == 0)\n            total += i;\n        else\n            total -= i;',
    'if (i % 2 == 0) {\n            total += i;\n        } else {\n            total -= i;\n        }'),[['i','501'],['total','250']]]
];
function native(code){
  const compile=spawnSync('gcc',['-std=c11','-x','c','-','-o',exe],{input:code,encoding:'utf8',timeout:5000});
  assert.equal(compile.status,0,compile.stderr || compile.error?.message);
  const run=spawnSync(exe,[],{encoding:'utf8',timeout:2500});
  assert.equal(run.status,0,run.stderr || run.error?.message);
  return run.stdout;
}
function observed(code){
  const {result,log}=engine.run({code},Trace.create({runId:1,revision:0,codeGeneration:0,inputGeneration:0}));
  const record=Core.parse(JSON.stringify(log));
  return {result,record};
}
async function check(name,fn){
  try{rows.push({name,pass:true,...await fn()});}
  catch(error){rows.push({name,pass:false,error:error.stack});}
}

(async()=>{
  const pairs=[
    ['inline while, for and post-test', 'int i=0,j=0;\nfor(i=0;i<3;i++) j++;\nwhile(j<5) j++;\ndo j++; while(j<6);',
      'int i=0,j=0;\nfor(i=0;i<3;i++){\nj++;\n}\nwhile(j<5){\nj++;\n}\ndo {\nj++;\n} while(j<6);','j'],
    ['nested single if','int x=0;\nif(x==0){\nif(x==0)\nx=1;\n}',
      'int x=0;\nif(x==0){\nif(x==0){\nx=1;\n}\n}','x'],
    ['else with a single statement on the next line','int x=0;\nif(x==1){\nx=1;\n}else\nx=2;',
      'int x=0;\nif(x==1){\nx=1;\n}else{\nx=2;\n}','x'],
    ['while with a single statement on the next line','int i=0;\nwhile(i<2)\ni++;',
      'int i=0;\nwhile(i<2){\ni++;\n}','i'],
    ['same-line nested for owns each counter','int i=0,j=0,n=0;\nfor(i=0;i<2;i++) for(j=0;j<3;j++) n++;',
      'int i=0,j=0,n=0;\nfor(i=0;i<2;i++){\nfor(j=0;j<3;j++){\nn++;\n}\n}','n'],
    ['nearest if wins independent of indentation','int i=0;\nif(1)\n  if(0) i=3;\nelse i=9;',
      'int i=0;\nif(1){\nif(0){\ni=3;\n}else{\ni=9;\n}\n}','i'],
    ['mixed if chain and misleading comment', 'int i=0;\nif(0){ i=2; } else if(0)\n\n/* } if(1); */ i=3;\nelse i=4;',
      'int i=0;\nif(0){\ni=2;\n}else if(0){\ni=3;\n}else{\ni=4;\n}','i'],
    ['break and literal boundaries', "int i=0;\nwhile(i<4){\ni++;\nif(i==2) break;\n}\nif(';'!='}') printf(\"else ; { }\");",
      "int i=0;\nwhile(i<4){\ni++;\nif(i==2){\nbreak;\n}\n}\nif(';'!='}'){\nprintf(\"else ; { }\");\n}",'i']
  ];
  for(const [name,body,braced,value] of pairs) await check(name,()=>{
    const suffix='\nprintf("%d",'+value+');';
    const source=main(body+suffix), reference=main(braced+suffix);
    const expected=native(reference);
    assert.equal(native(source),expected);
    const normal=observed(source), prior=observed(reference);
    assert.equal(normal.result.hasWarnings,false);
    assert.equal(normal.result.output,expected);
    assert.equal(prior.result.output,expected);
    assert.deepEqual(normal.result.variables,prior.result.variables);
    assert(normal.result.steps.every(step=>step.lineNo<=source.split('\n').length));
    const rows=Core.project(normal.record,{table:'statements'}).rows;
    assert(rows.every(row=>row.line<=source.split('\n').length));
    return {stdout:expected};
  });
  for(const [name,body] of [
    ['empty loop body stays unsupported','while(0);\nprintf("AFTER");'],
    ['do tail without semicolon','int i=0;\ndo i++; while(i<2)\nprintf("AFTER");'],
    ['declaration is not a single C statement','if(1) int x=2;'],
    ['orphan else','else printf("INVALID");']
  ]) await check(name,()=>{
    const result=engine.run({code:main(body)}).result;
    assert(result.hasWarnings);
    assert(!result.output.includes('INVALID'));
    if(!name.includes('declaration')) assert(!result.output.includes('AFTER'));
  });

  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:950},reducedMotion:'reduce'});
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.goto(url);
    for(const [name,source,reference,expectedVars] of supplied) await check(name,async()=>{
      const nativeOutput=native(source);
      assert.equal(native(reference),nativeOutput);
      let braced;
      for(const [kind,code] of [['braced',reference],['original',source]]){
        await page.evaluate(source=>editor.setValue(source),code);
        await page.locator('#visualize').click();
        assert.equal(await page.evaluate(()=>editor.getValue()),code);
        const actual=await page.evaluate(()=>{
          const state=window.cVisualizerLiteResult;
          const {record}=LiteTraceProjection.getCurrentTrace();
          const info=LiteTraceProjection.describeTrace(record);
          const observations=LiteTraceProjection.projectTrace(record,{table:'statements'}).data.rows;
          return {stop:state.executionStop,output:state.output,variables:state.variables,
            last:state.steps.filter(step=>step.stepKind!=='safety-stop').at(-1).variablesAtStep,
            traceStop:info.execution,traceCoverage:info.coverage,count:record.events.length,
            rows:observations.filter(row=>row.kind==='loop-condition').slice(-1).map(row=>({line:row.line,next:row.decision.next}))};
        });
        assert.equal(actual.stop.stopKind,'safety-limit');
        assert.equal(actual.traceStop.reason,'safety-limit');
        assert.equal(actual.stop.lineNo,actual.traceStop.line);
        assert(nativeOutput.startsWith(actual.output));
        assert.deepEqual(actual.variables,expectedVars);
        assert.deepEqual(actual.last,expectedVars);
        assert(actual.count>0);
        assert.deepEqual(actual.rows,[{line:7,next:'limit'}]);
        if(kind==='braced') braced=actual;
        else assert.equal(actual.output,braced.output);
        await page.locator('.partial-open-button').click();
        assert.match(await page.locator('.partial-status').innerText(),/反復回数の上限（7行目付近）/);
        await page.getByRole('button',{name:'TRACE TABLE',exact:true}).click();
        assert.match(await page.locator('.trace-visit h3').first().innerText(),/WHILE/);
        assert.equal(await page.locator('.trace-visit-caption small').first().textContent(),'7行目');
        await page.getByRole('button',{name:'STEP 1へ →',exact:true}).click();
        await page.locator('#step-slider').fill(await page.locator('#step-slider').getAttribute('max'));
        assert.equal(await page.locator('.step-code code').textContent(),code.split('\n')[6]);
        assert(await page.locator('#step-next').isDisabled());
        assert.equal(await page.evaluate(()=>historyEntries[0].code),code);
        await page.locator('#history-open').click();
        await page.locator('.history-item-select').first().click();
        await page.locator('.history-restore').click();
        assert.equal(await page.evaluate(()=>editor.getValue()),code);
        if(kind==='original') return {stdoutCharacters:actual.output.length,variables:actual.variables,observations:actual.count,trace:actual.traceCoverage};
      }
    });
  }finally{
    await browser.close();
    fs.rmSync(exe,{force:true});
    fs.writeFileSync(path.join(out,'braceless-normal.json'),JSON.stringify({
      total:rows.length,passed:rows.filter(row=>row.pass).length,failed:rows.filter(row=>!row.pass).length,rows,pageErrors
    },null,2)+'\n');
  }
  if(rows.some(row=>!row.pass)||pageErrors.length) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
