'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createEngine, main} = require('./trace-tests/engine.cjs');
const trace = require('./trace-recorder.js');
const core = require('./trace-core.js');
const {reciprocal, taxi} = require('./tests-do1-fixtures.js');

const engine = createEngine(__dirname);
const rows = [];
function test(name, check){
  try{check(); rows.push({name, pass:true});}
  catch(error){rows.push({name, pass:false, error:error.stack});}
}
function run(code, input = ''){
  const capture = engine.run({code,input}, trace.create({runId:1,revision:0,codeGeneration:0,inputGeneration:0}));
  assert(capture.log, 'TRACE validation failed');
  return capture;
}
function scalar(result, name){return new Map(result.variables).get(name);}
const decisions = log => log.events.filter(event => event.kind === 'loop-condition');
const scanf = log => log.events.filter(event => event.kind === 'scanf');
const assertSuccess = result => {
  assert.equal(result.hasWarnings,false,JSON.stringify(result.diagnostics));
  assert.equal(result.inputRequired,false);
  assert.equal(result.executionStop,null);
};

for(const [input,n,inverse] of [
  ['2',2,'0.500000'], ['4',4,'0.250000'], ['-2',-2,'-0.500000'],
  ['3',3,'0.333333'], ['0\n4',4,'0.250000'], ['0\n0\n4',4,'0.250000']
]){
  test('逆数 '+JSON.stringify(input), () => {
    const {result,log} = run(reciprocal,input);
    const values = input.split('\n').map(Number);
    assertSuccess(result);
    assert.equal(result.output,'n を入力：'.repeat(values.length)+n+' の逆数は'+inverse+'\n');
    assert.equal(scalar(result,'n'),String(n));
    assert.equal(result.variableTypes.gyaku,'float');
    assert(result.steps.some(step => step.text.includes('明示変換：int') && step.text.includes('→ float')));
    assert(log.events.some(event => event.cast?.some(cast => cast.targetType==='float')));
    assert.deepEqual(scanf(log).map(event => event.input.ordinal),values.map((_,i)=>i+1));
    assert.deepEqual(scanf(log).map(event => event.line),values.map(()=>8));
    const projected=core.project(log,{table:'loops',columns:['main:n'],fromSeq:1,toSeq:1000,limit:20});
    assert.deepEqual(projected.rows.map(row => row.condition),values.map(value=>value===0));
    assert.deepEqual(projected.rows.map(row => row.conditionAt['main:n'].value),values);
    assert.deepEqual(projected.rows.map(row => row.iteration),values.map((_,i)=>i+1));
    assert(projected.rows.every(row => row.bodyEndSeq < row.seq));
    assert.equal(decisions(log)[0].loop,undefined);
  });
}
for(const [input,ordinal] of [['',1],['0',2],['0\n0',3]]){
  test('再開前の入力待ち '+ordinal, () => {
    const {result,log} = run(reciprocal,input);
    assert.equal(result.inputRequest.ordinal,ordinal);
    assert.equal(result.hasWarnings,false);
    assert.equal(result.executionStop,null);
    assert.equal(result.output,'n を入力：'.repeat(ordinal));
    assert.equal(scalar(result,'gyaku'),'未初期化');
    assert.equal(log.execution.state,'waiting-input');
    assert.equal(decisions(log).length,ordinal-1);
    assert.equal(log.events.filter(event=>event.kind==='body-end').length,ordinal-1);
  });
}
test('途中の不正入力は未確定の本体を終了させない', () => {
  const {result,log}=run(reciprocal,'0\nabc');
  assert.equal(result.executionStop.stopKind,'input-error');
  assert.equal(result.inputRequired,false);
  assert.equal(decisions(log).length,1);
  assert.equal(scanf(log).length,1);
});
for(const [input,fare] of [['1.0',660],['1.5',660],['1.6',740],['2.0',820],['2.1',900]]){
  test('既存whileの運賃 '+input, () => {
    const {result,log}=run(taxi,input);
    assertSuccess(result);
    assert.equal(result.output,`距離[km]を入力：運賃は${fare}円です。\n`);
    assert.equal(decisions(log).at(-1).decision.result,false);
    assert(log.events.some(event=>event.loop?.kind==='while'));
  });
}
const sample = (body, close = '}while(n < 3);', open = 'do{') =>
  main('int n = 0;\n'+open+'\n'+body+'\n'+close+'\nprintf("%d", n);');
