'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const [url, , outputDir] = process.argv.slice(2);
const main = body => '#include <stdio.h>\nint main(void){\n' + body + '\nreturn 0;\n}';
const infinite = main('int i=0;\nprintf("START\\n");\nwhile(1){\ni++;\n}\nprintf("UNREACHED");');
const report = {total:0, passed:0, failed:0, cases:[], pageErrors:[]};

async function run(page, code, input = ''){
  await page.evaluate(({code, input}) => {
    editor.setValue(code);
    scanfInput.value = input;
    scanfInput.dispatchEvent(new Event('input', {bubbles:true}));
  }, {code, input});
  await page.locator('#visualize').click();
  await page.waitForFunction(() => !pendingRunSuccess && !pendingInputInjection && !resultReveal);
}

async function check(browser, name, body, viewport = {width:1440,height:1050}){
  const page = await browser.newPage({viewport, reducedMotion:'reduce'});
  page.on('pageerror', error => report.pageErrors.push(error.message));
  report.total++;
  try{
    await page.goto(url);
    await body(page);
    report.passed++;
    report.cases.push({name, pass:true});
  }catch(error){
    report.failed++;
    report.cases.push({name, pass:false, error:error.stack});
  }finally{
    await page.close();
  }
}

async function budget(page, resource, limit){
  await page.route('**/script.js', async route => {
    const response = await route.fetch();
    const original = await response.text();
    const changed = original.replace(/const NORMAL_RECORDING_LIMITS = Object.freeze\(\{([\s\S]*?)\}\);/,
      (declaration) => declaration.replace(new RegExp(resource + ':\\d+'), resource + ':' + limit));
    assert.notEqual(changed, original);
    await route.fulfill({response, body:changed});
  });
  await page.reload();
}

async function openPartial(page){
  await page.locator('.partial-open-button').click();
  assert.match(await page.locator('.result-state .partial-status').innerText(), /最後まで実行されていません/);
}

async function observedTrace(page){
  return page.evaluate(() => {
    const capture = LiteTraceProjection.getCurrentTrace();
    if(!capture) throw Error('TRACE is unavailable');
    const {execution,coverage,events} = capture.record;
    return {
      execution, coverage, events:events.length,
      stdout:events.filter(event => event.kind === 'printf').map(event => event.stdout).join('')
    };
  });
}

