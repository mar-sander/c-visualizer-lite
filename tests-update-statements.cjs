'use strict';

// L-UPDATE1: 分岐構文・実行状態・観測を同じ公開用ソースで検査します。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {engines, main, program, api} = require('./unified-trace-tests/support.cjs');
const engine = engines();
const [url, , directory] = process.argv.slice(2);
const rows = [];

const triangle = [
  '#include <stdio.h>', '', 'int main(void){',
  '    int i, j = 5, count = 0;', '',
  '    for(i = 1; i <= 15; i++){',
  '        printf("*");', '        count++;', '',
  '        if(count == j){', '            printf("\\n");',
  '            j--;', '            count = 0;', '        }', '    }', '',
  '    return 0;', '}'
].join('\n');
const triangleOutput = '*****\n****\n***\n**\n*\n';
const triangleVariables = [['i','16'],['j','0'],['count','0']];
const compound = String.raw`#include <stdio.h>

int main(void){
    int i;
    int sum = 0;

    for(i = 1; i <= 5; i++){
        if(i % 2 == 0){
            sum += i;
        }
    }

    printf("%d\n", sum);
    return 0;
}`;
const compoundVariables = [['i','6'],['sum','6']];
const stagedInput = main([
  'int n, i, count = 0;',
  'scanf("%d", &n);',
  'for(i = 0; i < n; i++){',
  '    if(i < 2){', '        count++;', '    }', '}',
  'printf("%d ", count);', 'scanf("%d", &n);', 'printf("%d", n);'
].join('\n'));

async function check(name, run){
  try {
    await run();
    rows.push({name,pass:true});
  } catch(error) {
    rows.push({name,pass:false,error:error.stack});
  }
}
const regular = (body, options={}) => engine.run({code:main(body),...options});
const changes = (record, kind, name) => record.events.filter(e=>e.kind===kind)
  .flatMap(e=>e.writes.filter(w=>w.name===name).map(w=>[e.line,w.before.value,w.after.value]));
const value = ({product},name) => product.variables.find(([key])=>key===name)?.[1];
const branch = (line, declaration) => regular(declaration+'\nif(1){\n    '+line+'\n}');
const finished = run => assert.equal(run.record.execution.state, 'completed');
const loopRows = record => api.projectTrace(record,{table:'loops',columns:['main:i','main:j','main:count']}).data.rows;

