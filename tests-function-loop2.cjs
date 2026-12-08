'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {engines,api}=require('./unified-trace-tests/support.cjs');
const {createEngine}=require('./trace-tests/engine.cjs');
const TraceNotebook=require('./trace-ui-model.js');
const {p100,p101}=fixtures();
function fixtures(){
  const p100=fs.readFileSync(path.join(__dirname,'tests-function-loop1.cjs'),'utf8').match(/const p100=String.raw`([^`]+)`;/)[1];
  const p101=JSON.parse(fs.readFileSync(path.join(__dirname,'tests-typed-functions.cjs'),'utf8').match(/const EXAM05=("(?:\\.|[^"\\])*");/)[1]);
  return {p100,p101};
}
const engine=engines(),router=createEngine(__dirname);
const [url,,out]=process.argv.slice(2);
const rows=[];
async function check(group,name,fn){
  try{rows.push({group,name,...await fn(),pass:true});}
  catch(error){rows.push({group,name,pass:false,error:error.stack});}
}
const run=(code,limits)=>engine.run({code,route:'function',limits});
const render=(record,source='')=>TraceNotebook.create(record,source,()=>{throw Error('FA visualization must not tokenize');});
const sumSteps=p100.replace(/\b(total|sta|stp|cnt|wa)\b/g,name=>({total:'countFrom',sta:'first',stp:'last',cnt:'k',wa:'acc'})[name]);
const calls=(first,second)=>p100.replace('total(1, 10)',`total(${first}, 0)`).replace('total(2, 10)',`total(${second}, 0)`);
const main=(loop)=>`int demo(int bound); int main(void){ int result; result=demo(600); printf("%d",result); return 0; }
int demo(int bound){ int i, acc=0, d; for(i=0;i<bound;i++){${loop}} return acc; }`;
const plateau=main('acc+=i;');
const arithmeticFailure=main('acc=7/(i-1);');
const uninitializedFailure=main('acc+=d;');
const coreNoLoop='int main(void){return 0;}';
const visitsOf=(code,limits)=>{const {record,product}=run(code,limits); return {model:render(record,code),record,product};};
const resultText='奇数の和=25\n偶数の和=30\n';
const expected=[
  [[1,3,5,7,9,11],[1,4,9,16,25,25],25],
  [[2,4,6,8,10,12],[2,6,12,20,30,30],30]
];
async function nodeChecks(){
  await check('model','P100 product route and function execution',()=>{
    assert.equal(router.classify(p100).route,'CONFIRM');
    const {product,record}=run(p100);
    assert.equal(product.output,resultText);
    assert.equal(product.variables.find(v=>v.name==='gokei').value,30);
    assert.equal(record.events.length,56);
    return {stdout:product.output,steps:product.steps.length,events:record.events.length};
  });
  await check('model','P100 all twelve rows, two visits and return links',()=>{
    const {product,model,record}=visitsOf(p100);
    assert.deepEqual(api.describeTrace(record).tables,['statements','calls','loops']);
    assert.deepEqual(model.roots.map(visit=>visit.callLabel),['total(1, 10)','total(2, 10)']);
    const tables=model.roots.map((visit,index)=>{
      const column=visit.scopeId+':wa';
      const [counters,sums,returned]=expected[index];
      assert.equal(visit.initial.writes[0].after.value,index+1);
      assert.deepEqual(visit.columns.map(model.label),['cnt','wa','sta','stp']);
      const page=model.page(visit);
      assert.deepEqual(page.rows.map(row=>row.condition),[true,true,true,true,true,false]);
      assert.deepEqual(page.rows.map(row=>row.conditionAt[visit.control].value),counters);
      assert.deepEqual(page.rows.map(row=>model.cell(row,column).value.value),sums);
      assert.deepEqual(page.rows.map(row=>row.expression),counters.map(n=>n+' <= 10'));
      assert.equal(visit.callReturn,String(returned));
      assert.equal(visit.callRestore,'gokei = '+returned);
      assert.equal(model.exit(visit).cells[visit.control].value,counters.at(-1));
      assert(page.rows.every(row=>product.steps[row.flow.step-1].loop.visitId===visit.id));
      return {visit:visit.id,header:visit.header,returned,counters,sums};
    });
    assert.notEqual(model.roots[0].id,model.roots[1].id);
    return {tables};
  });
  await check('model','Ordinary assignment changes control inside the body and update is separate',()=>{
    const code=main('i=i+1; acc=i;').replace('demo(600)','demo(3)');
    const {model}=visitsOf(code);
    const visit=model.roots[0], page=model.page(visit);
    assert.deepEqual(page.rows.map(row=>row.conditionAt[visit.control].value),[0,2,4]);
    assert.deepEqual(page.rows.slice(0,2).map(row=>row.bodyAfter[visit.control].value),[1,3]);
    assert.deepEqual(page.rows.slice(0,2).map(row=>row.updateAfter[visit.control].value),[2,4]);
  });
  await check('model','Generic names, independent parameter and local columns',()=>{
    const {model}=visitsOf(sumSteps);
    assert.deepEqual(model.roots.map(visit=>visit.callLabel),['countFrom(1, 10)','countFrom(2, 10)']);
    assert.deepEqual(model.roots.map(visit=>visit.columns.map(model.label)),[
      ['k','acc','first','last'],['k','acc','first','last']]);
  });
  await check('model','Zero and one iteration',()=>{
    const {model}=visitsOf(calls(1,0));
    assert.deepEqual(model.roots.map(visit=>model.page(visit).rows.map(row=>row.condition)),[[false],[true,false]]);
    assert.deepEqual(model.roots.map(visit=>visit.callReturn),['0','0']);
  });
  await check('model','Decrement',()=>{
    const code=main('acc+=i;').replace('i=0;i<bound;i++','i=3;i>0;--i');
    const {model}=visitsOf(code);
    const visit=model.roots[0];
    assert.deepEqual(model.page(visit).rows.map(row=>row.conditionAt[visit.control].value),[3,2,1,0]);
    assert.equal(visit.callReturn,'6');
  });
  await check('model','Independent sequential loops in one call',()=>{
    const code=main('acc+=i;').replace('demo(600)','demo(2)').replace('return acc;', 'for(i=0;i<bound;i++){acc+=i;} return acc;');
    const {model}=visitsOf(code);
    assert.equal(model.roots.length,2);
    assert.notEqual(model.roots[0].id,model.roots[1].id);
    assert.equal(model.roots[0].scopeId,model.roots[1].scopeId);
    assert.deepEqual(model.roots.map(visit=>model.page(visit).rows.length),[3,3]);
  });
  await check('model','Limit row and paging',()=>{
    const {model,product}=visitsOf(plateau);
    assert.equal(product.status,'safety-stop');
    assert.equal(product.diagnostics[0].code,'FOR_ITERATION_LIMIT');
    const visit=model.roots[0],last=model.page(visit,27);
    assert.equal(last.total,501);
    assert.equal(last.rows.at(-1).next,'limit');
    assert.equal(last.rows.at(-1).condition,true);
    assert.equal(last.rows.at(-1).iteration,null);
    assert.equal(last.rows.at(-1).conditionAt[visit.control].value,500);
    assert.equal(visit.callReturn,null);
    assert.match(model.exit(visit).caption,/上限/);
  });
  for(const [name,code] of [['算術停止',arithmeticFailure],['未初期化停止',uninitializedFailure]]){
    await check('model',name,()=>{
      const {model,product}=visitsOf(code);
      assert.equal(product.status,'error');
      const visit=model.roots[0],last=model.page(visit).rows.at(-1);
      assert.equal(last.bodyEndSeq,null);
      assert.equal(last.flow.state,'no-flow-step');
      assert.equal(visit.callReturn,null);
      assert.match(model.exit(visit).caption,/処理が停止/);
      return {message:product.diagnostics[0].message};
    });
  }
  const observations=run(p100).record.events;
  const enter=observations.find(event=>event.kind==='loop-enter');
  const body=observations.find(event=>event.kind==='update');
  const no=observations.find(event=>event.kind==='loop-condition' && !event.decision.result);
  for(const [name,cap] of [['訪問前打ち切り',enter.seq-1],['本体途中打ち切り',body.seq],['NO直後打ち切り',no.seq]]){
    await check('model',name,()=>{
      const {model,product,record}=visitsOf(p100,{events:cap});
      assert.equal(product.output,resultText);
      assert.equal(record.coverage.complete,false);
      if(!model?.roots.length){assert.equal(TraceNotebook.canShow(record),false);return;}
      const visit=model.roots[0];
      assert.equal(visit.callReturn,null);
      assert.match(model.exit(visit).caption,/打ち切り/);
      const last=model.page(visit).rows.at(-1);
      if(last?.next==='body') assert.equal(last.bodyAfter.state,'not-recorded');
    });
  }
  await check('model','P101 and ordinary TRACE contract',()=>{
    const {product,record}=run(p101);
    assert.equal(product.output,'面積=25.000000\n');
    assert.deepEqual(api.describeTrace(record).tables,['statements','calls']);
    assert.equal(TraceNotebook.canShow(record),false);
    assert.equal(router.classify(coreNoLoop).route,'NORMAL');
    const normal=engine.run({code:'int main(void){\nint i;\nfor(i=0;i<2;i++){\nprintf(\"%d\",i);\n}\nreturn 0;\n}'});
    assert.equal(normal.product.output,'01');
    assert.equal(render(normal.record).roots.length,1);
  });
  await check('model','Unsupported for body is rejected by product routing',()=>{
    const code=p100.replace('wa += cnt;','break;');
    assert.equal(router.classify(code).route,'DIAGNOSTIC');
  });
  await check('model','Before / operand / computed / stored and independent snapshots',()=>{
    const {product}=run(p100);
    const step=product.steps.find(s=>s.functionEvent==='update');
    assert.deepEqual([step.loopUpdate.before,step.loopUpdate.operand,step.loopUpdate.computed,step.loopUpdate.stored],[0,1,1,1]);
    const list=product.steps;
    const app=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
    const helper=app.slice(app.indexOf('function describeFunctionLoopStep'),app.indexOf('const renderFunctionAssistStep'));
    const script=fs.readFileSync(path.join(__dirname,'script.js'),'utf8');
    const nodes=new Map(['codeInput','outputResult','variableState','stepResult','codePreview','hintResult']
      .map(id=>[id,{value:'',innerHTML:'',textContent:''}]));
    const document={getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[],
      createElement:()=>({set innerHTML(value){this.textContent=value.replace(/<[^>]*>/g,'');},textContent:''})};
    const context=vm.createContext({step,prior:list[step.step-2],document,window:{addEventListener(){}}});
    vm.runInContext(fs.readFileSync(path.join(__dirname,'safe-math-builtins.js'),'utf8'),context);
    vm.runInContext(script,context);
    const description=vm.runInContext(helper+'\ndescribeFunctionLoopStep(step,prior)',context);
    assert.match(description,/wa の更新前は 0、cnt の値は 1。 0 \+ 1 = 1 を計算し、整数型の wa に 1 を格納/);
    assert.equal(list[step.step-2].scopesAtStep[1].variables.find(v=>v.name==='wa').value,0);
    assert.equal(list[step.step-1].scopesAtStep[1].variables.find(v=>v.name==='wa').value,1);
    return {description};
  });
}

async function browserChecks(){
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',timeout:12000});
  try{
    const settle=page=>page.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
    const start=async(page,code)=>{
      await page.evaluate(source=>editor.setValue(source),code);
      await page.locator('#visualize').click();
    };
    const accept=async page=>{
      await page.locator('.function-assist-accept').click();
      await settle(page);
    };
    for(const [device,width] of [['PC',1280],['tablet',800],['phone',390]]){
      await check('browser',device+' product RUN, TRACE, STEP, history and rerun',async()=>{
        const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',hasTouch:device!=='PC'});
        const page=await ctx.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        try{
          await page.goto(url);
          await start(page,p100);
          await page.locator('.function-assist-confirm').waitFor();
          await accept(page);
          assert.equal(await page.locator('.result-value').textContent(),resultText);
          assert.match(await page.locator('.result-variables').textContent(),/gokei = 30/);
          const panels=await page.evaluate(()=>['.code-panel','.flow-panel'].map(selector=>{
            const box=document.querySelector(selector).getBoundingClientRect();
            return {left:box.left,top:box.top};
          }));
          if(device==='PC') assert(panels[0].left<panels[1].left);
          else assert(panels[0].top<panels[1].top);
          const operation=await page.evaluate(()=>functionAssistAttempt.operationToken);
          const nav=()=>page.locator('.trace-quick-nav').first().evaluate(node=>[...node.children].map(child=>child.textContent));
          assert.deepEqual((await nav()).map(label=>label.startsWith('STEP')?'STEP':label),['RESULT','TRACE TABLE','STEP']);
          await page.locator('.result-flow-button').click();
          await page.locator('.trace-notebook').waitFor();
          const cards=page.locator('.trace-root-list > .trace-disclosure-wrap');
          const buttons=cards.locator(':scope > .trace-disclosure');
          const expanded=()=>buttons.evaluateAll(items=>items.map(item=>item.getAttribute('aria-expanded')));
          assert.deepEqual(await expanded(),['false','false']);
          assert.equal(await page.locator('.trace-root-list .trace-grid').count(),0);
          const summaries=await buttons.allTextContents();
          const dimensions=()=>page.evaluate(()=>({trace:Math.round(document.querySelector('.trace-notebook').getBoundingClientRect().height),
            code:Math.round(document.querySelector('.code-panel').getBoundingClientRect().height),
            scroll:document.documentElement.scrollWidth,viewport:innerWidth}));
          const collapsed=await dimensions();
          for(const [index,label] of summaries.entries()){
            assert(label.includes('LOOP 0'+(index+1)));
            assert(label.includes('total('+(index+1)+', 10)・'+(index+1)+'回目'));
            assert(label.includes('5回反復'));
            assert(label.includes('戻り値 '+expected[index][2]));
            const control=await buttons.nth(index).getAttribute('aria-controls');
            assert.equal(await page.locator('#'+control).isHidden(),true);
            await buttons.nth(index).click();
          }
          assert.deepEqual(await expanded(),['true','true']);
          const opened=await dimensions();
          assert(opened.trace>collapsed.trace);
          assert(collapsed.scroll<=collapsed.viewport);
          if(device==='PC') assert(opened.code>collapsed.code);
          const observed=await cards.locator('.trace-visit').evaluateAll(sections=>sections.map(section=>({
            caption:section.querySelector('header').textContent,
            rows:[...section.querySelectorAll('tbody tr')].map(row=>[row.cells[0].textContent,row.cells[1].textContent,row.dataset.result,row.cells[3].querySelector('.trace-value').textContent]),
            footer:section.querySelector('footer').textContent
          })));
          assert.equal(observed.length,2);
          for(const [index,visit] of observed.entries()){
            const [counters,sums,returned]=expected[index];
            assert(visit.caption.includes('total('+(index+1)+', 10)'));
            assert.deepEqual(visit.rows,counters.map((value,n)=>[String(value),value+' <= 10',n===5?'no':'yes',String(sums[n])]));
            assert(visit.footer.includes('戻り値 '+returned));
          }
          await page.locator('.trace-root-list .trace-decision button').first().click();
          assert.equal(await page.locator('.function-assist-step').getAttribute('data-event'),'loop-condition');
          await page.locator('#step-next').click();
          assert.match(await page.locator('.function-assist-step').textContent(),/0 \+ 1 = 1/);
          assert.match(await page.locator('[data-variable-key="total#1:wa"]').textContent(),/0 → 1/);
          await page.locator('#step-prev').click();
          assert.equal(await page.locator('.function-assist-step').getAttribute('data-event'),'loop-condition');
          assert.equal(await page.locator('[data-variable-key="total#1:wa"] .scalar-variable-value').textContent(),'0');
          const restoreStep=await page.evaluate(()=>currentSteps.find(s=>s.functionEvent==='return-assign').step);
          const secondEnter=await page.evaluate(()=>currentSteps.find(s=>s.functionEvent==='loop-enter'&&s.callId===2).step);
          const setStep=step=>page.locator('#step-slider').evaluate((node,value)=>{
            node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));
          },String(step));
          await setStep(restoreStep);
          assert.equal(await page.locator('[data-scope-id="total#1"]').count(),0);
          assert.equal(await page.locator('[data-variable-key="main:gokei"] .scalar-variable-value').textContent(),'25');
          await setStep(secondEnter);
          assert.equal(await page.locator('[data-scope-id="total#1"]').count(),0);
          assert.equal(await page.locator('[data-variable-key="total#2:wa"] .scalar-variable-value').textContent(),'0');
          assert.match(await page.locator('[data-variable-key="total#2:sta"]').textContent(),/仮引数/);
          assert.match(await page.locator('[data-variable-key="total#2:cnt"]').textContent(),/制御変数/);
          assert.equal(await page.evaluate(()=>functionAssistAttempt.operationToken),operation);
          await page.locator('[data-trace-destination="trace"]').click();
          assert.deepEqual(await expanded(),['true','true']);
          await buttons.first().click();
          assert.deepEqual(await expanded(),['false','true']);
          await page.locator('.trace-quick-nav').getByRole('button',{name:'RESULT'}).click();
          await page.locator('[data-trace-destination="trace"]').click();
          assert.deepEqual(await expanded(),['false','true']);
          await page.locator('#history-open').click();
          await page.locator('.history-item-select').first().click();
          await page.locator('.history-restore').click();
          assert.equal(await page.locator('.trace-notebook,.function-assist-confirm').count(),0);
          await start(page,p100); await accept(page);
          assert.equal(await page.locator('.result-value').textContent(),resultText);
          assert.deepEqual(errors,[]);
          await page.locator('[data-trace-destination="trace"]').click();
          assert.deepEqual(await expanded(),['false','false']);
          return {width,tables:observed,summaries,collapsed,opened};
        }finally{await ctx.close();}
      });
    }
    await check('browser','One visit, zero iterations, and four independent visits',async()=>{
      const ctx=await browser.newContext({reducedMotion:'reduce'});
      const page=await ctx.newPage();
      const summaries=page.locator('.trace-root-list > .trace-disclosure-wrap > .trace-disclosure');
      try{
        await page.goto(url);
        await start(page,plateau.replace('demo(600)','demo(0)')); await accept(page);
        await page.locator('[data-trace-destination="trace"]').click();
        assert.equal(await summaries.count(),1);
        assert.match(await summaries.first().textContent(),/0回反復.*戻り値 0/);
        await summaries.first().click();
        assert.equal(await page.locator('.trace-grid tbody tr[data-result="no"]').count(),1);
        const calls=plateau.replace('result=demo(600);','result=demo(1); result=demo(2); result=demo(3); result=demo(4);');
        await start(page,calls); await accept(page);
        await page.locator('[data-trace-destination="trace"]').click();
        await page.getByRole('button',{name:'次のループを表示'}).click();
        assert.equal(await summaries.count(),4);
        assert.match(await summaries.nth(3).textContent(),/demo\(4\)・4回目.*4回反復.*戻り値 6/);
        await summaries.nth(3).click();
        await page.locator('.trace-quick-nav').getByRole('button',{name:'RESULT'}).click();
        await page.locator('[data-trace-destination="trace"]').click();
        assert.equal(await summaries.count(),4);
        assert.equal(await summaries.nth(3).getAttribute('aria-expanded'),'true');
        assert.equal(await summaries.first().getAttribute('aria-expanded'),'false');
      }finally{await ctx.close();}
    });
    await check('browser','Staged input and TRACE navigation preserve the confirmed session',async()=>{
      const ctx=await browser.newContext({reducedMotion:'reduce'});
      const page=await ctx.newPage();
      try{
        await page.goto(url);
        const code=plateau.replace('int result; result=demo(600);','int result,n; scanf("%d",&n); result=demo(n);');
        await start(page,code); await accept(page);
        await page.locator('.function-input-waiting').waitFor();
        await page.locator('#scanfInput').fill('3');
        await page.locator('#input-submit').click();
        await settle(page);
        assert.equal(await page.locator('.result-value').textContent(),'3');
        await page.locator('[data-trace-destination="trace"]').click();
        await page.locator('.trace-notebook').waitFor();
        assert.equal(await page.evaluate(()=>functionAssistAttempt.status),'RESULT_REUSABLE');
        await page.locator('#scanfInput').fill('4');
        await page.locator('#input-submit').click();
        await settle(page);
        assert.equal(await page.locator('.result-value').textContent(),'6');
        assert.equal(await page.evaluate(()=>LiteTraceProjection.getCurrentTrace().identity.revision),2);
      }finally{await ctx.close();}
    });
    await check('browser','P101 and TRACE stop/cut notices',async()=>{
      const ctx=await browser.newContext({reducedMotion:'reduce'});
      const page=await ctx.newPage();
      try{
        await page.goto(url);
        await start(page,p101); await accept(page);
        assert.equal(await page.locator('.result-value').textContent(),'面積=25.000000\n');
        assert.equal(await page.locator('[data-trace-destination="trace"]').count(),0);
        for(const code of [plateau,arithmeticFailure,uninitializedFailure]){
          await start(page,code); await accept(page);
          await page.locator('.failure-state details summary').click();
          const table=page.locator('.failure-state .trace-notebook');
          await table.waitFor();
          assert.equal(await table.locator('.trace-decision button').count(),0);
          assert(!await table.getByText(/戻り値/).count());
          const summary=table.locator('.trace-disclosure');
          assert.equal(await summary.getAttribute('aria-expanded'),'false');
          assert.match(await summary.textContent(),code===plateau?/500回反復/:code===arithmeticFailure?/2回反復/:/1回反復/);
          await summary.click();
          assert.match(await table.locator('.trace-exit').textContent(),/停止/);
        }
        await page.evaluate(()=>configureFunctionTraceForTest({limits:{events:10}}));
        await start(page,p100); await accept(page);
        await page.locator('[data-trace-destination="trace"]').click();
        assert.match(await page.locator('.trace-cut').textContent(),/打切り/);
        const summary=page.locator('.trace-disclosure');
        assert.equal(await summary.getAttribute('aria-expanded'),'false');
        assert.match(await summary.textContent(),/記録内 \d+回反復/);
        assert(!await summary.getByText(/戻り値/).count());
        await summary.click();
        assert.match(await page.locator('.trace-exit').textContent(),/未収録/);
      }finally{await ctx.close();}
    });
  }finally{await browser.close();}
}
(async()=>{
  await nodeChecks();
  let browserState='not-requested';
  if(url){
    try{await browserChecks();browserState='completed';}
    catch(error){browserState='unavailable';rows.push({group:'browser',name:'browser launch',pass:false,error:error.stack});}
  }
  const result={total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,browserState,rows};
  if(out)fs.writeFileSync(path.join(out,'function-loop2.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({total:result.total,passed:result.passed,failed:result.failed,browserState,failures:rows.filter(r=>!r.pass)}));
  if(result.failed)process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
