'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.TRACE_PLAYWRIGHT || 'playwright');
const programs = require('./fixtures/programs.cjs');
const whilePrograms = require('./fixtures/while-programs.cjs');

const [url, out] = process.argv.slice(2);
const main = body => '#include <stdio.h>\nint main(void){\n'+body+'\nreturn 0;\n}\n';
const noFor = main('printf("for(i)");');
const zero = main('int i,n=40;\nfor(i=3;i<2;i++){\nn=100;\n}\nprintf("%d",n);');
const input = main('int a,b,i,s=0;\nscanf("%d",&a);\nscanf("%d",&b);\nfor(i=0;i<a;i++){\ns+=b;\n}\nprintf("%d",s);');
const fn = body => 'int twice(int n);\n'+main(body)+'int twice(int n){return n*2;}\n';
const fnInput = fn('int a,b,c;\nscanf("%d",&a);\nscanf("%d",&b);\nc=a+b;\nc=twice(c);\nprintf("%d",c);');
const fnDone = fn('int n;\nn=twice(4);\nprintf("%d",n);');
const output = page => page.locator('.result-value').textContent();
const count = (page, sel) => page.locator(sel).count();
const click = (page, sel) => page.locator(sel).click();
const quick = (page, name) => page.locator('.trace-quick-nav').getByRole('button',{name,exact:name instanceof RegExp ? undefined : true});
const settle = page => page.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
const capture = page => page.evaluate(()=>{const c=LiteTraceProjection.getCurrentTrace();return c?.identity||null;});
const nav = page => page.locator('.trace-quick-nav').evaluate(node=>[...node.children].map(item=>[item.textContent,item.getAttribute('aria-current')]));
const hasTrace = page => count(page,'.trace-quick-nav [data-trace-destination="trace"]');
async function edit(page, code){
  await page.evaluate(source=>editor.setValue(source),code);
}
async function run(page, code){
  if(code!==undefined) await edit(page,code);
  await click(page,'#visualize');
  await settle(page);
}
async function enter(page){
  await click(page,'.result-flow-button');
  await page.locator('.trace-notebook').waitFor();
}
async function valueInput(page, text){
  const field=page.locator('#scanfInput');
  if(!await field.isVisible()) await page.locator('#scanf-accordion-toggle').click();
  await field.fill(text);
}
async function feed(page, text){
  await valueInput(page,text);
  await click(page,'#input-submit');
  await settle(page);
}
const grid = (page, visit=0) => page.locator('.trace-root-list > .trace-visit').nth(visit).locator(':scope > .trace-page > .trace-table-scroll tbody tr');
const gridFacts = (page,visit) => grid(page,visit).evaluateAll(rows=>rows.map(row=>[row.cells[0].textContent,row.cells[1].textContent,row.dataset.result,row.cells[row.cells.length-1].textContent]));
const step = page => page.evaluate(()=>({index:activeStep,total:currentSteps.length,output:currentSteps[activeStep]?.outputAtStep,source:currentSteps[activeStep]?.lineNo}));
async function setStep(page, position){
  await page.locator('#step-slider').evaluate((node,value)=>{
    node.value=String(value);
    node.dispatchEvent(new Event('input',{bubbles:true}));
  },position);
}
const profiles = [
  {width:320,dpr:3,mobile:true},{width:375,dpr:2,mobile:true},{width:390,dpr:3,mobile:true},
  {width:430,dpr:2,mobile:true},{width:600,dpr:2,touch:true},{width:900},
  {width:901},{width:980,dpr:3,touch:true},{width:1024},{width:1280},{width:1440}
];
const measurements = [];
const cases = [];
const check = (name, exercise, profile={width:1280}, options={}) => cases.push({name,exercise,profile,options});
const near = (actual, expected, tolerance=1) => assert(Math.abs(actual-expected)<=tolerance, `${actual} vs ${expected} (±${tolerance})`);
const noTable = async page => assert(!await hasTrace(page));
function measure(page){
  return page.evaluate(()=>{
    const first=selector=>document.querySelector(selector);
    const box=node=>{
      if(!node?.getClientRects().length) return null;
      return Object.fromEntries(['left','right','top','bottom','width','height'].map(k=>[k,node.getBoundingClientRect()[k]]));
    };
    const glyph=node=>{
      const range=document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().top;
    };
    const bounds=Object.fromEntries(Object.entries({
      source:'.editor-frame', panel:'.flow-panel', codePanel:'.code-panel', waiting:'.idle-state',
      loop:'.trace-root-list > .trace-visit', progress:'.step-track', code:'.step-code',
      controls:'.step-controls:not([hidden])', output:'.output-card:not([hidden])',
      line:'.step-top > span:last-child', result:'.result-value', variables:'.result-variables'
    }).map(([k,s])=>[k,box(first(s))]));
    return {bounds, heading:glyph(first('.code-panel .section-index')),
      nav:[...first('.trace-quick-nav')?.children||[]].map(item=>{
        const rect=box(item);
        return {label:item.textContent,role:item.tagName,current:item.getAttribute('aria-current'),glyph:glyph(item),rect,
          color:getComputedStyle(item).color,hit:item.tagName==='BUTTON'?
            [rect.top+1,(rect.top+rect.bottom)/2,rect.bottom-1].map(y=>item.contains(document.elementFromPoint((rect.left+rect.right)/2,y))):null};
      }),
      screen:{width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,dpr:devicePixelRatio,stacked:matchMedia('(width <= 900px)').matches}};
  });
}
function order(measured, current){
  assert.deepEqual(measured.nav.map(item=>item.label.replace(/^STEP .*/, 'STEP')),['RESULT','TRACE TABLE','STEP']);
  assert.equal(measured.nav.filter(item=>item.current).length,1);
  const active=measured.nav.find(item=>item.current);
  assert(active.label.startsWith(current));
  assert.equal(active.role,'SPAN');
  for(const item of measured.nav){
    assert(item.rect.height>=44);
    if(item!==active) assert.notEqual(active.color,item.color);
  }
}
function fit(view){
  assert.equal(view.screen.width,view.screen.scroll);
}
async function shot(page,name){
  await page.screenshot({path:path.join(out,'screenshots',name+'.png'),animations:'disabled',scale:'css'});
}
const widthsForScreenshot = [390,980,1280];
for(const profile of profiles){
  for(const name of (profile.width>900?['sum','nested','maximum']:['sum','nested'])){
    check(`layout/${profile.width}/${name}`,async page=>{
      const ready=await measure(page);
      await run(page,programs[name].code);
      await page.locator('.trace-quick-nav').waitFor();
      const result=await measure(page);
      order(result,'RESULT');
      assert.equal(await page.locator('.result-label').isVisible(),false);
      if(profile.touch||profile.mobile) await quick(page,'TRACE TABLE').tap();
      else await quick(page,'TRACE TABLE').click();
      await page.evaluate(()=>scrollTo(0,0));
      const trace=await measure(page);
      order(trace,'TRACE TABLE');
      assert.equal(await count(page,'.trace-notebook > h2'),0);
      assert.equal(await count(page,'.trace-execution'),0);
      assert.equal(await count(page,'.trace-cut'),0);
      if(name==='nested'&&widthsForScreenshot.includes(profile.width)) await shot(page,'trace-'+profile.width);
      const steps={};
      await quick(page,/^STEP/).click();
      const max=(await step(page)).total;
      for(const [key,index] of [['first',1],['middle',Math.floor(max/2)+1],['last',max]]){
        await setStep(page,index);
        await page.evaluate(()=>scrollTo(0,0));
        const observed=await measure(page);
        order(observed,'STEP');
        assert.equal((await step(page)).index,index-1);
        assert.equal(await page.locator('#step-slider').inputValue(),String(index));
        steps[key]=observed;
      }
      if(name==='nested'&&widthsForScreenshot.includes(profile.width)) await shot(page,'step-'+profile.width);
      await quick(page,'RESULT').click();
      await quick(page,'TRACE TABLE').click();
      await quick(page,/^STEP/).click();
      assert.equal((await step(page)).index,max-1);
      await edit(page,programs[name].code+'\n');
      await page.getByRole('heading',{name:'更新を待っています'}).waitFor();
      const waiting=await measure(page);
      assert.equal(waiting.nav.length,0);
      for(const view of [ready,result,trace,waiting,...Object.values(steps)]) fit(view);
      if(profile.width>900){
        for(const view of [ready,waiting]){
          const {waiting:inner,panel}=view.bounds;
          assert.deepEqual([inner.top-panel.top,inner.left-panel.left,panel.right-inner.right],[21,21,21]);
        }
        assert.equal(trace.bounds.loop.top,trace.bounds.source.top);
        for(const view of [trace,result,...Object.values(steps)]){
          for(const item of view.nav) near(item.glyph,view.heading);
        }
        for(const view of Object.values(steps)){
          const {code,progress,source}=view.bounds;
          near(progress.height,2,.05);
          near(code.top-progress.bottom,12);
          near(code.top-source.top,10);
          assert(view.nav.every(item=>item.rect.bottom<=progress.top && (!item.hit || item.hit.every(Boolean))));
        }
      }else{
        assert(trace.screen.stacked);
        assert(trace.bounds.panel.top>=trace.bounds.codePanel.bottom);
      }
      measurements.push({profile,name,ready,result,trace,steps,waiting});
    },profile);
  }
}