async function modelChecks(){
  await check('L-UPDATE2 必須例の出力・最終値・条件・TRACEを通常代入と比較',()=>{
    const run=engine.run({code:compound});
    const simple=engine.run({code:compound.replace('sum += i;','sum = sum + i;')});
    for(const result of [run,simple]){
      finished(result);
      assert.equal(result.product.output,'6\n');
      assert.deepEqual(result.product.variables,compoundVariables);
      const decisions=result.record.events.filter(event=>event.kind==='branch-condition');
      assert.deepEqual(decisions.map(event=>event.decision.result),[false,true,false,true,false]);
    }
    assert.deepEqual(changes(run.record,'update','sum'),[[9,0,2],[9,2,6]]);
    assert.deepEqual(changes(simple.record,'assign','sum'),[[9,0,2],[9,2,6]]);
    const states = record => api.projectTrace(record,{table:'loops',columns:['main:i','main:sum']}).data.rows
      .map(row=>[row.condition,row.bodyAfter?.['main:sum']?.value]);
    assert.deepEqual(states(run.record),states(simple.record));
    const steps=run.product.steps.filter(step=>step.lineNo===9);
    assert.equal(steps.length,2);
    assert.match(steps[0].text,/0 から 2.*右辺 i の値は 2.*演算結果は 2.*格納後は 2/);
    assert.match(steps[1].text,/2 から 6.*右辺 i の値は 4.*演算結果は 6.*格納後は 6/);
  });
  await check('L-UPDATE2 main直下とif/else if/elseの選択された枝で += / -=',()=>{
    const chain=[
      'if(n==1){','    sum += d;',
      '} else if(n==2){','    sum -= d;',
      '} else {','    sum += sum;','}'
    ].join('\n');
    for(const [n,expected] of [[1,'10'],[2,'5'],[3,'18']]){
      const run=regular('int sum=9,d=3,n='+n+';\nsum -= d;\nsum += n;\n'+chain);
      finished(run);
      assert.equal(value(run,'sum'),expected);
      assert.equal(changes(run.record,'update','sum').length,3);
    }
    const nested=regular('int n=3,d=2;\nif(1){\n    if(1){\n        n -= d;\n    }\n}');
    finished(nested);
    assert.equal(value(nested,'n'),'1');
  });
  await check('L-UPDATE2 for・while本体と多重forの条件分岐で同じ単文を実行',()=>{
    const run=regular([
      'int i=0,j,d=2,sum=0;',
      'while(i<2){','    i++;','    if(i==1){','        sum += d;',
      '    } else {','        sum -= i;','    }','}',
      'for(i=0;i<2;i++){','    for(j=0;j<3;j++){','        if(j==1){',
      '            sum -= d;','        } else {','            sum += j;','        }','    }','}',
      'printf("%d",sum);'
    ].join('\n'));
    finished(run);
    assert.equal(run.product.output,'0');
    assert.deepEqual(changes(run.record,'update','sum').map(write=>write[2]),[2,0,0,-2,0,0,-2,0]);
    assert.deepEqual(run.record.events.filter(e=>e.kind==='update'&&e.writes.some(w=>w.name==='sum')).map(e=>e.path.length),
      [1,1,2,2,2,2,2,2]);
  });
  await check('L-UPDATE2 型変換・自己参照・演算結果と格納値',()=>{
    const run=regular([
      "int x=3; double d=1.75; float f=16777216.0f, unit=1.0f; char c='A', bump=1;",
      'if(1){','    x -= d;','    f += unit;','    d += d;','    c += bump;','}'
    ].join('\n').replaceAll('; ', ';\n'));
    finished(run);
    assert.deepEqual(['x','f','d','c'].map(name=>value(run,name)),['1','16777216','3.5',"'B' (66)"]);
    const step=run.product.steps.find(step=>step.text.includes('更新：x -= d'));
    assert.match(step.text,/右辺 d の値は 1\.75.*演算結果は 1\.25（double型）.*格納後は 1（int型）/);
  });
  await check('L-UPDATE2 未宣言・未初期化・範囲外で書き込みを確定しない',()=>{
    for(const [declaration,statement,target,expected] of [
      ['int n=4;','n += missing;','n','4'],
      ['int n=4,d;','n -= d;','n','4'],
      ['int n,d=2;','n += d;','n','未初期化'],
      ['int d=2;','missing += d;','d','2'],
      ['int n=9007199254740991,d=1;','n += d;','n','9007199254740991']
    ]){
      const run=regular(declaration+'\nint i;\nfor(i=0;i<2;i++){\n    if(1){\n        '+statement+'\n    }\n}\nprintf("AFTER");');
      assert.equal(run.product.executionStop.stopKind,'runtime-error');
      assert.equal(run.product.output,'');
      assert.equal(value(run,target),expected);
      assert.equal(run.product.diagnostics[0].lineNo,7);
      assert.equal(run.record.events.some(e=>['update','for-update'].includes(e.kind)),false);
    }
    const skipped=regular('int n=4,d;\nif(0){\n    n += d;\n} else {\n    n -= n;\n}');
    finished(skipped);
    assert.equal(value(skipped,'n'),'0');
    assert.equal(changes(skipped.record,'update','n').length,1);
  });
  await check('L-UPDATE2 複合代入でも500回完走と501回目の手前で停止',()=>{
    for(const max of [500,501]){
      const run=regular('int n=0,d=1;\nwhile(n<'+max+'){\n    if(1){\n        n += d;\n    }\n}');
      assert.equal(value(run,'n'),'500');
      assert.equal(run.product.executionStop?.stopKind,max===501?'safety-limit':undefined);
      assert.equal(changes(run.record,'update','n').length,500);
    }
  });
  await check('L-UPDATE2 Function Assistのサブ関数内forの識別子右辺とスコープを維持',()=>{
    const definition='int f(int n){\nint i, sum=0;\nfor(i=1;i<=n;i++){\n    sum += i;\n    sum -= n;\n}\nreturn sum;\n}';
    const call='int n=3, sum=99, result;\nresult=f(n);\nprintf("%d %d",result,sum);';
    const run=engine.run({code:program(definition,call),route:'function'});
    assert.equal(run.product.status,'completed');
    assert.equal(run.product.output,'-3 99');
    const steps=run.product.steps.filter(step=>step.loopUpdate?.operandExpression==='i');
    assert.deepEqual(steps.map(step=>step.loopUpdate.operand),[1,2,3]);
    assert.ok(steps.every(step=>step.scopeId==='f#1'));
    const rejected=engine.run({code:program(definition.replace('i++){','i+=n){'),call),route:'function'});
    assert.equal(rejected.product.status,'error');
    assert.equal(rejected.product.output,'');
  });
  await check('逆三角形のRESULT・分岐・ループの全推移と通常代入対照',()=>{
    const actual=engine.run({code:triangle});
    const alternate=engine.run({code:triangle.replace('j--;','j = j - 1;')});
    for(const run of [actual,alternate]){
      finished(run);
      assert.equal(run.product.output,triangleOutput);
      assert.deepEqual(run.product.variables,triangleVariables);
    }
    const delta=[[12,5,4],[12,4,3],[12,3,2],[12,2,1],[12,1,0]];
    assert.deepEqual(changes(actual.record,'update','j'),delta);
    assert.deepEqual(changes(alternate.record,'assign','j'),delta);
    assert.equal(changes(actual.record,'for-update','i').length,15);
    assert.equal(changes(actual.record,'update','count').length,15);
    assert.deepEqual(changes(actual.record,'assign','count').map(x=>x[2]),[0,0,0,0,0]);
    const allState = record => loopRows(record).map(({condition,conditionAt,bodyBefore,bodyAfter,updateAfter})=>
      ({condition,conditionAt,bodyBefore,bodyAfter,updateAfter}));
    assert.deepEqual(allState(actual.record),allState(alternate.record));
    const branchDecisions = record => record.events.filter(e=>e.kind==='branch-condition').map(e=>e.decision);
    assert.deepEqual(branchDecisions(actual.record),branchDecisions(alternate.record));
    assert.deepEqual(loopRows(actual.record).map(x=>x.condition),[...Array(15).fill(true),false]);
    assert.equal(loopRows(actual.record).at(-1).conditionAt['main:i'].value,16);
    assert.equal(actual.product.steps.find(s=>s.lineNo===12).text.includes('更新：j--'),true);
    assert.deepEqual(actual.product,engine.disabled({code:triangle}));
  });
  await check('条件チェーン3枝と二重ifのいずれも選択側のみ更新',()=>{
    const run=regular([
      'int i, n = 0;', 'for(i=0;i<3;i++){',
      '    if(i == 0){','        ++n;',
      '    } else if(i == 1){','        n += 2;',
      '    } else {','        --n;','    }','}',
      'if(n == 2){','    if(1){','        n -= -3;','    }','}'
    ].join('\n'));
    finished(run);
    assert.equal(value(run,'n'),'5');
    assert.deepEqual(changes(run.record,'update','n').map(x=>x[2]),[1,3,2,5]);
  });
  await check('二重・三重forの本文更新を各ループ階層の状態へ記録',()=>{
    const run=regular([
      'int i,j,k,n=0;', 'for(i=0;i<2;i++){','    for(j=0;j<2;j++){',
      '        if(j==0){','            n++;','        }',
      '        for(k=0;k<2;k++){','            if(k==1){','                n+=2;','            }','        }','    }','}'
    ].join('\n'));
    finished(run);
    assert.equal(value(run,'n'),'10');
    const paths=run.record.events.filter(e=>e.kind==='update').map(e=>e.path.length);
    assert.deepEqual(paths,[2,3,3,2,3,3]);
  });
  await check('未選択側は未宣言・未初期化を評価せず、0反復も未実行',()=>{
    const run=regular([
      'int i, x;', 'for(i=0;i<0;i++){','    if(1){','        x++;','    }','}',
      'while(i<0){','    if(1){','        missing++;','    }','}',
      'if(0){','    ++missing;','} else {','    i++;','}'
    ].join('\n'));
    finished(run);
    assert.equal(value(run,'i'),'1');
    assert.equal(value(run,'x'),'未初期化');
    assert.equal(run.product.diagnostics.length,0);
    assert.equal(run.record.events.filter(e=>e.kind==='update').length,1);
  });
  for(const statement of ['i -= d * 2;','i += d + 1;','i *= 2;','i /= 2;','i %= 2;','i = d++;','i += ;','a[i++]++;','(*p)++;']){
    await check('未選択枝の対象外構文を事前拒否 '+statement,()=>{
      const run=regular('int i=9,d=2;\nfor(i=0;i<0;i++){\n    if(0){\n        '+statement+'\n    }\n}\nprintf("AFTER");');
      assert.equal(value(run,'i'),'9');
      assert.equal(run.product.output,'');
      assert.equal(run.product.executionStop.stopKind,'structural-rejection');
      assert.equal(run.record.events.some(e=>e.kind==='for-init'),false);
    });
  }
  await check('ループ直下とforヘッダーの識別子右辺を維持',()=>{
    const run=regular('int i,d=2,n=0;\nfor(i=0;i<3;i+=d){\n    n+=d;\n}\nwhile(i<5){\n    i+=d;\n}');
    finished(run);
    assert.equal(value(run,'n'),'4');
    assert.equal(value(run,'i'),'6');
    assert.deepEqual(changes(run.record,'for-update','i').map(x=>x[2]),[2,4]);
  });
  await check('本文の制御変数変更がヘッダー・次回判定に伝わりbreakで停止',()=>{
    const run=regular([
      'int i;', 'for(i=0;i<10;i++){','    if(i==0){','        i+=2;',
      '    } else {','        i++;','        break;','    }','}',
      'printf("%d",i);'
    ].join('\n'));
    finished(run);
    assert.equal(run.product.output,'4');
    assert.deepEqual(changes(run.record,'update','i').map(x=>x[2]),[2,4]);
    assert.deepEqual(changes(run.record,'for-update','i').map(x=>x[2]),[3]);
    assert.equal(run.record.events.filter(e=>e.kind==='loop-condition').length,2);
    assert.equal(run.record.events.filter(e=>e.kind==='branch-condition').length,2);
  });
  await check('float丸め、double、char昇格、int負数・切捨て・負ゼロ',()=>{
    const float=branch('x++;','float x = 16777216.0f;');
    const double=branch('x++;','double x = 16777216.0;');
    const char=branch('x += 1;',"char x = 'A';");
    const negative=branch('--x;','int x = 0;');
    const zero=branch('x -= 1.75;','int x = 1;');
    const mixed=branch('x -= 1.75;','int x = 3;');
    for(const run of [float,double,char,negative,zero,mixed]) finished(run);
    assert.equal(value(float,'x'),'16777216');
    assert.equal(value(double,'x'),'16777217');
    assert.equal(value(char,'x'),"'B' (66)");
    assert.equal(value(negative,'x'),'-1');
    assert.equal(value(mixed,'x'),'1');
    assert.equal(value(zero,'x'),'0');
    assert.ok(Object.is(changes(zero.record,'update','x')[0][2],0));
  });
  await check('通常mainの更新失敗は警告と値の保持を伴い後続行を実行',()=>{
    for(const [declaration,statement,expected] of [
      ['int x;','x++;','未初期化'],
      ['int x=1;','missing++;','1'],
      ['char x=127;','x++;','コード値127'],
      ['char x=0;','--x;',"'\\0' (0)"],
      ['int x=9007199254740991;','x++;','9007199254740991']
    ]){
      const run=regular(declaration+'\nif(1){\n    '+statement+'\n    printf("IN");\n}\nprintf("AFTER");');
      assert.equal(run.product.output,'INAFTER');
      assert.equal(value(run,'x'),expected);
      assert.equal(run.record.execution.state,'warning-continued');
      assert.equal(run.product.diagnostics.length,1);
      assert.equal(run.record.events.some(e=>e.kind==='update'),false);
    }
  });
  for (const [label,header] of [['for','for(i=0;i<2;i++){'],['while','while(i<2){']]){
    await check(label+'分岐の更新失敗から実行停止を伝播',()=>{
      const run=regular('int i=0,x;\n'+header+'\n    if(1){\n        ++x;\n        printf("BRANCH");\n    }\n    printf("BODY");\n    i++;\n}\nprintf("AFTER");');
      assert.equal(value(run,'x'),'未初期化');
      assert.equal(value(run,'i'),'0');
      assert.equal(run.product.output,'');
      assert.equal(run.product.executionStop.stopKind,'runtime-error');
      assert.equal(run.record.events.filter(e=>e.kind==='loop-condition').length,1);
      assert.equal(run.record.events.some(e=>['update','for-update'].includes(e.kind)),false);
    });
  }
  await check('500回完走と501回目直前の停止、TRACE記録打ち切りの独立性',()=>{
    const make=(loop,max)=>main(loop==='for'
      ? 'int i,n=0;\nfor(i=0;i<'+max+';i++){\n    if(1){\n        n++;\n    }\n}'
      : 'int n=0;\nwhile(n<'+max+'){\n    if(1){\n        n++;\n    }\n}');
    for(const loop of ['for','while']){
      for(const max of [500,501]){
        const code=make(loop,max);
        const run=engine.run({code});
        assert.equal(value(run,'n'),'500');
        assert.equal(run.product.executionStop?.stopKind,max===501?'safety-limit':undefined);
        const capped=engine.run({code,limits:{events:12}});
        assert.equal(capped.record.coverage.complete,false);
        assert.equal(capped.record.events.length,12);
        assert.deepEqual(capped.product,run.product);
      }
    }
  });
  await check('FUNCTION ASSISTの分岐returnと独立した更新文拒否の維持',()=>{
    const call='int x;\nx=f(8);\nprintf("%d",x);';
    const normal=program('int f(int n){\nif(n>0){\nreturn n-1;\n}else{\nreturn 0;\n}\n}',call);
    const supported=engine.run({code:normal,route:'function'});
    assert.equal(supported.product.output,'7');
    assert.ok(supported.record.events.some(e=>e.kind==='return-assign'));
    for(const code of [
      normal.replace('n-1;', 'n++;'),
      program('int f(int n){\nn++;\nreturn n;\n}',call),
      normal.replace('x=f(8);','x=f(8);\nx++;')
    ]){
      const rejected=engine.run({code,route:'function'});
      assert.equal(rejected.product.status,'error');
      assert.equal(rejected.product.output,'');
      assert.equal(rejected.product.steps.some(step=>step.kind==='assign'),false);
    }
  });
}

