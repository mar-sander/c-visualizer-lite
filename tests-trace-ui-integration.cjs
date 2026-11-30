'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const [url, , out] = process.argv.slice(2);
const location = path.join(__dirname, 'trace-ui-tests');
const suites = [
  ['model', [path.join(out, 'model.json')]],
  ['browser', [url, out]]
];
const summary = { total:0, passed:0, failed:0, skipped:0, suites:{} };
for(const [name,args] of suites){
  const run = spawnSync(process.execPath, [path.join(location,name+'.cjs'), ...args], { stdio:'inherit' });
  if(run.error) throw run.error;
  const report = JSON.parse(fs.readFileSync(path.join(out,name+'.json')));
  const counts = report.counts;
  summary.suites[name] = counts;
  summary.passed += counts.PASS;
  summary.failed += counts.FAIL;
  summary.skipped += counts.SKIP;
  if((run.status===0)!==(counts.FAIL===0)) throw Error(name+' process and report disagree');
}
summary.total = summary.passed+summary.failed+summary.skipped;
fs.writeFileSync(path.join(out, 'ui1-integration.json'), JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary));
if(summary.failed || summary.skipped) process.exitCode=1;