const samples=[
  ['sum',programs.sum.code,6,'6','6 <= 5','no','15'],
  ['maximum',programs.maximum.code,5,'5','5 < 5','no','91'],
  ['descending-stride',programs.multiple.code,5,'0','0 > 0','no','20'],
  ['first-false',zero,1,'3','3 < 2','no',''],
  ['nested',programs.nested.code,4,'3','3 < 3','no','9'],
  ['triple',programs.triple.code,3,'2','2 < 2','no','12'],
  ['break',programs.breaks.code,4,'3','3 < 3','no','3']
];
for(const [name,code,length,control,expression,answer,ending] of samples){
  check('data/'+name,async page=>{
    await run(page,code);
    await enter(page);
    const facts=await gridFacts(page);
    assert.equal(facts.length,length);
    assert.deepEqual(facts.at(-1).slice(0,3),[control,expression,answer]);
    if(ending) assert(facts.at(-1)[3].startsWith(ending));
    if(name==='sum'){
      assert.deepEqual(facts.map(row=>row[0]),['1','2','3','4','5','6']);
      assert.deepEqual(facts.map(row=>row[3].match(/^\d+/)?.[0]),['1','3','6','10','15','15']);
    }
    if(name==='maximum') assert.match(await grid(page).last().textContent(),/未参照/);
    if(name==='descending-stride'){
      assert.deepEqual(facts.map(row=>row[0]),['8','6','4','2','0']);
      assert.deepEqual((await gridFacts(page,1)).map(row=>row[0]),['0','1','2','3']);
    }
  });
}