async function browserChecks(){
  const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  try {
    for(const width of [390,1280]){
      await check('L-UPDATE2 Chrome RESULT・TRACE・STEP・実行ハイライト '+width,async()=>{
        const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
        const page=await context.newPage();
        page.setDefaultTimeout(8000);
        try {
          await page.goto(url);
          await runPage(page,compound);
          assert.equal(await page.locator('.result-value').textContent(),'6\n');
          assert.deepEqual(await page.evaluate(()=>cVisualizerLiteResult.variables),compoundVariables);
          await page.locator('.result-flow-button').click();
          const table=page.locator('.trace-notebook tbody tr');
          assert.equal(await table.count(),6);
          assert.equal(await table.last().getAttribute('data-result'),'no');
          assert.deepEqual(await page.locator('.trace-exit dd').allTextContents(),['6','6']);
          await page.locator('.trace-quick-nav').getByRole('button',{name:/^STEP /}).click();
          const indices=await page.evaluate(()=>currentSteps.flatMap((step,index)=>step.lineNo===9?[index]:[]));
          assert.equal(indices.length,2);
          const show=index=>page.locator('#step-slider').evaluate((slider,value)=>{
            slider.value=String(value+1);slider.dispatchEvent(new Event('input',{bubbles:true}));
          },index);
          for(const [index,sum] of [[indices[0],'2'],[indices[1],'6'],[indices[0],'2']]){
            await show(index);
            assert.match(await page.locator('.step-code').textContent(),/sum \+= i;/);
            assert.match(await page.locator('.flow-detail').first().textContent(),new RegExp('格納後は '+sum));
            assert.match(await page.evaluate(()=>editor.lineInfo(8).bgClass),/CodeMirror-execution-line/);
            assert.equal(await page.evaluate(()=>currentSteps[activeStep].variablesAtStep.find(v=>v[0]==='sum')[1]),sum);
          }
        } finally { await context.close(); }
      });
    }
    for(const width of [390,900,1440]){
      await check('Chrome RUN／TRACE TABLE／STEP 往復 '+width,async()=>{
        const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
        const page=await context.newPage();
        page.setDefaultTimeout(8000);
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        try {
          await page.goto(url);
          await runPage(page,triangle);
          assert.equal(await page.locator('.result-value').textContent(),triangleOutput);
          const result=await page.evaluate(()=>cVisualizerLiteResult);
          assert.deepEqual(result.variables,triangleVariables);
          await page.locator('.result-flow-button').click();
          const table=page.locator('.trace-notebook tbody tr');
          assert.equal(await table.count(),16);
          assert.equal(await table.last().locator('.trace-condition').textContent(),'16 <= 15');
          assert.equal(await table.last().getAttribute('data-result'),'no');
          assert.deepEqual(await page.locator('.trace-exit dd').allTextContents(),['16','0','0']);
          const stepNav=page.locator('.trace-quick-nav').getByRole('button',{name:/^STEP /});
          await stepNav.click();
          const updateIndex=await page.evaluate(()=>currentSteps.findIndex(s=>s.lineNo===12&&s.text.includes('更新：j--')));
          assert.ok(updateIndex>=0);
          const navigateStep=async index=>page.locator('#step-slider').evaluate((node,value)=>{
            node.value=String(value+1);node.dispatchEvent(new Event('input',{bubbles:true}));
          },index);
          await navigateStep(updateIndex);
          assert.ok((await page.locator('.step-code').textContent()).includes('j--;'));
          const original=await page.evaluate(()=>currentSteps[activeStep].variablesAtStep);
          await navigateStep(updateIndex+1);
          await navigateStep(updateIndex);
          assert.deepEqual(await page.evaluate(()=>currentSteps[activeStep].variablesAtStep),original);
          assert.deepEqual(errors,[]);
        } finally { await context.close(); }
      });
    }
    await check('Chrome RUN→2回のINPUTで更新が二重計上されない',async()=>{
      const context=await browser.newContext({viewport:{width:390,height:900},reducedMotion:'reduce'});
      const page=await context.newPage();
      page.setDefaultTimeout(8000);
      try {
        await page.goto(url);
        await runPage(page,stagedInput);
        assert.equal(await page.evaluate(()=>cVisualizerLiteResult.inputRequest.ordinal),1);
        const field=page.locator('#scanfInput');
        if(!await field.isVisible()) await page.locator('#scanf-accordion-toggle').click();
        await field.fill('3');
        await page.locator('#input-submit').click();
        await settle(page);
        assert.equal(await page.evaluate(()=>cVisualizerLiteResult.inputRequest.ordinal),2);
        assert.equal(await page.evaluate(()=>cVisualizerLiteResult.output),'2 ');
        assert.deepEqual(await page.evaluate(()=>[...inputConsumption.rows]),[0]);
        await field.fill('3\n7');
        await page.locator('#input-submit').click();
        await settle(page);
        assert.equal(await page.evaluate(()=>cVisualizerLiteResult.output),'2 7');
        assert.deepEqual(await page.evaluate(()=>[...inputConsumption.rows]),[0,1]);
        const writes=await page.evaluate(()=>LiteTraceProjection.getCurrentTrace().record.events
          .filter(e=>e.kind==='update').flatMap(e=>e.writes).filter(w=>w.name==='count').map(w=>w.after.value));
        assert.deepEqual(writes,[1,2]);
        await page.locator('.result-flow-button').click();
        assert.equal(await page.locator('.trace-notebook tbody tr').count(),4);
      } finally { await context.close(); }
    });
  } finally { await browser.close(); }
}

const settle=page=>page.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
async function runPage(page,code){
  await page.evaluate(source=>editor.setValue(source),code);
  await page.locator('#visualize').click();
  await settle(page);
}

(async()=>{
  await modelChecks();
  if(url) await browserChecks();
  const passed=rows.filter(row=>row.pass).length;
  const report={total:rows.length,passed,failed:rows.length-passed,rows};
  if(directory){
    fs.mkdirSync(directory,{recursive:true});
    fs.writeFileSync(path.join(directory,'update-statements.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify({...report,rows:rows.filter(row=>!row.pass)},null,2));
  if(report.failed) process.exitCode=1;
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
