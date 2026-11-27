'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('../function-trace-tests/playwright-shim.cjs');
const {host} = require('../trace-qa1-tests/host.cjs');
const {root, main} = require('./support.cjs');
const [base, out] = process.argv.slice(2);
if(!out) throw Error('Usage: node browser-performance.cjs L-TRACE2 EVIDENCE');

function stats(values){
  const sorted = values.slice().sort((a, b) => a-b);
  const at = p => sorted[Math.ceil(sorted.length*p)-1];
  return {median: at(.5), p95: at(.95)};
}

(async () => {
  const {server, url} = await host({base, candidate: root});
  const browser = await chromium.launch({headless: true});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
  try{
    const page = await context.newPage();
    const fixtures = [
      ['small', main('int x=1;\nx=x+1;\nprintf("%d",x);'), '2'],
      ['while500', main('int i=0;\nwhile(i<500){\ni++;\n}\nprintf("%d",i);'), '500']
    ];
    const rows = [], warmup = 6, rounds = 24;
    for(const [id, code, expected] of fixtures){
      const samples = {base: [], candidate: []};
      for(let block = 0; block < 6; block++){
        for(const route of block % 2 ? ['candidate', 'base'] : ['base', 'candidate']){
          await page.goto(url(route));
          const blockSamples = await page.evaluate(async ({code, expected, warmup, rounds}) => {
            editor.setValue(code);
            const samples = [];
            for(let i = -warmup; i < rounds; i++){
              const start = performance.now();
              runCode();
              const end = performance.now();
              if(cVisualizerLiteResult.output !== expected || normalTraceSession || functionTraceSession) throw Error('RUN changed');
              if(i >= 0) samples.push(end-start);
              await new Promise(resolve => setTimeout(resolve, 0));
            }
            return samples;
          }, {code, expected, warmup: warmup / 2, rounds: rounds / 6});
          samples[route].push(...blockSamples);
        }
      }
      assert.equal(samples.base.length, rounds);
      rows.push({id, warmupPerBlock: warmup / 2, rounds,
        scopes: {base: stats(samples.base), candidate: stats(samples.candidate)}, samples});
    }
    fs.mkdirSync(out, {recursive: true});
    fs.writeFileSync(path.join(out, 'browser-performance.json'), JSON.stringify({
      browser: browser.version(),
      method: 'synchronous RUN handler including engine, product updates and animation scheduling; no timer wait or page load',
      rows
    }, null, 2)+'\n');
    console.log(JSON.stringify(rows.map(({id, scopes}) => ({id, scopes}))));
  }finally{
    await context.close();
    await browser.close();
    server.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