check('data/pages-and-focus',async page=>{
  await run(page,programs.long.code); await enter(page);
  assert.equal(await grid(page).count(),18);
  await page.getByRole('button',{name:'次の行 →'}).click();
  assert.match(await grid(page).first().textContent(),/^19/);
  assert(await page.locator('.trace-table-scroll').evaluate(node=>document.activeElement===node));
  await page.getByRole('button',{name:'最後へ'}).click();
  assert.equal(await grid(page).count(),5);
  assert.deepEqual((await gridFacts(page)).at(-1).slice(0,3),['41','41 <= 40','no']);
  assert(await page.getByRole('button',{name:'次の行 →'}).isDisabled());
});
check('data/independent-visit-paging',async page=>{
  const body=['int i;',...Array.from({length:5},()=> 'for(i=0;i<1;i++){\nprintf("%d",i);\n}')].join('\n');
  await run(page,main(body)); await enter(page);
  assert.equal(await count(page,'.trace-root-list > .trace-visit'),3);
  await page.getByRole('button',{name:'次のループを表示'}).click();
  assert.equal(await count(page,'.trace-root-list > .trace-visit'),5);
  assert.equal(await page.getByRole('button',{name:'次のループを表示'}).isVisible(),false);
});
check('data/cut-without-synthetic-no',async page=>{
  await page.evaluate(()=>configureNormalTraceForTest({limits:{...LiteTraceCore.LIMITS,events:14}}));
  await run(page,programs.long.code);
  assert.equal(await output(page),'820\n');
  const cut = await page.evaluate(()=>LiteTraceProjection.describeTrace(LiteTraceProjection.getCurrentTrace().record).coverage);
  assert.equal(cut.complete,false);
  await enter(page);
  assert.equal(await count(page,'.trace-cut'),1);
  assert(!(await gridFacts(page)).some(row=>row[2]==='no'));
});
check('data/long-after-nested-conditions',async page=>{
  await run(page,main('int i,j,s=0;\nfor(i=0;i<19;i++){\nfor(j=0;j<9;j++){\ns++;\n}\n}\nprintf("%d",s);'));
  assert.equal(await output(page),'171'); await enter(page);
  assert.equal(await count(page,'.trace-disclosure'),18);
  await page.getByRole('button',{name:'次の行 →'}).click();
  assert.equal(await count(page,'.trace-disclosure'),1);
  await page.locator('.trace-disclosure').click();
  assert.equal(await count(page,'section.trace-visit section.trace-visit tbody tr'),10);
});
check('data/disclosure-and-reuse',async page=>{
  await run(page,programs.triple.code); await enter(page);
  const triggers=page.locator('.trace-disclosure');
  const outer=triggers.first();
  const next=triggers.nth(1);
  const target=await outer.getAttribute('aria-controls');
  const region=page.locator('#'+target);
  const arrow=outer.locator('.trace-chevron');
  const before=await arrow.evaluate(n=>({color:getComputedStyle(n).borderColor,transform:getComputedStyle(n).transform,width:n.offsetWidth,height:n.offsetHeight}));
  assert.equal(await outer.getAttribute('aria-expanded'),'false');
  assert.equal(await region.isVisible(),false);
  await outer.click();
  const after=await arrow.evaluate(n=>({color:getComputedStyle(n).borderColor,transform:getComputedStyle(n).transform,width:n.offsetWidth,height:n.offsetHeight}));
  assert.equal(after.color,before.color);
  assert.notEqual(after.transform,before.transform);
  assert.deepEqual([after.width,after.height],[9,9]);
  assert.equal(await outer.getAttribute('aria-expanded'),'true');
  await region.locator('.trace-disclosure').first().click();
  assert.equal(await region.locator('table').count(),2);
  await region.evaluate(e=>{ e.firstChild.dataset.reused='yes'; });
  await outer.click();
  assert.equal(await region.isVisible(),false);
  await outer.click();
  assert.equal(await region.locator(':scope > section').getAttribute('data-reused'),'yes');
  const siblings=page.locator('.trace-root-list > section > .trace-page > .trace-inner-list > .trace-disclosure-wrap > button');
  await siblings.nth(1).click();
  assert.equal(await siblings.nth(1).getAttribute('aria-expanded'),'true');
  assert.equal(await outer.getAttribute('aria-expanded'),'true');
  assert(await outer.boundingBox().then(b=>b.height>=44));
  assert(await next.count());
  await quick(page,'RESULT').click(); await quick(page,'TRACE TABLE').click();
  assert.equal(await page.locator('.trace-disclosure[aria-expanded=true]').count(),0);
});
for(const [name,code] of [['no-for-string',noFor],['ordinary-output',main('printf("%d",3);')]]){
  check('fallback/'+name,async page=>{
    await run(page,code); assert(await capture(page)); await noTable(page);
    assert.deepEqual((await nav(page)).map(e=>e[0].split(' ')[0]),['RESULT','STEP']);
    await click(page,'.result-flow-button');
    assert.equal((await step(page)).index,0);
    assert.equal(await count(page,'.trace-notebook'),0);
  });
}
check('while/sum-phase-navigation',async page=>{
  await run(page,whilePrograms.sum);
  const identity=await capture(page);
  assert(identity);
  assert.equal(await output(page),'15\n');
  assert.equal(await hasTrace(page),1);
  await enter(page);
  order(await measure(page),'TRACE TABLE');
  assert.equal(await page.locator('.trace-visit-caption h3').textContent(),'WHILE 01');
  assert.deepEqual(await page.locator('.trace-grid thead th').allTextContents(),
    ['判定順','条件式','判定','i判定時 → 本体後','sum本体後']);
  const rows=grid(page);
  assert.deepEqual((await gridFacts(page)).map(r=>r.slice(0,3)),[
    ['1','1 <= 5','yes'],['2','2 <= 5','yes'],['3','3 <= 5','yes'],
    ['4','4 <= 5','yes'],['5','5 <= 5','yes'],['6','6 <= 5','no']
  ]);
  assert.equal(await rows.first().locator('td').nth(2).locator('.trace-value').textContent(),'1 → 2');
  assert.equal(await rows.first().locator('td').nth(2).locator('.trace-sr-only').textContent(),'判定時 1、本体後 2');
  assert.equal(await rows.last().locator('td').nth(2).locator('.trace-value').textContent(),'6');
  assert.equal(await rows.last().locator('td').nth(3).locator('.trace-missing').textContent(),'未実行');
  assert.match(await rows.last().textContent(),/本体未実行/);
  assert.equal(await page.locator('.trace-exit strong').textContent(),'終了判定時');
  assert.deepEqual(await page.locator('.trace-exit dd').allTextContents(),['6','15']);
  fit(await measure(page));
  await shot(page,'while-sum-'+(await page.viewportSize()).width);
  await quick(page,'RESULT').click();
  assert.equal(await output(page),'15\n');
  await quick(page,/^STEP 01/).click();
  await setStep(page,4);
  const viewed=await step(page);
  assert.equal(viewed.index,3);
  await quick(page,'TRACE TABLE').click();
  await quick(page,/^STEP /).click();
  assert.deepEqual(await step(page),viewed);
  assert.deepEqual(await capture(page),identity);
},profiles.find(profile=>profile.width===390));
check('while/narrow-viewport-scroll-contains-values',async page=>{
  await run(page,whilePrograms.sum);
  await enter(page);
  fit(await measure(page));
  const scroll=page.locator('.trace-table-scroll');
  const overflow=await scroll.evaluate(node=>node.scrollWidth>node.clientWidth);
  assert(overflow);
  await scroll.evaluate(node=>{node.scrollLeft=node.scrollWidth;});
  assert(await scroll.evaluate(node=>node.scrollLeft>0));
},{width:288,mobile:true,touch:true,dpr:2});
check('while/mixed-roots-preserve-for',async page=>{
  await run(page,whilePrograms.mixed);
  assert.equal(await output(page),'12');
  await enter(page);
  assert.deepEqual(await page.locator('.trace-visit-caption h3').allTextContents(),['WHILE 01','LOOP 01','WHILE 02']);
  assert.deepEqual((await gridFacts(page,1)).map(row=>row.slice(0,3)),[
    ['0','0 < 2','yes'],['1','1 < 2','yes'],['2','2 < 2','no']
  ]);
  assert.equal(await count(page,'.trace-disclosure'),0);
  await shot(page,'while-mixed-1280');
});
check('while/array-access-phase',async page=>{
  await run(page,whilePrograms.withArrays);
  assert.equal(await output(page),'4 8 13');
  await enter(page);
  const detail=grid(page).first().locator('.trace-access-detail');
  assert.equal(await detail.locator('li').count(),0);
  await detail.locator('summary').click();
  await detail.locator('li').first().waitFor();
  assert.deepEqual(await detail.locator('li').allTextContents(),[
    '本体内の条件 読取 a[0] = 3（評価順、記録 7）',
    '本体 読取 a[0] = 3（評価順、記録 8）',
    '本体 書込 a[0] = 4（評価順、記録 8）'
  ]);
});
check('while/break-then-return',async page=>{
  await run(page,whilePrograms.withBreak);
  await enter(page);
  assert.equal(await grid(page).count(),1);
  assert.equal(await grid(page).first().getAttribute('data-result'),'yes');
  assert.equal(await page.locator('.trace-exit strong').textContent(),'break時');
  assert.deepEqual(await page.locator('.trace-exit dd').allTextContents(),['1']);
  await run(page,whilePrograms.withReturn);
  assert.equal(await output(page),'ret');
  await enter(page);
  assert(!(await grid(page).last().textContent()).includes('return'));
  await page.getByRole('button',{name:'最後へ'}).click();
  assert.match(await grid(page).last().textContent(),/return で終了/);
  assert.match(await grid(page).last().textContent(),/本体後の値なし/);
  assert.equal(await page.locator('.trace-exit strong').textContent(),'return時');
  assert.deepEqual(await page.locator('.trace-exit dd').allTextContents(),['20']);
});
check('while/partial-and-absence',async page=>{
  const cap=events=>page.evaluate(events=>configureNormalTraceForTest({limits:{...LiteTraceCore.LIMITS,events}}),events);
  await cap(3);
  await run(page,whilePrograms.sum);
  assert(await capture(page));
  await noTable(page);
  await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
  await cap(6);
  await run(page,whilePrograms.sum);
  await enter(page);
  assert.equal(await grid(page).count(),1);
  assert.equal(await grid(page).first().getAttribute('data-result'),'yes');
  assert.match(await grid(page).first().textContent(),/未収録/);
  assert.match(await page.locator('.trace-exit').textContent(),/終了境界は未収録/);
});
check('while/staged-input-and-invalidate',async page=>{
  await run(page,whilePrograms.withInput);
  await noTable(page);
  const initial=await capture(page);
  await feed(page,'2');
  const pending=await capture(page);
  assert.equal(pending.runId,initial.runId);
  assert.equal(pending.revision,initial.revision+1);
  await noTable(page);
  await feed(page,'2\n7');
  const revision=await capture(page);
  assert.equal(revision.revision,pending.revision+1);
  assert.equal(revision.runId,initial.runId);
  await enter(page);
  assert.equal(await grid(page).count(),3);
  const detached=await page.locator('.trace-next').elementHandle();
  await valueInput(page,'1\n8');
  assert.equal(await capture(page),null);
  await noTable(page);
  await detached.evaluate(node=>node.click());
  assert.equal(await count(page,'.trace-notebook'),0);
  await click(page,'#input-submit');
  await settle(page);
  await enter(page);
  assert.equal(await grid(page).count(),2);
  await edit(page,whilePrograms.withInput+'\n');
  assert.equal(await capture(page),null);
  await noTable(page);
});
check('while/no-entry-on-error-or-safety-stop',async page=>{
  for(const code of [main('int i;\nwhile(i){\nbreak;\n}'),whilePrograms.countTo(501)]){
    await run(page,code);
    await page.locator('.failure-state').waitFor();
    assert.equal(await count(page,'.result-flow-button'),0);
    await noTable(page);
  }
});
check('while/500-lazy-pagination',async page=>{
  await run(page,whilePrograms.countTo(500));
  assert.equal(await output(page),'500');
  await enter(page);
  assert.equal(await grid(page).count(),18);
  await page.getByRole('button',{name:'最後へ'}).click();
  assert.equal(await grid(page).count(),15);
  assert.deepEqual((await gridFacts(page)).at(-1).slice(0,3),['501','500 < 500','no']);
  assert.equal(await page.getByRole('button',{name:'次の行 →'}).isDisabled(),true);
  await page.getByRole('button',{name:'← 前の行'}).click();
  assert.deepEqual((await gridFacts(page))[0].slice(0,3),['469','468 < 500','yes']);
});
check('flow/forward-and-back',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await click(page,'.trace-back');
  assert(await page.locator('.result-flow-button').evaluate(e=>e===document.activeElement));
  await enter(page); await click(page,'.trace-next');
  assert.equal((await step(page)).index,0);
  await click(page,'#step-next'); assert.equal((await step(page)).index,1);
  await click(page,'#step-prev'); await click(page,'#step-prev');
  assert.equal(await count(page,'.trace-notebook'),1);
});
check('flow/step-restore-without-side-effects',async page=>{
  await page.evaluate(()=>{
    window.calls=0;
    const original=visualizeCode;
    visualizeCode=(...args)=>{ window.calls++;return original(...args); };
  });
  await run(page,programs.sum.code); await enter(page); await click(page,'.trace-next');
  await setStep(page,5);
  const state=await step(page);
  const snapshot=()=>page.evaluate(()=>({calls,history:JSON.stringify(historyEntries),record:LiteTraceProjection.getCurrentTrace().identity,active:!!resultReveal,output:finalState.output}));
  const before=await snapshot();
  await quick(page,'RESULT').click();
  await quick(page,'TRACE TABLE').click();
  await quick(page,/^STEP/).click();
  assert.deepEqual(await step(page),state);
  assert.deepEqual(await snapshot(),before);
  assert.equal(before.calls,1);
});
check('flow/gutter-direct-navigation',async page=>{
  await run(page,programs.sum.code);
  const number=await page.evaluate(()=>currentSteps[0].lineNo);
  const line=page.locator('.CodeMirror-linenumber').filter({hasText:new RegExp('^'+number+'$')});
  const row=await line.boundingBox();
  const gutter=await page.locator('.CodeMirror-gutters').boundingBox();
  await page.mouse.click(gutter.x+gutter.width/2,row.y+row.height/2);
  await page.locator('.step-code').waitFor();
  assert.equal((await step(page)).index,0);
  assert(await hasTrace(page));
  await click(page,'#step-prev');
  assert.equal(await count(page,'.trace-notebook'),0);
  assert.equal(await output(page),'15\n');
});
check('flow/keyboard-order',async page=>{
  await run(page,programs.nested.code); await enter(page);
  const current=page.locator('.trace-quick-current');
  assert.equal(await current.textContent(),'TRACE TABLE');
  assert(await current.evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert(await quick(page,'RESULT').evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Tab');
  assert(await quick(page,/^STEP/).evaluate(node=>node===document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal((await step(page)).index,0);
  assert(await page.locator('.trace-quick-current').evaluate(node=>node===document.activeElement));
});
check('lifecycle/edited-and-restored-code-needs-run',async page=>{
  await run(page,programs.nested.code); const previous=await capture(page); await enter(page);
  await edit(page,programs.nested.code+'\n');
  assert.equal(await capture(page),null);
  assert.equal(await count(page,'.trace-notebook'),0);
  await edit(page,programs.nested.code);
  assert.equal(await capture(page),null);
  await run(page); assert.notDeepEqual(await capture(page),previous);
});
check('lifecycle/identical-rerun-new-record',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await page.evaluate(()=>{window.previous=LiteTraceProjection.getCurrentTrace().record;});
  const former=await capture(page);
  await run(page);
  const current=await capture(page);
  assert.notEqual(current.runId,former.runId);
  assert(await page.evaluate(()=>LiteTraceProjection.getCurrentTrace().record!==window.previous));
  assert.equal(await count(page,'.trace-notebook'),0);
});
check('lifecycle/pagehide-clears-table-but-keeps-flow',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await page.evaluate(()=>dispatchEvent(new Event('pagehide')));
  assert.equal(await capture(page),null);
  assert.equal(await count(page,'.trace-notebook'),0);
  assert.equal(await output(page),'15\n');
  await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
});
check('lifecycle/pagehide-from-result',async page=>{
  await run(page,programs.sum.code);
  await page.evaluate(()=>dispatchEvent(new Event('pagehide')));
  assert.equal(await capture(page),null);
  await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
});
check('lifecycle/history-preserves-source-without-autorun',async page=>{
  await run(page,programs.sum.code);
  await run(page,noFor);
  await click(page,'#history-open');
  await page.locator('.history-item-select').first().click();
  await page.locator('.history-restore').click();
  assert.equal(await capture(page),null);
  assert.equal(await page.evaluate(()=>finalState),null);
  assert.equal(await count(page,'.trace-quick-nav'),0);
  assert.equal(await page.evaluate(()=>editor.getValue()),noFor);
});
check('lifecycle/code-undo-redo',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await page.evaluate(()=>{editor.replaceRange(' ',{line:1,ch:0});editor.undo();});
  assert.equal(await capture(page),null);
  assert.equal(await page.evaluate(()=>editor.getValue()),programs.sum.code);
  await page.evaluate(()=>editor.redo());
  assert.equal(await count(page,'.trace-notebook'),0);
  assert.equal(await capture(page),null);
});
check('lifecycle/sample-and-clear',async page=>{
  await run(page,programs.sum.code);
  await page.locator('#sample-select').evaluate(node=>{
    node.selectedIndex=1; node.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.equal(await capture(page),null);
  await run(page,programs.sum.code);
  await page.evaluate(()=>resetCode());
  assert.equal(await capture(page),null);
  assert.equal(await count(page,'.trace-quick-nav'),0);
});
check('lifecycle/rapid-run',async page=>{
  await edit(page,programs.sum.code);
  await page.locator('#visualize').evaluate(node=>{node.click();node.click();});
  await settle(page);
  assert.equal(await output(page),'15\n');
  const identity=await capture(page);
  assert(identity?.runId);
  await enter(page);
  assert.deepEqual(await capture(page),identity);
});
check('lifecycle/failure-after-trace',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await run(page,main('int x;\nx = ;'));
  assert.equal(await count(page,'.failure-state'),1);
  assert.equal(await count(page,'.result-flow-button'),0);
  assert.equal(await count(page,'.trace-notebook'),0);
});
check('lifecycle/staged-scanf-and-dirty',async page=>{
  await run(page,input); await noTable(page);
  await feed(page,'3'); await noTable(page);
  await feed(page,'3\n4'); assert.match(await output(page),/12/);
  const old=await capture(page); assert(old); await enter(page);
  assert.deepEqual((await gridFacts(page)).map(row=>row[0]),['0','1','2','3']);
  await valueInput(page,'3\n2');
  assert.equal(await capture(page),null);
  assert.equal(await count(page,'.trace-notebook'),0);
  await click(page,'#input-submit'); await settle(page);
  assert.match(await output(page),/6/);
  assert.notDeepEqual(await capture(page),old);
});
check('lifecycle/scanf-retry-with-invalid-token',async page=>{
  await run(page,input); await feed(page,'bad');
  await noTable(page);
  assert.equal(await count(page,'.trace-notebook'),0);
  await feed(page,'2\n3');
  assert.match(await output(page),/6/);
  assert(await hasTrace(page));
});
check('lifecycle/function-approve-cancel-and-route-switch',async page=>{
  await run(page,programs.sum.code); await enter(page);
  await run(page,fnDone);
  assert.equal(await capture(page),null);
  assert.equal(await count(page,'.trace-notebook'),0);
  await click(page,'.function-assist-cancel');
  assert.equal(await count(page,'.trace-quick-nav'),0);
  await run(page); await click(page,'.function-assist-accept'); await settle(page);
  assert.equal(await output(page),'8'); await noTable(page);
  await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
  assert(await count(page,'.function-assist-step'));
  await run(page,programs.sum.code); assert(await hasTrace(page));
});
check('lifecycle/function-staged-input',async page=>{
  await run(page,fnInput);
  await click(page,'.function-assist-accept'); await settle(page);
  await noTable(page); await feed(page,'4'); await noTable(page); await feed(page,'4\n5');
  assert.match(await output(page),/18/); await noTable(page);
});
check('fault/recorder-disabled-control',async page=>{
  await page.evaluate(()=>configureNormalTraceForTest(null));
  await run(page,programs.sum.code);
  assert.equal(await output(page),'15\n');
  assert.equal(await capture(page),null); await noTable(page);
  await click(page,'.result-flow-button'); assert.equal((await step(page)).index,0);
});
check('fault/recorder-begin',async page=>{
  await page.evaluate(()=>{normalTraceSession={clear(){},begin(){throw Error('isolated begin fault');},read(){return null;}};});
  await run(page,programs.sum.code);
  assert.equal(await output(page),'15\n');
  await noTable(page); await click(page,'.result-flow-button'); assert.equal((await step(page)).index,0);
});
check('fault/recorder-publish',async page=>{
  await page.evaluate(()=>{normalTraceSession={clear(){},begin(){return {publish(){throw Error('isolated publish fault');}};},read(){return null;}};});
  await run(page,programs.sum.code);
  assert.equal(await output(page),'15\n'); await noTable(page);
});
check('fault/projection-offline',async page=>{
  await run(page,programs.sum.code);
  assert.equal(await output(page),'15\n'); await noTable(page);
  await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
},{width:1280},{block:'trace-projection.js'});
check('fault/render-module-unavailable',async page=>{
  await run(page,programs.sum.code);
  assert.equal(await output(page),'15\n'); await noTable(page);
  await click(page,'.result-flow-button'); assert.equal((await step(page)).index,0);
},{width:1280},{block:'trace-ui-view.js'});
check('fault/project-throws-at-step',async page=>{
  await run(page,programs.sum.code);
  await quick(page,/^STEP/).click(); await setStep(page,4);
  const previous=await step(page);
  await quick(page,'TRACE TABLE').click();
  assert.deepEqual(await step(page),previous);
  await noTable(page);
  await quick(page,'RESULT').click(); await click(page,'.result-flow-button');
  assert.equal((await step(page)).index,0);
},{width:1280},{projectionError:true});
check('fault/paging-after-success',async page=>{
  await run(page,programs.long.code);
  await quick(page,/^STEP/).click();
  await setStep(page,5);
  await quick(page,'TRACE TABLE').click();
  await page.getByRole('button',{name:'次の行 →'}).click();
  assert.equal(await count(page,'.trace-notebook'),0);
  await noTable(page);
  await quick(page,/^STEP/).click();
  assert.equal((await step(page)).index,4);
},{width:1280},{pagingError:true});
check('fault/obsolete-detached-controls',async page=>{
  await run(page,programs.nested.code); await enter(page);
  await page.evaluate(()=>{window.obsolete=document.querySelector('.trace-disclosure');});
  await run(page,programs.sum.code);
  await page.evaluate(()=>window.obsolete.click());
  assert.equal(await count(page,'.trace-notebook'),0);
  assert.equal(await output(page),'15\n');
  assert.equal(await page.evaluate(()=>window.obsolete.getAttribute('aria-expanded')),'false');
});
check('fault/identical-record-detached',async page=>{
  await run(page,programs.sum.code);
  await page.evaluate(()=>{
    const prior=normalTraceSession.read(functionAssistAttempt);
    const clone=LiteTraceProjection.parseTrace(JSON.stringify(prior));
    const nativeSession=normalTraceSession;
    normalTraceSession={read(){return clone;},clear(){nativeSession.clear();}};
  });
  await quick(page,'TRACE TABLE').click();
  assert.equal(await count(page,'.trace-notebook'),0);
  assert.equal(await output(page),'15\n');
});
check('safety/literal-stdout',async page=>{
  const literal='<span id=ui1-literal>not markup</span>';
  await run(page,main('int i;\nfor(i=0;i<1;i++){\nprintf("'+literal+'");\n}'));
  assert.equal(await output(page),literal);
  assert.equal(await count(page,'#ui1-literal'),0);
  await enter(page); await quick(page,'RESULT').click();
  assert.equal(await output(page),literal);
  assert.equal(await count(page,'#ui1-literal'),0);
});
for(const width of [320,390,901]){
  for(const name of ['zoom','light']){
    check('adaptive/'+name+'/'+width,async page=>{
      await run(page,programs.nested.code);
      if(name==='zoom'){
        await page.evaluate(()=>{document.documentElement.style.fontSize='150%';document.body.style.zoom='1.10';});
      }else{
        await page.locator('#editor-light-toggle').click();
      }
      await enter(page);
      const view=await measure(page); fit(view); order(view,'TRACE TABLE');
      await page.locator('.trace-disclosure').first().click();
      assert.equal(await page.locator('.trace-disclosure').first().getAttribute('aria-expanded'),'true');
      await quick(page,'RESULT').click();
      assert.equal(await output(page),'9\n');
    },{width});
  }
}

async function launch(){
  fs.mkdirSync(path.join(out,'screenshots'),{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.TRACE_CHROME});
  const rows=[];
  const chosen=cases.filter(item=>!process.env.UI1_ONLY||new RegExp(process.env.UI1_ONLY).test(item.name));
  assert(chosen.length);
  try{
    for(const test of chosen){
      const {width,dpr=1,mobile=false,touch=mobile}=test.profile;
      const context=await browser.newContext({viewport:{width,height:1100},deviceScaleFactor:dpr,isMobile:mobile,hasTouch:touch,reducedMotion:'reduce'});
      await context.route(/^https?:\/\//,route=>{
        if(new URL(route.request().url()).origin!==new URL(url).origin) return route.abort();
        return route.continue();
      });
      if(test.options.block) await context.route('**/'+test.options.block,route=>route.abort());
      if(test.options.projectionError||test.options.pagingError) await context.route('**/trace-ui-view.js',async route=>{
        const response=await route.fetch();
        const source=await response.text();
        const anchor=test.options.pagingError?'const page=model.page(visit,index);':'const model=TraceNotebook.create(record,sourceText);';
        const failure='throw Error("isolated projection failure");';
        assert(source.includes(anchor));
        const replacement=test.options.pagingError?'if(index>0){ '+failure+' }'+anchor:failure;
        await route.fulfill({response,body:source.replace(anchor,replacement)});
      });
      const page=await context.newPage();
      page.setDefaultTimeout(4200);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const start=Date.now();
      try{
        await page.goto(url);
        await test.exercise(page);
        assert.deepEqual(errors,[]);
        rows.push({id:test.name,status:'PASS',ms:Date.now()-start});
      }catch(error){
        rows.push({id:test.name,status:'FAIL',message:error.stack,errors,ms:Date.now()-start});
        await shot(page,'failure-'+test.name.replaceAll('/','-')).catch(()=>{});
      }finally{
        await context.close();
      }
      console.log(rows.at(-1).status,test.name,rows.at(-1).message?.split('\n')[0]||'');
    }
    const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(status=>[status,rows.filter(row=>row.status===status).length]));
    fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify({browser:browser.version(),counts,rows,measurements},null,2)+'\n');
    if(counts.FAIL) process.exitCode=1;
  }finally{
    await browser.close();
  }
}
launch().catch(error=>{console.error(error);process.exitCode=1;});
