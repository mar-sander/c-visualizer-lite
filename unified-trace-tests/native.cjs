'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawnSync} = require('node:child_process');
const {api, engines, check, report, decode} = require('./support.cjs');
const {fixtures} = require('./generated.cjs');

const out = process.argv[2];
if(!out) throw Error('Usage: node native.cjs EVIDENCE');
const execute = (command, args, cpuSeconds) => spawnSync('/bin/sh', ['-c',
  'ulimit -t "$1"; ulimit -v 786432; ulimit -f 32768; shift; exec "$@"',
  'unified-trace-c17', String(cpuSeconds), command, ...args],
  {encoding: 'utf8', env: {...process.env, LC_ALL: 'C'}, timeout: 35000, maxBuffer: 1048576});
const version = execute('gcc', ['--version'], 3);
assert.equal(version.status, 0, version.stderr);
const engine = engines();
const cases = Object.values(Object.groupBy(fixtures().filter(test => test.native),
  test => test.route + '/' + test.family)).flatMap(group => group.slice(0, group[0].route === 'normal' ? 90 : 17));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lite-unified-c17-'));
try{
  const source = path.join(temp, 'source.c');
  const program = path.join(temp, 'program');
  const selected = cases.map((test, i) => {
    const fields = test.route === 'normal' ? test.native
      : [{name: 'dst', type: test.expected.storage, value: test.expected.targetValue}];
    const body = test.code.replace(/^#include <(?:stdio|math)\.h>\n/gm, '');
    const end = body.lastIndexOf('return 0;');
    assert(end >= 0);
    const pattern = fields.map(field => ['int', 'char'].includes(field.type) ? '%d' : '%.17e').join(',');
    const probe = 'printf("|'+pattern+'",'+fields.map(field => field.name).join(',')+');\n';
    const code = [
      '#define main test_' + i, '#define f f_' + i, '#define g g_' + i,
      body.slice(0, end) + probe + body.slice(end), '#undef g', '#undef f', '#undef main'
    ].join('\n');
    return {fields, code};
  });
  const driver = 'int main(void){\n' + cases.map((_, i) => 'test_'+i+'();putchar(0);').join('\n') + '\nreturn 0;\n}';
  fs.writeFileSync(source, '#include <stdio.h>\n#include <math.h>\n' + selected.map(test => test.code).join('\n') + '\n' + driver);
  const build = execute('gcc', ['-std=c17','-O0','-fno-builtin','-Wall','-Wextra','-Werror=implicit-function-declaration',
    source,'-lm','-o',program], 25);
  assert.equal(build.status, 0, build.stderr || String(build.error));
  const run = execute(program, [], 4);
  assert.equal(run.status, 0, run.stderr || String(run.error));
  const results = run.stdout.split('\0');
  assert.equal(results.length, cases.length + 1);
  const rows = cases.map((test, i) => check(test.route+'/'+test.id, () => {
    const cut = results[i].lastIndexOf('|');
    const stdout = results[i].slice(0, cut);
    const values = results[i].slice(cut+1).split(',').map(Number);
    const {fields} = selected[i];
    const {product, record} = engine.run(test);
    const columns = fields.map(field => 'main:'+field.name);
    const observed = api.projectTrace(record, {columns, fromSeq: record.events.length}).data.rows.at(-1).after;
    assert.equal(record.execution.state ?? record.execution.status, 'completed');
    assert.equal(product.output, stdout);
    assert.equal(stdout, test.output ?? test.expected.output);
    assert.deepEqual(values, fields.map(field => field.value));
    assert.deepEqual(columns.map(id => decode(observed[id].value)), values);
    return {stdout, values};
  }, {route: test.route, family: test.family}));
  report(out, 'native.json', rows, {compiler: version.stdout.split('\n')[0],
    overlap: 'Every program is a member of generated.cjs; no additional program count',
    flags: '-std=c17 -O0 -fno-builtin -lm', probe: 'main final scalar cells + stdout'});
}finally{
  fs.rmSync(temp, {recursive: true, force: true});
}