(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome', headless:true});
  try{
    await check(browser, 'iteration stop, observed TRACE and last STEP', async page => {
      await run(page, infinite);
      assert.equal(await page.locator('.result-state').count(), 0);
      assert.equal(await page.evaluate(() => historyEntries[0].kind), 'check');
      const trace = await observedTrace(page);
      assert.equal(trace.execution.reason, 'safety-limit');
      assert.equal(trace.coverage.complete, true);
      assert.equal(trace.stdout, 'START\n');
      await openPartial(page);
      assert.match(await page.locator('.partial-status').innerText(), /反復回数の上限/);
      assert.equal(await page.locator('.result-value').textContent(), 'START\n');
      assert.match(await page.locator('.result-variable-values').innerText(), /i = 500/);
      await page.getByRole('button', {name:'TRACE TABLE', exact:true}).click();
      assert.equal(await page.locator('.trace-cut').count(), 0);
      assert.deepEqual(await observedTrace(page), trace);
      await page.getByRole('button', {name:'STEP 1へ →', exact:true}).click();
      const state = await page.evaluate(() => ({
        count:currentSteps.length,
        recorded:cVisualizerLiteResult.steps.filter(step => step.stepKind !== 'safety-stop').length,
        last:currentSteps.at(-1).loopDecision
      }));
      assert.equal(state.count, state.recorded);
      assert.equal(state.last.nextAction, 'limit');
      await page.locator('#step-slider').fill(String(state.count));
      assert.equal(await page.locator('#step-next').isDisabled(), true);
      assert.match(await page.locator('.next-line').innerText(), /ここで実行停止/);
      assert.equal(await page.locator('#output-value').textContent(), 'START\n');
      await page.getByRole('button', {name:'RESULT', exact:true}).click();
      assert.equal(await page.locator('.result-value').textContent(), 'START\n');
    });

    await check(browser, 'recording stop rolls back the rejected array write', async page => {
      await budget(page, 'steps', 2);
      await run(page, main('int a[2]={1,2};\nprintf(" A \\n");\na[0]=9;'));
      await openPartial(page);
      assert.match(await page.locator('.partial-status').innerText(), /記録容量の上限/);
      assert.equal(await page.locator('.result-value').textContent(), ' A \n');
      assert.deepEqual(await page.locator('.result-variable-values .lite-array-value').allTextContents(), ['1','2']);
      await page.getByRole('button', {name:/^STEP 01/}).click();
      assert.equal(await page.locator('#step-slider').getAttribute('max'), '2');
      await page.locator('#step-next').click();
      assert.equal(await page.locator('#step-next').isDisabled(), true);
      assert.equal(await page.locator('#output-value').textContent(), ' A \n');
      assert.equal(await page.evaluate(() => historyEntries[0].kind), 'check');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.locator('#history-open').click();
      await page.locator('.history-restore').click();
      assert.equal(await page.evaluate(() => finalState), null);
      assert.equal(await page.locator('.partial-status').count(), 0);
    }, {width:390,height:850});

    await check(browser, 'recording stop inside a loop retains observed TRACE prefix', async page => {
      await budget(page, 'outputCharacters', 4);
      await run(page, main('int i=0;\nwhile(i<20){\nprintf("x");\ni++;\n}\nprintf("UNREACHED");'));
      const trace = await observedTrace(page);
      assert.equal(trace.execution.reason, 'recording-budget');
      assert.equal(trace.execution.resource, 'outputCharacters');
      assert.equal(trace.stdout, 'xxxx');
      await openPartial(page);
      assert.equal(await page.locator('.result-value').textContent(), trace.stdout);
      assert.match(await page.locator('.result-variable-values').innerText(), /i = 4/);
      await page.getByRole('button', {name:'TRACE TABLE', exact:true}).click();
      assert.deepEqual(await observedTrace(page), trace);
      assert.match(await page.locator('.partial-status').innerText(), /記録容量の上限/);
    });

    await check(browser, 'TRACE cutoff is independent of execution stop', async page => {
      await page.evaluate(() => configureNormalTraceForTest({
        limits:{...LiteTraceCore.LIMITS, events:12}
      }));
      await run(page, infinite);
      const trace = await observedTrace(page);
      assert.equal(trace.execution.reason, 'safety-limit');
      assert.equal(trace.coverage.reason, 'event-cap');
      assert.equal(trace.events, 12);
      await openPartial(page);
      await page.getByRole('button', {name:'TRACE TABLE', exact:true}).click();
      assert.match(await page.locator('.trace-cut').innerText(), /12 番目の観測まで/);
      assert.match(await page.locator('.partial-status').innerText(), /反復回数の上限/);
    });

    await check(browser, 'zero committed steps provides no synthetic STEP', async page => {
      await budget(page, 'steps', 0);
      await run(page, main('int i=1;'));
      await openPartial(page);
      assert.equal(await page.locator('.result-value').textContent(), '出力はまだ取得されていません。');
      assert.equal(await page.locator('.result-variable').count(), 0);
      assert.equal(await page.getByRole('button', {name:/^STEP /}).count(), 0);
      assert.equal(await page.locator('#step-controls').isHidden(), true);
    });

    await check(browser, 'error, waiting INPUT, resumption and RUN retire the old snapshot', async page => {
      await run(page, infinite);
      await openPartial(page);
      await run(page, main('int i=0;\ni=1/0;'));
      assert.equal(await page.locator('.failure-state').count(), 1);
      assert.equal(await page.locator('.partial-open-button').count(), 0);
      const waiting = main('int i;\nscanf("%d",&i);\nprintf("%d",i);');
      await run(page, waiting);
      assert.equal(await page.locator('.waiting-state').count(), 1);
      assert.equal(await page.locator('.partial-status').count(), 0);
      await page.evaluate(() => {
        scanfInput.value = '7';
        scanfInput.dispatchEvent(new Event('input', {bubbles:true}));
        submitInput();
      });
      await page.waitForFunction(() => !pendingInputInjection && !resultReveal);
      assert.equal(await page.evaluate(() => finalState?.output), '7');
      await run(page, main('printf("DONE");'));
      assert.equal(await page.locator('.result-value').textContent(), 'DONE');
      assert.equal(await page.locator('.partial-status').count(), 0);
      assert.equal(await page.evaluate(() => historyEntries[0].kind), 'result');
    });

    await check(browser, 'function safety stop retains scoped steps', async page => {
      const code = 'int f(void){\nint i=0;\nfor(i=0;i<501;i++){\n}\nreturn i;\n}\n' +
        main('int n=1;\nprintf("BEFORE");\nn=f();\nprintf("UNREACHED");');
      await run(page, code);
      await page.locator('.function-assist-accept').click();
      await openPartial(page);
      assert.match(await page.locator('.partial-status').innerText(), /反復回数の上限/);
      assert.equal(await page.locator('.result-value').textContent(), 'BEFORE');
      assert.match(await page.locator('.result-variable-values').innerText(), /n = 1/);
      await page.getByRole('button', {name:/^STEP 01/}).click();
      assert.equal(await page.evaluate(() => currentSteps.some(step => step.functionEvent === 'safety-stop')), false);
      assert.equal(await page.evaluate(() => currentSteps.at(-1).scopesAtStep.some(
        scope => scope.functionName === 'f' && scope.variables.some(variable => variable.display === '500'))), true);
    });
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(outputDir, 'adaptive-partial.json'), JSON.stringify(report, null, 2) + '\n');
  }
  if(report.failed || report.pageErrors.length) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
