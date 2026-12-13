'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [url, referenceUrl, evidence = process.cwd()] = process.argv.slice(2);

const literals = [
  {name:'no newline', c:'50', output:'50', quote:'50', breaks:0},
  {name:'trailing newline', c:'50\\n', output:'50\n', quote:'50', breaks:1},
  {name:'trailing newlines', c:'50\\n\\n', output:'50\n\n', quote:'50', breaks:2},
  {name:'internal and trailing newline', c:'50\\n100\\n', output:'50\n100\n', quote:'50↵100', breaks:2},
  {name:'repeated internal newlines', c:'50\\n\\n100', output:'50\n\n100', quote:'50↵↵100', breaks:2},
  {name:'leading newline', c:'\\n50', output:'\n50', quote:'↵50', breaks:1},
  {name:'one newline only', c:'\\n', output:'\n', quote:'↵', breaks:1},
  {name:'two newlines only', c:'\\n\\n', output:'\n\n', quote:'↵↵', breaks:2},
  {name:'empty string', c:'', output:'', quote:'', breaks:0},
  {name:'spaces and tabs', c:' \\tA\\n \\tB \\n', output:' \tA\n \tB \n', quote:' \tA↵ \tB ', breaks:2,
    notes:['半角空白 3個（先頭 1個・末尾 0個、空白列の長さ 1・1・1）', 'タブ 2個']},
  {name:'Japanese', c:'日本語\\n次の行\\n', output:'日本語\n次の行\n', quote:'日本語↵次の行', breaks:2},
  {name:'literal backslash and n', c:'\\n\\\\n\\n', output:'\n\\n\n', quote:'↵\\n', breaks:2},
  {name:'HTML characters and replacement syntax', c:'<br>「$&」\\"\\n次\\n', output:'<br>「$&」"\n次\n',
    quote:'<br>「$&」"↵次', breaks:2}
];

function program(body, assist = false){
  const prototype = assist ? 'int number(void);\n' : '';
  const call = assist ? '  int n;\n  n = number();\n' : '';
  const definition = assist ? '\nint number(void){ return 50; }\n' : '';
  return '#include <stdio.h>\n' + prototype + 'int main(void){\n' + call + body +
    '\n  return 0;\n}\n' + definition;
}

async function run(page, code, assist){
  await page.evaluate(code => editor.setValue(code), code);
  await page.locator('#visualize').click();
  if(assist) await page.locator('.function-assist-accept').click();
  await page.locator('.result-flow-button').waitFor();
  await page.waitForFunction(() => !pendingRunSuccess && !resultReveal);
  return page.evaluate(({code, assist}) => {
    const result = assist ? functionAssistResult : cVisualizerLiteResult;
    return {
      result,
      domOutput:document.querySelector('.result-value').textContent,
      historyOutput:historyEntries.find(entry => entry.code === code)?.output,
      trace:assist ? getCurrentFunctionTrace() : getCurrentNormalTrace()
    };
  }, {code, assist});
}

async function checkOutput(page, reference, {code, assist = false, prints, arrayIndex}){
  const data = await run(page, code, assist);
  const expected = prints.map(print => print.output).join('');
  const steps = data.result.steps;
  const indices = steps.flatMap((step, index) => step.printfOutput ? [index] : []);
  assert.equal(assist ? data.result.ok : data.result.hasWarnings, assist);
  assert.equal(data.result.output, expected);
  assert.equal(data.domOutput, expected || '出力はまだありません');
  assert.equal(data.historyOutput, expected);
  assert.deepEqual(indices.map(index => steps[index].printfOutput.text), prints.map(print => print.output));
  if(!assist) assert.ok(data.trace, 'Expected a normal TRACE TABLE record');
  if(reference) assert.deepEqual(data, await run(reference, code, assist));

  await page.locator('.result-flow-button').click();
  for(const [number, index] of indices.entries()){
    const {quote, breaks, notes = []} = prints[number];
    const view = await page.evaluate(index => {
      activeStep = index;
      renderStep();
      const detail = document.querySelector('.flow-detail');
      return {
        explanation:[...detail.querySelectorAll('p')].map(node => node.textContent),
        note:detail.querySelector('.printf-whitespace-note')?.textContent || '',
        scrollWidth:document.documentElement.scrollWidth,
        width:innerWidth,
        whiteSpace:getComputedStyle(detail.querySelector('p')).whiteSpace,
        steps:currentSteps
      };
    }, index);
    const sentence = (assist ? 'このprintfで' : '画面に') + '「' + quote + '」を表示しました。';
    assert.ok(view.explanation.some(text => text.includes(sentence)), JSON.stringify(view.explanation));
    assert.equal(view.note.match(/改行 (\d+)個/)?.[1], breaks ? String(breaks) : undefined);
    for(const note of notes) assert.ok(view.note.includes(note), view.note);
    assert.deepEqual(view.steps, steps, 'Rendering must preserve the STEP records');
    assert.equal(view.whiteSpace, 'pre-wrap');
    assert.ok(view.scrollWidth <= view.width);
    if(arrayIndex) assert.ok(view.explanation.some(text => text.includes(arrayIndex)), JSON.stringify(view.explanation));
  }
}

