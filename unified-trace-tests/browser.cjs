'use strict';

const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {chromium} = require('../function-trace-tests/playwright-shim.cjs');
const {host} = require('../trace-qa1-tests/host.cjs');
const {root, main, program, report} = require('./support.cjs');
const [base, out, preview, head] = process.argv.slice(2);
if(!out) throw Error('Usage: node browser.cjs L-TRACE2 EVIDENCE [PREVIEW HEAD]');
const f = 'double f(int x){double t=x+0.5;return t;}';
const simple = program(f, 'int x=5,y;\ny=f(x);\nprintf("%d",y);');
const fnInput = program(f, 'int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf("B ");\nscanf("%d",&y);\ny=f(x);\nprintf("%d",y);');
const normalInput = main('int x,y;\nprintf("A ");\nscanf("%d",&x);\nprintf("B ");\nscanf("%d",&y);\nprintf("%d",x+y);');
const normal = main('int x=2;\nprintf("%d",x);');
const broken = program('int f(void){int t;return t;}', 'int y=123;\ny=f();');
const settle = page => page.waitForFunction(() => !pendingInputInjection && !pendingRunSuccess && !resultReveal);
const trace = page => page.evaluate(() => {
  const result = LiteTraceProjection.getCurrentTrace();
  return result && {identity: result.identity, execution: result.record.execution, coverage: result.record.coverage};
});
const enable = page => page.evaluate(() => {
  configureNormalTraceForTest({});
  configureFunctionTraceForTest({});
});
async function run(page, code, input = ''){
  await page.evaluate(({code, input}) => {
    editor.setValue(code);
    scanfInput.value = input;
  }, {code, input});
  await page.locator('#visualize').click();
  await settle(page);
}
async function accept(page){
  await page.locator('.function-assist-accept').click();
  await settle(page);
}
async function edit(page, input){
  await page.evaluate(value => {
    scanfInput.value = value;
    scanfInput.dispatchEvent(new Event('input', {bubbles: true}));
  }, input);
}
async function submit(page, input){
  await edit(page, input);
  await page.locator('#input-submit').click();
  await settle(page);
}
async function matches(page, route, state){
  const reading = await trace(page);
  assert.equal(reading?.identity.route, route);
  assert.equal(reading.execution.state ?? reading.execution.status, state);
  return reading.identity;
}

