'use strict';
const fs=require('node:fs'),path=require('node:path');
const {host}=require('./host.cjs'),{main}=require('../trace-tests/engine.cjs');
const {chromium}=require(process.env.TRACE_PLAYWRIGHT||'playwright'),{PNG}=require('pngjs');
const [base,out,shellPath,chromePath]=process.argv.slice(2);
if(!chromePath) throw Error('Usage: node render-investigation.cjs BASE OUT SHELL CHROME');
const builds={base,candidate:path.join(__dirname,'..')};
const example=main('int a,b,c;\nprintf("A = ");\nscanf("%d",&a);\nprintf("B = ");\nscanf("%d",&b);\nprintf("C = ");\nscanf("%d",&c);\nprintf("SUM = %d\\n",a+b+c);');
const exact=(a,b)=>a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2];
const cases=[
  {id:'base-shell-1',slot:'base',browser:shellPath,dpr:1},
  {id:'candidate-shell-1',slot:'candidate',browser:shellPath,dpr:1},
  {id:'candidate-chrome-1',slot:'candidate',browser:chromePath,dpr:1},
  {id:'candidate-shell-2',slot:'candidate',browser:shellPath,dpr:2},
  {id:'candidate-shell-locked-font',slot:'candidate',browser:shellPath,dpr:1,font:'Liberation Mono'},
  {id:'candidate-shell-1-no-lcd',slot:'candidate',browser:shellPath,dpr:1,args:['--disable-lcd-text','--disable-font-subpixel-positioning']}
];
function score(actual,hidden,solid){
  const mixed=[],peak=[],sizes={exactYellow:0,painted:0,halfExact:0,maxRed:0};
  for(let i=0;i<actual.data.length;i+=4){
    const a=[...actual.data.subarray(i,i+3)],b=[...hidden.data.subarray(i,i+3)],c=[...solid.data.subarray(i,i+3)];
    sizes.maxRed=Math.max(sizes.maxRed,a[0]);
    if(exact(a,[255,230,0])) sizes.exactYellow++;
    if(a[0]-b[0]>5) sizes.painted++;
    if(a[0]-b[0]>30 && a.every((value,j)=>Math.abs(value-(b[j]+[255,230,0][j])/2)<=2)) sizes.halfExact++;
    if(c[0]-b[0]>22) mixed.push((a[0]-b[0])/(c[0]-b[0]));
    if(c[0]-b[0]>100) peak.push((a[0]-b[0])/(c[0]-b[0]));
  }
  mixed.sort((a,b)=>a-b);
  peak.sort((a,b)=>a-b);
  return {...sizes,bracketMaskPixels:mixed.length,strongMaskPixels:peak.length,ratioMedian:mixed[Math.floor(mixed.length/2)],
    strongMedian:peak[Math.floor(peak.length/2)]};
}
async function run(page,code,input='',simulated=false){
  await page.evaluate(({code,input})=>{editor.setValue(code);scanfInput.value=input;runCode();},{code,input});
  if(simulated){
    for(let i=0;i<100;i++){
      if(await page.evaluate(()=>!pendingInputInjection&&!pendingRunSuccess)) break;
      await page.clock.runFor(20);
    }
    await page.clock.runFor(650);
  }else await page.waitForFunction(()=>!pendingInputInjection&&!pendingRunSuccess&&!resultReveal);
}
async function raster(page,selector,dir,id,variant){
  const node=page.locator(selector).first();
  await node.scrollIntoViewIfNeeded();
  const layout=await node.evaluate(n=>{
    const r=n.getBoundingClientRect(),v=n.querySelector('.input-notation-value'),s=getComputedStyle(n);
    const val=v.getBoundingClientRect(),inner=v.firstElementChild;
    return {text:n.textContent,rect:r.toJSON(),value:val.toJSON(),color:s.color,font:s.font,
      opacity:[getComputedStyle(n,'::before').opacity,getComputedStyle(n,'::after').opacity],
      glyph:inner&&getComputedStyle(inner,'::after').content,whitespace:inner?.className,
      fonts:document.fonts.status,dpr:devicePixelRatio};
  });
  async function shot(label,css){
    const handle=css?await page.addStyleTag({content:css}):null;
    try{return PNG.sync.read(await node.screenshot({path:path.join(dir,id+'-'+label+'.png')}));}
    finally{if(handle) await handle.evaluate(n=>n.remove());}
  }
  const normal=await shot('normal');
  const bare=await shot('hidden','.input-notation::before,.input-notation::after{opacity:0!important}'+
    (variant==='space'?'.input-notation-whitespace::after{visibility:hidden!important}':''));
  const full=await shot('opaque','.input-notation::before,.input-notation::after{opacity:1!important}');
  if(variant==='space'){
    const marker=await shot('without-marker','.input-notation-whitespace::after{visibility:hidden!important}');
    const markerOnly=score(normal,marker,normal);
    return {layout,normal:score(normal,bare,full),markerOnly,removedMarkerControl:score(marker,marker,normal)};
  }
  return {layout,normal:score(normal,bare,full),opaqueControl:score(full,bare,full),missingControl:score(bare,bare,full)};
}
async function timing(page,dir,inputCase){
  const inputs=['10','10\n20','10\n20\n30'];
  await run(page,example,inputs[inputCase-2]||'',true);
  await page.locator('.result-value').scrollIntoViewIfNeeded();
  await page.evaluate(()=>{
    window.originalResult=document.querySelector('.result-value');
    window.originalPrefix=window.originalResult.textContent;
  });
  const session=await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const samples=[];
  async function sample(label,save=false){
    const row=await page.evaluate(label=>{
      const root=document.querySelector('.result-value'),style=getComputedStyle(root);
      const semantic=root.querySelector('.result-reveal-final')||root;
      const walk=document.createTreeWalker(semantic,NodeFilter.SHOW_TEXT);
      let rest=originalPrefix.length;
      const glyphs=[];
      for(let text=walk.nextNode();text&&rest;text=walk.nextNode()){
        for(let i=0;i<text.length&&rest;i++,rest--){
          if(/\s/.test(text.data[i])) continue;
          const range=document.createRange();range.setStart(text,i);range.setEnd(text,i+1);
          const rect=range.getBoundingClientRect(),node=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
          glyphs.push({ch:text.data[i],x:rect.x,y:rect.y,w:rect.width,h:rect.height,hit:node?.className,inRoot:root.contains(node)});
        }
      }
      return {label,time:performance.now(),actual:semantic.textContent,original:originalPrefix,sameNode:root===originalResult,
        glyphs,viewport:[innerWidth,innerHeight,scrollX,scrollY,devicePixelRatio],font:style.font,fontStatus:document.fonts.status,
        transform:style.transform,dpr:devicePixelRatio,rect:root.getBoundingClientRect().toJSON(),pending:!!pendingInputInjection,
        animations:document.getAnimations().slice(0,10).map(a=>({name:a.animationName,time:a.currentTime,state:a.playState}))};
    },label);
    try{
      const {root}=await session.send('DOM.getDocument');
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.result-value .result-output'});
      row.platformFonts=nodeId?(await session.send('CSS.getPlatformFontsForNode',{nodeId})).fonts:[];
    }catch(error){row.platformFontError=error.message;}
    samples.push(row);
    if(save) await page.screenshot({path:path.join(dir,'input-'+inputCase+'-'+label+'.png')});
  }
  await sample('start',true);
  await page.evaluate(input=>{scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));submitInput();},inputs[inputCase-1]);
  await sample('immediate');
  const delay=await page.evaluate(()=>editorFrame.style.getPropertyValue('--input-injection-delay')==='400ms'?900:540);
  await page.clock.runFor(delay/2);
  await sample('middle');
  await page.clock.runFor(delay/2-1);
  await sample('before-commit',true);
  await page.clock.runFor(1);
  await sample('commit');
  await page.clock.runFor(650);
  await sample('complete');
  await session.detach();
  return {inputCase,delay,samples};
}
async function investigate(config,url){
  const dir=path.join(out,config.id);
  fs.mkdirSync(dir,{recursive:true});
  const browser=await chromium.launch({executablePath:config.browser,headless:true,args:config.args||[]});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1100},deviceScaleFactor:config.dpr,reducedMotion:'reduce'});
    const rasterPage=await context.newPage();
    await rasterPage.goto(url);
    if(config.font) await rasterPage.addStyleTag({content:'.result-value,.result-value *, .scanf-step-input .input-notation{font-family:"'+config.font+'",monospace!important}'});
    await run(rasterPage,main('char a;\nscanf("%c",&a);'),' ');
    const space=await raster(rasterPage,'.result-value .input-notation',dir,'space','space');
    await run(rasterPage,main('char a;\nscanf("%c",&a);'),'\t');
    const tab=await raster(rasterPage,'.result-value .input-notation',dir,'tab','space');
    await run(rasterPage,example,'10\n20\n30');
    await rasterPage.evaluate(()=>{activeStep=currentSteps.findLastIndex(s=>s.scanfInput);renderStep();});
    const brackets=await raster(rasterPage,'.scanf-step-input .input-notation',dir,'step-brackets');
    await context.close();
    const timings=[];
    for(const index of [1,2,3]){
      const c=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:config.dpr});
      const page=await c.newPage();
      await page.clock.install();await page.clock.pauseAt(new Date());
      await page.goto(url);
      if(config.font) await page.addStyleTag({content:'.result-value,.result-value *{font-family:"'+config.font+'",monospace!important}'});
      timings.push(await timing(page,dir,index));
      await c.close();
    }
    return {config:{...config,browser:path.basename(config.browser)},browser:browser.version(),space,tab,brackets,timings};
  }finally{await browser.close();}
}
(async()=>{
  const {server,url}=await host(builds);
  const results=[];
  try{
    for(const config of cases){
      try{results.push(await investigate(config,url(config.slot)));console.log(config.id,'complete');}
      catch(error){results.push({id:config.id,error:error.stack});console.log(config.id,error.message);}
      fs.writeFileSync(path.join(out,'render-investigation.json'),JSON.stringify({results},null,2)+'\n');
    }
  }finally{server.close();}
  if(results.some(result=>result.error)) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