for(const [name,code,want,count] of [
  ['初回不成立',sample('n++;','}while(0);'),'1',1],
  ['複数回',sample('n += 1;'),'3',3],
  ['改行と空白',sample('n = n + 1;','}\nwhile (n < 3);','do\n{'),'3',3],
  ['単独break',sample('n++;\nbreak;\nn = 99;'),'1',0],
  ['分岐内break',sample('n++;\nif(n == 2){\nbreak;\n}'),'2',1],
  ['本体printf',sample('n++;\nprintf("X");','}while(n < 2);'),'XX2',2],
  ['500回目で成立しなくなる',sample('n++;','}while(n < 500);'),'500',500],
  ['波括弧なしの単一文',sample('n++;','while(n < 3);','do'),'3',3]
]){
  test(name, () => {
    const {result,log}=run(code);
    assertSuccess(result);
    assert.equal(result.output,want);
    assert.equal(decisions(log).length,count);
    if(name==='波括弧なしの単一文'){
      const conditionLine=code.split('\n').findIndex(line=>line.startsWith('while'))+1;
      assert(decisions(log).every(event=>core.originalLine(log,event.line)===conditionLine));
    }
  });
}
for(const [name,code,stop] of [
  ['セミコロン欠落',sample('n++;','}while(n < 3)'),'structural-rejection'],
  ['空条件',sample('n++;','}while();'),'structural-rejection'],
  ['後判定の未初期化',main('int n;\ndo{\nprintf("X");\n}while(n);'),'runtime-error'],
  ['無限ループ',sample('n++;','}while(1);'),'safety-limit'],
  ['doに含まれるscanfの誤書式',sample('scanf("%s", &n);'),'structural-rejection'],
  ['continueは対象外',sample('continue;'),'structural-rejection']
]){
  test(name, () => {
    const {result,log}=run(code);
    assert.equal(result.executionStop.stopKind,stop);
    if(stop==='safety-limit'){
      assert.equal(scalar(result,'n'),'500');
      assert.equal(decisions(log).at(-1).decision.next,'limit');
      assert.equal(log.events.filter(event=>event.kind==='body-enter').length,500);
    }
  });
}
for(const [type,spec,input,out] of [['float','%f','2.5','2.500000'],['double','%lf','2.5','2.500000'],['char','%c','A','A']]){
  test('既存型入力 '+type, () => {
    const {result}=run(main(`${type} n;\ndo{\nscanf("${spec}", &n);\n}while(0);\nprintf("${spec}", n);`),input);
    assertSuccess(result);
    assert.equal(result.output,out);
  });
}
for(const [expression,want] of [
  ['(float)n','3.000000'],['(float)(-2.75)','-2.750000'],['(float)0','0.000000'],
  ['(float)n / 2','1.500000'],['(float)16777217','16777216.000000'],
  ['(float)(n + 2) / (float)2','2.500000'],['(float)(double)(int)3.9','3.000000'],
  ['(double)(int)3.9','3.000000']
]){
  test('キャスト '+expression, () => {
    const {result}=run(main('int n = 3;\nfloat v = '+expression+';\nprintf("%f", v);'));
    assertSuccess(result);
    assert.equal(result.output,want);
  });
}
for(const expression of ['(float)','(float) (1/0)','(float)'+('9'.repeat(40))+'.0','(long)2']){
  test('不正キャスト '+expression.slice(0,20), () => {
    const {result}=run(main('float v = '+expression+';\nprintf("AFTER");'));
    assert(result.hasWarnings);
    assert(!result.output.includes('AFTER'));
  });
}
test('既存main直下scanfは従来どおり', () => {
  const code=main('int v;\nscanf("%d", &v);\nprintf("%d", v);');
  assert.equal(run(code).result.inputRequired,true);
  assert.equal(run(code,'5').result.output,'5');
});
test('継続INPUTで上限を回避できない', () => {
  const {result}=run(reciprocal,Array(500).fill('0').concat('4').join('\n'));
  assert.equal(result.executionStop.stopKind,'safety-limit');
  assert.equal(result.inputRequired,false);
  assert.equal(result.steps.filter(step=>step.scanfInput?.rawInput==='4').length,0);
});
test('説明が長くてもscanfとprintfのSTEPおよび入力行を保持', () => {
  const values=Array(8).fill('0').concat('4');
  const {result,log}=run(reciprocal,values.join('\n'));
  assertSuccess(result);
  assert.deepEqual(Array.from(result.steps.filter(step=>step.scanfInput),step=>step.scanfInput.inputLineIndex),
    values.map((_,index)=>index));
  assert.equal(result.steps.filter(step=>step.printfOutput).length,10);
  assert.equal(decisions(log).length,9);
});
test('Function Assistでfloatキャスト、配列添字はint結果', () => {
  const code='#include <stdio.h>\nint identity(int n);\nint main(void){\nint n;\nn = identity(3);\nreturn 0;\n}\nint identity(int n){\nreturn (float)n;\n}';
  assert.equal(engine.run({code,route:'function'}).result.ok,true);
  const {result}=run(main('int a[2] = {0, 1};\nprintf("%d", a[(float)1]);'));
  assert(result.hasWarnings);
});

const pass=rows.filter(row=>row.pass).length;
const report={total:rows.length,pass,fail:rows.length-pass,rows};
if(process.argv[4]){
  fs.mkdirSync(process.argv[4],{recursive:true});
  fs.writeFileSync(path.join(process.argv[4],'L-DO1_ENGINE.json'),JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify(report));
process.exitCode=report.fail ? 1 : 0;