const tests = {
  async 'default-off-control-and-flow'(page, control){
    const geometry = p => p.evaluate(() => ({
      view: document.querySelector('.result-value').textContent, width: document.documentElement.scrollWidth,
      masks: document.querySelectorAll('.mask-toggle').length, steps: currentSteps,
      history: historyEntries.map(x => ({kind: x.kind, output: x.output, variables: x.variables, warnings: x.warnings}))
    }));
    for(const tab of [page, control]){
      await run(tab, normal);
      await run(tab, simple);
      await accept(tab);
    }
    assert.equal(await trace(page), null);
    assert.deepEqual(await geometry(page), await geometry(control));
    await page.locator('.result-flow-button').click();
    await page.locator('#step-next').click();
    await page.locator('#step-prev').click();
    assert.equal(await page.evaluate(() => activeStep), 0);
  },
  async 'normal-generations-and-resume'(page){
    await enable(page);
    await run(page, normalInput);
    const a = await matches(page, 'normal', 'waiting-input');
    await edit(page, '4');
    assert.equal(await trace(page), null);
    await submit(page, '4');
    const b = await matches(page, 'normal', 'waiting-input');
    await submit(page, '4\n5');
    const c = await matches(page, 'normal', 'completed');
    assert.deepEqual([a.revision, b.revision, c.revision], [0, 1, 2]);
    assert.equal(a.runId, b.runId);
    assert.equal(a.runId, c.runId);
    assert(a.inputGeneration < b.inputGeneration && b.inputGeneration < c.inputGeneration);
    assert.equal(await page.evaluate(() => LiteTraceProjection.projectTrace(LiteTraceProjection.getCurrentTrace().record)
      .data.rows.findLast(row => row.kind === 'printf').stdout), '9');
    await page.evaluate(() => editor.setValue(editor.getValue() + '\n'));
    assert.equal(await trace(page), null);
  },
  async 'function-generations-and-same-input-reuse'(page){
    await enable(page);
    await run(page, fnInput);
    assert.equal(await trace(page), null);
    await accept(page);
    const a = await matches(page, 'function', 'waiting-input');
    await submit(page, '4');
    const b = await matches(page, 'function', 'waiting-input');
    await submit(page, '4\n5');
    const c = await matches(page, 'function', 'completed');
    assert.deepEqual([a.revision, b.revision, c.revision], [0, 1, 2]);
    assert.equal(a.runId, b.runId);
    assert.equal(a.runId, c.runId);
    assert.equal(a.codeGeneration, c.codeGeneration);
    assert(a.inputGeneration < b.inputGeneration && b.inputGeneration < c.inputGeneration);
    const toggle = page.locator('#scanf-accordion-toggle');
    if(await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
    await page.locator('#input-submit').click();
    assert.deepEqual((await trace(page)).identity, c);
    await submit(page, '4\n6');
    const d = await matches(page, 'function', 'completed');
    assert.equal(d.runId, c.runId);
    assert.equal(d.revision, 3);
    const history = await page.evaluate(() => localStorage.getItem(HISTORY_KEY));
    await edit(page, '4\n7');
    assert.equal(await trace(page), null);
    await submit(page, '4\n6');
    assert.equal(await trace(page), null);
    assert.equal(await page.evaluate(() => localStorage.getItem(HISTORY_KEY)), history);
  },
  async 'route-change-confirmation-cancellation-and-diagnostics'(page){
    await enable(page);
    await run(page, normal);
    const a = await matches(page, 'normal', 'completed');
    await run(page, simple);
    assert.equal(await trace(page), null);
    await page.locator('.function-assist-cancel').click();
    assert.equal(await trace(page), null);
    await run(page, broken);
    await accept(page);
    const b = await matches(page, 'function', 'error');
    assert(b.runId > a.runId);
    assert.equal(await page.evaluate(() => LiteTraceProjection.projectTrace(LiteTraceProjection.getCurrentTrace().record)
      .data.rows.every(row => row.flow.state === 'no-flow-step')), true);
    await run(page, fnInput);
    await accept(page);
    await page.locator('.function-input-cancel').click();
    assert.equal(await trace(page), null);
    await run(page, normal);
    assert((await matches(page, 'normal', 'completed')).runId > b.runId);
  },
  async 'history-and-external-record-stay-isolated'(page){
    await enable(page);
    await run(page, simple);
    await accept(page);
    assert(await matches(page, 'function', 'completed'));
    const status = await page.evaluate(() => {
      const current = LiteTraceProjection.getCurrentTrace();
      const initial = localStorage.getItem(HISTORY_KEY);
      const before = [functionAssistResult, currentSteps, functionAssistRunId, functionAssistInputGeneration];
      const external = LiteTraceProjection.parseTrace(JSON.stringify(current.record));
      const columns = LiteTraceProjection.listColumns(external).columns.map(c => c.id);
      const table = LiteTraceProjection.projectTrace(external, {table: 'calls', columns});
      window.savedExternal = external;
      return [external !== current.record, current.record === LiteTraceProjection.getCurrentTrace().record,
        initial === localStorage.getItem(HISTORY_KEY), !initial.includes('lite-trace/'),
        before.every((x, i) => x === [functionAssistResult, currentSteps, functionAssistRunId, functionAssistInputGeneration][i]),
        table.data.rows[0].returning.converted[1], table.data.rows[0].restore.write.after.value];
    });
    assert.deepEqual(status, [true, true, true, true, true, 5.5, 5]);
    await page.evaluate(() => {
      selectedHistoryId = historyEntries[0].id;
      renderHistory();
      historyDialog.showModal();
    });
    await page.locator('.history-restore').click();
    assert.equal(await trace(page), null);
    assert.equal(await page.evaluate(() => LiteTraceProjection.describeTrace(savedExternal).identity.route), 'function');
  },
  async 'faults-and-projection-rejection'(page){
    await enable(page);
    await run(page, simple);
    await accept(page);
    const product = await page.evaluate(() => functionAssistResult);
    await page.evaluate(() => configureFunctionTraceForTest({factory: () => {throw Error('test-only observer fault');}}));
    await run(page, simple);
    await accept(page);
    assert.equal(await trace(page), null);
    assert.deepEqual(await page.evaluate(() => functionAssistResult), product);
    await page.evaluate(() => configureFunctionTraceForTest({limits: {scopes: 0}}));
    await run(page, simple);
    await accept(page);
    await matches(page, 'function', 'completed');
    const evidence = await page.evaluate(() => {
      const log = LiteTraceProjection.getCurrentTrace().record;
      let rejected = false;
      try { LiteTraceProjection.projectTrace(log, {table: 'loops'}); }
      catch(error){ rejected = error instanceof TypeError; }
      return [rejected, log === LiteTraceProjection.getCurrentTrace().record,
        log.coverage.reason, LiteTraceProjection.listColumns(log).complete, log.events.at(-1).kind];
    });
    assert.deepEqual(evidence, [true, true, 'scope-cap', false, 'call']);
    assert.deepEqual(await page.evaluate(() => functionAssistResult), product);
  },
  async 'contradictions-and-unbranded-getters-fail-closed'(page){
    await enable(page);
    await run(page, normal);
    const evidence = await page.evaluate(() => {
      const oldNormal = getCurrentNormalTrace, oldFunction = getCurrentFunctionTrace;
      const log = oldNormal();
      const current = () => LiteTraceProjection.getCurrentTrace()?.record ?? null;
      const actual = current();
      try{
        getCurrentFunctionTrace = () => log;
        const double = current();
        getCurrentFunctionTrace = oldFunction;
        getCurrentNormalTrace = () => LiteTraceProjection.parseTrace(JSON.stringify({...log, inputGeneration: log.inputGeneration+1}));
        const wrongGeneration = current();
        getCurrentNormalTrace = () => ({...log});
        const unbranded = current();
        getCurrentFunctionTrace = () => log;
        getCurrentNormalTrace = () => null;
        const wrongRoute = current();
        return [actual === log, double, wrongGeneration, unbranded, wrongRoute];
      }finally{
        getCurrentFunctionTrace = oldFunction;
        getCurrentNormalTrace = oldNormal;
      }
    });
    assert.deepEqual(evidence, [true, null, null, null, null]);
  },
  async 'stale-input-completion-pagehide-and-new-run'(page){
    await enable(page);
    await run(page, fnInput);
    await accept(page);
    const a = await matches(page, 'function', 'waiting-input');
    await edit(page, '3');
    await page.evaluate(() => {
      submitInput();
      window.savedCallback = pendingInputInjection?.onComplete;
    });
    assert.equal(await trace(page), null);
    await run(page, normal);
    const b = await matches(page, 'normal', 'completed');
    assert(b.runId > a.runId);
    await page.evaluate(() => window.savedCallback?.());
    assert.deepEqual((await trace(page)).identity, b);
    await page.evaluate(() => dispatchEvent(new Event('pagehide')));
    assert.equal(await trace(page), null);
  }
};

(async () => {
  const {server, url} = await host({base, candidate: root});
  const browser = await chromium.launch({headless: true});
  const rows = [];
  const widths = [320, 390, 900, 901, 1440];
  try{
    for(const width of widths){
      const regular = Object.entries(tests);
      if(preview) regular.push(['preview', async page => {
        await page.goto(pathToFileURL(preview).href);
        assert.equal(await page.locator('meta[name="source-commit"]').getAttribute('content'), head);
        await run(page, normal);
        assert.equal(await trace(page), null);
        await run(page, simple);
        await accept(page);
        assert.equal(await page.evaluate(() => functionAssistResult.output), '5');
      }]);
      for(const [id, test] of regular){
        const context = await browser.newContext({reducedMotion: 'reduce', viewport: {width, height: 1000}});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        try{
          if(id !== 'preview') await page.goto(url('candidate'));
          let control;
          if(id === 'default-off-control-and-flow'){
            control = await context.newPage();
            await control.goto(url('base'));
          }
          await test(page, control);
          assert.deepEqual(errors, []);
          rows.push({id, width, status: 'PASS'});
        }catch(error){
          rows.push({id, width, status: 'FAIL', reason: error.stack, errors});
        }finally{
          await context.close();
        }
      }
      console.log('Finished width ' + width);
    }
    report(out, 'browser.json', rows, {browser: browser.version(), realDevice: false, widths});
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