async function runRejected(page, code){
  await page.evaluate(code => editor.setValue(code), code);
  await page.locator('#visualize').click();
  return page.evaluate(code => {
    const route = FunctionAssistRouting.classify(code);
    return {
      route:route.route,
      diagnostics:route.catalog.diagnostics.map(diagnostic => diagnostic.code),
      output:document.querySelector('#output-value').textContent,
      hasResult:!!document.querySelector('.result-flow-button')
    };
  }, code);
}

async function main(){
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome', headless:true});
  const rows = [];
  const errors = [];
  async function test(name, check){
    try{
      await check();
      rows.push({name, pass:true});
    }catch(error){
      rows.push({name, pass:false, error:error.stack});
    }
    console.log(JSON.stringify(rows.at(-1)));
  }

  async function open(target){
    const page = await browser.newPage({viewport:{width:1440,height:1100}, reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(target);
    return page;
  }

  function verify(name, options){
    return test(name, () => checkOutput(page, reference, options));
  }

  let page, reference;
  try{
    page = await open(url);
    if(referenceUrl && url !== referenceUrl) reference = await open(referenceUrl);

    for(const assist of [false, true]){
      const engine = assist ? 'FUNCTION ASSIST' : 'NORMAL';
      for(const print of literals){
        const code = program('  printf("' + print.c + '");', assist);
        await verify(engine + ' / ' + print.name, {code, assist, prints:[print]});
      }
      await verify(engine + ' / CRLF and lone CR', {
        code:program('  printf("%c%cA%cB%c%c", 13, 10, 13, 13, 10);', assist),
        assist, prints:[{output:'\r\nA\rB\r\n', quote:'↵A↵B', breaks:3}]
      });
    }

    const arrayCode = program('  int a[2] = {10, 50};\n  int i = 1;\n  printf("%d\\n", a[i]);');
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:1100});
      if(reference) await reference.setViewportSize({width,height:1100});
      await verify('NORMAL / array with variable index / ' + width + 'px', {
        code:arrayCode, prints:[literals[1]], arrayIndex:'a[1]'
      });
    }

    await verify('NORMAL / printf in loop', {
      code:program('  int i;\n  for(i = 1; i <= 2; i++){\n    printf("%d\\n", i);\n  }'),
      prints:[{output:'1\n', quote:'1', breaks:1}, {output:'2\n', quote:'2', breaks:1}]
    });
    await verify('FUNCTION ASSIST / numeric output after a subfunction call', {
      code:program('  printf("%d\\n", n);', true), assist:true, prints:[literals[1]]
    });
    await test('nested printf in subfunction remains unsupported', async () => {
      const code = program('', true).replace('return 50;', 'if(1){printf("50\\n");} return 50;');
      const rejected = await runRejected(page, code);
      if(reference) assert.deepEqual(rejected, await runRejected(reference, code));
      assert.equal(rejected.route, 'DIAGNOSTIC');
      assert.ok(rejected.diagnostics.includes('SUBFUNCTION_OUTPUT_UNSUPPORTED'));
      assert.equal(rejected.hasResult, false);
      assert.equal(rejected.output, '—');
    });

    const passed = rows.filter(row => row.pass).length;
    const report = {total:rows.length, passed, failed:rows.length - passed,
      browser:browser.version(), node:process.version, comparedReference:!!reference, rows, errors};
    fs.mkdirSync(evidence, {recursive:true});
    fs.writeFileSync(path.join(evidence,'printf-explanation-results.json'), JSON.stringify(report,null,2) + '\n');
    process.exitCode = report.failed || errors.length ? 1 : 0;
  }finally{
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
