'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

// Original sources captured from the accepted FA1 product menu.
const previousSamples = [
  {
    "id": "all",
    "label": "四則演算まとめ",
    "source": "#include <stdio.h>\n\nint main(void){\n    int a = 10;\n    int b = 3;\n    int add = a + b;\n    int sub = a - b;\n    int mul = a * b;\n    int div = a / b;\n    printf(\"%d %d %d %d\\n\", add, sub, mul, div);\n    return 0;\n}"
  },
  {
    "id": "precedence",
    "label": "括弧と計算順序",
    "source": "#include <stdio.h>\n\nint main(void){\n    int x = 2 + 3 * 4;\n    int y = (2 + 3) * 4;\n    printf(\"%d %d\\n\", x, y);\n    return 0;\n}"
  },
  {
    "id": "scanfTwo",
    "label": "2つの数を入力する",
    "source": "#include <stdio.h>\n\nint main(void){\n    int a, b;\n    int sum;\n\n    printf(\"1つ目の数は？ \");\n    scanf(\"%d\", &a);\n    printf(\"2つ目の数は？ \");\n    scanf(\"%d\", &b);\n\n    sum = a + b;\n    printf(\"合計は%dです\\n\", sum);\n\n    return 0;\n}"
  },
  {
    "id": "ifBasic",
    "label": "if文の基本",
    "source": "#include <stdio.h>\n\nint main(void){\n    int x = 8;\n\n    if(x > 5){\n        printf(\"5より大きいです\\n\");\n    }\n\n    printf(\"判定終了\\n\");\n    return 0;\n}"
  },
  {
    "id": "ifElse",
    "label": "if〜else文",
    "source": "#include <stdio.h>\n\nint main(void){\n    int score = 75;\n\n    if(score >= 60){\n        printf(\"合格です\\n\");\n    }else{\n        printf(\"不合格です\\n\");\n    }\n\n    return 0;\n}"
  },
  {
    "id": "scanfIf",
    "label": "入力して条件判定",
    "source": "#include <stdio.h>\n\nint main(void){\n    int score;\n\n    printf(\"点数を入力してください: \");\n    scanf(\"%d\", &score);\n\n    if(score >= 60){\n        printf(\"合格です\\n\");\n    }else{\n        printf(\"不合格です\\n\");\n    }\n\n    return 0;\n}"
  },
  {
    "id": "arrayBasic",
    "label": "配列の基本",
    "source": "#include <stdio.h>\n\nint main(void){\n    int a[3] = {10, 20, 30};\n    a[1] = 50;\n    printf(\"%d\\n\", a[1]);\n    return 0;\n}"
  },
  {
    "id": "arrayFor",
    "label": "配列とfor文",
    "source": "#include <stdio.h>\n\nint main(void){\n    int a[5] = {0};\n    int i;\n\n    for(i = 0; i < 5; i++){\n        a[i] = i * 10;\n        printf(\"%d\\n\", a[i]);\n    }\n    return 0;\n}"
  },
  {
    "id": "forBasic",
    "label": "for文の基本",
    "source": "#include <stdio.h>\n\nint main(void){\n    int i;\n    for(i = 1; i <= 5; i++){\n        printf(\"%d \", i);\n    }\n    printf(\"\\n\");\n    return 0;\n}"
  },
  {
    "id": "whileBasic",
    "label": "while文の基本",
    "source": "#include <stdio.h>\n\nint main(void){\n    int i = 1;\n    while(i <= 5){\n        printf(\"%d \", i);\n        i++;\n    }\n    printf(\"\\n\");\n    return 0;\n}"
  },
  {
    "id": "nestedFor",
    "label": "二重ループの基本",
    "source": "#include <stdio.h>\n\nint main(void){\n    int i, j;\n    for(i = 1; i <= 3; i++){\n        for(j = 1; j <= 4; j++){\n            printf(\"(%d,%d) \", i, j);\n        }\n        printf(\"\\n\");\n    }\n    return 0;\n}"
  },
  {
    "id": "functionBasic",
    "label": "サブ関数の基本",
    "source": "#include <stdio.h>\n\nint kasan(int a, int b);\n\nint main(void){\n    int s;\n    s = kasan(2, 5);\n    printf(\"s = %d\\n\", s);\n    return 0;\n}\n\nint kasan(int a, int b){\n    int wa;\n    wa = a + b;\n    return wa;\n}"
  }
];

const inputPaths = {
  scanfTwo:[['10','10\n3']],
  scanfIf:[['75'],['40']]
};
const url = process.argv[2];
const evidence = path.resolve(process.argv[4] || process.argv[3] || process.cwd());
const rows = [], errors = [];
const executableLines = source => source.split('\n').map((text,index)=>({text,line:index+1}))
  .filter(row=>row.text.trim() && !/^\s*\/\//.test(row.text));

async function record(name, check) {
  try {
    const result = await check();
    rows.push({name,pass:true,result});
  } catch(error) {
    rows.push({name,pass:false,error:error.stack});
  }
  console.log(JSON.stringify({name,pass:rows.at(-1).pass,error:rows.at(-1).error}));
}

async function run(page, id, source, input) {
  if(source !== null) await page.evaluate(code=>{
    editor.setValue(code);
    document.getElementById('scanfInput').value='';
    document.getElementById('scanfInput').dispatchEvent(new Event('input',{bubbles:true}));
  },source);
  await page.locator('#visualize').click();
  const confirmation = page.locator('.function-assist-accept');
  if(id === 'functionBasic') await confirmation.click();
  else assert.equal(await confirmation.count(),0);
  const waits = [];
  for(let index=0; index<input.length; index++){
    await page.waitForFunction(ordinal=>window.cVisualizerLiteResult?.inputRequest?.ordinal===ordinal &&
      document.querySelector('.waiting-state'),index+1);
    waits.push(await page.evaluate(()=>{
      const {inputRequest,output}=window.cVisualizerLiteResult;
      return {line:inputRequest.lineNo,ordinal:inputRequest.ordinal,target:inputRequest.target,
        specifier:inputRequest.specifier,output};
    }));
    const toggle=page.locator('#scanf-accordion-toggle');
    if(await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await page.locator('#scanfInput').fill(input[index]);
    await page.locator('#input-submit').click();
  }
  await page.waitForFunction(()=>hasCurrentResult() && !pendingRunSuccess && !pendingInputInjection && !resultReveal);
  return page.evaluate(waits=>{
    const result = functionAssistResult || window.cVisualizerLiteResult;
    const capture = LiteTraceProjection.getCurrentTrace();
    const model = capture ? TraceNotebook.create(capture.record,resultCode) : null;
    const visits = model?.visits.map(visit=>({
      line:visit.header,code:visit.code,kind:visit.kind,columns:visit.columns.map(model.label),
      conditions:model.page(visit).rows.map(row=>({
        condition:row.condition,next:row.next,expression:row.originalExpression,
        values:visit.columns.map(column=>row.conditionAt[column])
      }))
    })) || [];
    const steps=currentSteps.map(step=>({
      line:step.lineNo,source:editor.getLine(step.lineNo-1),
      kind:step.stepKind, event:step.functionEvent,
      functionName:step.functionName,callee:step.calleeName,
      variables:step.variablesAtStep,scopes:step.scopesAtStep?.map(scope=>({
        functionName:scope.functionName,callId:scope.callId,variables:scope.variables
      })),
      output:step.outputAtStep,printed:step.printfOutput?.text,
      branch:step.branchDecision && {
        condition:step.branchDecision.condition,conditionMet:step.branchDecision.conditionMet,
        selectedBranch:step.branchDecision.selectedBranch,comparison:step.branchDecision.comparison
      },
      input:step.scanfInput && {value:step.scanfInput.inputDisplay,target:step.scanfInput.target},
      loopDecision:step.loopDecision && {expression:step.loopDecision.expression,result:step.loopDecision.result},
      returnValue:step.returnValue,storedValue:step.storedValue,target:step.target
    }));
    return {success:result.ok ?? !result.hasWarnings,output:result.output,surfaceOutput:(document.querySelector(
      '.result-value .result-reveal-final') || document.querySelector('.result-value')).textContent,
      variables:finalState.variables,arrays:finalState.arrays,route:capture?.identity.route,steps,visits,waits,
      events:capture?.record.events.map(event=>({kind:event.kind,iteration:event.iteration,
        result:event.decision?.result,reason:event.reason,printed:event.stdout,
        writes:event.writes?.map(({name,before,after})=>({name,before,after}))
      }))};
  },waits);
}

async function verifyFlow(page, expected) {
  return page.evaluate(expected=>{
    const readStep = () => {
      const step = currentSteps[activeStep];
      return {line:step.lineNo,source:document.querySelector('.step-code code')?.textContent,
        label:document.querySelector('.step-top > span:last-child')?.textContent,
        highlighted:highlightedLine === step.lineNo-1 &&
          editor.lineInfo(highlightedLine).bgClass?.includes('CodeMirror-execution-line') &&
          editor.lineInfo(highlightedLine).handle.gutterClass?.includes('CodeMirror-execution-gutter')};
    };
    document.querySelector('.result-flow-button').click();
    const trace = document.querySelector('.trace-notebook');
    const displayedVisits = [];
    if(trace){
      for(let nested=trace.querySelector('.trace-disclosure[aria-expanded="false"]');nested;
        nested=trace.querySelector('.trace-disclosure[aria-expanded="false"]')) nested.click();
      for(const visit of trace.querySelectorAll('.trace-visit')){
        displayedVisits.push({line:Number(visit.querySelector('.trace-visit-caption small').textContent.replace('行目','')),
          code:visit.querySelector('.trace-source').textContent});
      }
      trace.querySelector('.trace-next').click();
    }
    const frames=[];
    for(let index=0; index<expected; index++){
      if(activeStep !== index) throw Error('STEP sequence '+index);
      frames.push(readStep());
      document.getElementById('step-next').click();
    }
    return {frames,displayedVisits,finished:hasCurrentResult() && flowScreen==='result'};
  },expected);
}

(async()=>{
  fs.mkdirSync(evidence,{recursive:true});
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'});
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url);
    await page.locator('#secret-code-open').click();
    await page.locator('#secret-code-input').fill('getsample');
    await page.locator('#secret-code-form button[type=submit]').click();
    await page.locator('#secret-code-dialog').waitFor({state:'hidden'});
    const select=page.locator('#sample-select');
    const menu=await select.locator('option').evaluateAll(options=>options.slice(1).map(o=>[o.value,o.textContent]));
    assert.deepEqual(menu.filter(([id])=>id!=='doWhileInput'),previousSamples.map(({id,label})=>[id,label]));
    assert.deepEqual(menu.filter(([id])=>id==='doWhileInput'),[['doWhileInput','do-whileと繰り返し入力']]);
    for(const {id,label,source} of previousSamples){
      for(const input of inputPaths[id] || [[]]) await record(label+(input.length?' '+JSON.stringify(input):''),async()=>{
        const before=await run(page,id,source,input);
        await select.selectOption(id);
        const commented=await page.evaluate(()=>{
          if(hasCurrentResult() || LiteTraceProjection.getCurrentTrace() || currentSteps.length) throw Error('SAMPLE auto-RUN');
          return editor.getValue();
        });
        const priorLines=executableLines(source), augmentedLines=executableLines(commented);
        assert.deepEqual(augmentedLines.map(row=>row.text),priorLines.map(row=>row.text));
        const lineMap=new Map(priorLines.map((row,index)=>[row.line,augmentedLines[index].line]));
        const after=await run(page,id,null,input);
        assert.equal(before.success,true);
        assert.equal(after.success,true);
        const rebased={
          ...before,
          steps:before.steps.map(step=>({...step,line:lineMap.get(step.line)})),
          visits:before.visits.map(visit=>({...visit,line:lineMap.get(visit.line)})),
          waits:before.waits.map(wait=>({...wait,line:lineMap.get(wait.line)}))
        };
        assert.deepEqual(after,rebased);
        const view=await verifyFlow(page,after.steps.length);
        assert.equal(view.finished,true);
        assert.deepEqual(view.frames,after.steps.map(step=>({
          line:step.line,source:step.source,label:step.line+' 行目',highlighted:true
        })));
        assert.deepEqual(view.displayedVisits,after.visits.map(({line,code})=>({line,code})));
        return {output:after.output,variables:after.variables,steps:view.frames,loops:after.visits,waits:after.waits};
      });
    }
    await record('コメント付き・追加前の履歴を通常操作で復元',async()=>{
      const {source}=previousSamples[0];
      await select.selectOption('all');
      const commented=await page.evaluate(()=>editor.getValue());
      for(const text of [source,commented]){
        const id=await page.evaluate(text=>historyEntries.find(entry=>entry.code===text)?.id,text);
        assert(id,'保存済み履歴');
        await page.locator('#history-open').click();
        await page.locator('.history-item-select').filter({visible:true}).evaluateAll((buttons,id)=>{
          const entry=buttons.find(button=>button.dataset.historyId===id);
          if(!entry) throw Error('Missing history entry');
          entry.click();
        },id);
        await page.locator('.history-restore').click();
        assert.deepEqual(await page.evaluate(()=>({code:editor.getValue(),result:hasCurrentResult()})),{code:text,result:false});
      }
    });
    await record('Function Assistのプロトタイプ・呼出・定義の参照位置',async()=>{
      await select.selectOption('functionBasic');
      const positions=await page.evaluate(()=>{
        const source=editor.getValue(), lines=source.split('\n');
        const {functions,calls}=FunctionPreflight.inspectFunctionStructure(source);
        const fn=functions.find(item=>item.name==='kasan');
        return [fn.declarations[0].headerRange.start.line, calls.find(call=>call.callee==='kasan').line,
          fn.definitions[0].headerRange.start.line].map(line=>lines[line-1].trim());
      });
      assert.deepEqual(positions,['int kasan(int a, int b);','s = kasan(2, 5);','int kasan(int a, int b){']);
      return positions;
    });
    await record('構文エラーはコメントの後の実コード行を指す',async()=>{
      await select.selectOption('all');
      const line=await page.evaluate(()=>{
        const text=editor.getValue().replace('int add = a + b;', 'int add = a + ;');
        editor.setValue(text);
        return text.split('\n').findIndex(item=>item.includes('int add'))+1;
      });
      await page.locator('#visualize').click();
      await page.waitForFunction(()=>document.querySelector('.failure-state'));
      const failure=await page.evaluate(line=>({
        marked:editor.lineInfo(line-1).bgClass?.includes('CodeMirror-error-line'),
        diagnostics:window.cVisualizerLiteResult?.diagnostics?.map(item=>item.lineNo),
        text:document.querySelector('.failure-state').textContent
      }),line);
      assert(failure.marked);
      assert(failure.diagnostics.includes(line));
      assert(failure.text.includes(String(line)));
      return {line};
    });
    const report={total:rows.length,passed:rows.filter(row=>row.pass).length,
      failed:rows.filter(row=>!row.pass).length,rows,errors,browser:browser.version()};
    fs.writeFileSync(path.join(evidence,'sample-comments-results.json'),JSON.stringify(report,null,2)+'\n');
    process.exitCode=report.failed || errors.length ? 1 : 0;
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
