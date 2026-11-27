'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('../function-trace-tests/playwright-shim.cjs');
const {host}=require('../trace-qa1-tests/host.cjs');
const {root,main}=require('../unified-trace-tests/support.cjs');
const [reference,out]=process.argv.slice(2);
if(!out)throw Error('Usage: node mobile-load.cjs L-TRACE3 EVIDENCE');
const workloads=[
  {id:'small',code:main('int i=7;\nprintf("%d",i);'),output:'7'},
  {id:'while500',code:main('int i=0;\nwhile(i<500){\ni++;\n}\nprintf("%d",i);'),output:'500'}
];
(async()=>{
  const {server,url}=await host({reference,candidate:root});
  const browser=await chromium.launch({headless:true});
  try{
    const rows=[];
    for(const rate of [1,4]){
      const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,
        isMobile:true,hasTouch:true,reducedMotion:'reduce'});
      const page=await context.newPage();
      const cdp=await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate',{rate});
      for(const fixture of workloads){
        const samples={reference:[],candidate:[]};
        for(let i=0;i<4;i++){
          for(const slot of i%2?['candidate','reference']:['reference','candidate']){
            await page.goto(url(slot));
            samples[slot].push(...await page.evaluate(({code,output})=>{
              editor.setValue(code);
              const values=[];
              for(let round=-3;round<5;round++){
                const start=performance.now();
                runCode();
                const end=performance.now();
                if(cVisualizerLiteResult.output!==output||normalTraceSession||functionTraceSession)throw Error('default-off contract');
                if(round>=0)values.push(end-start);
              }
              return values;
            },fixture));
          }
        }
        assert.equal(samples.candidate.length,20);
        const metrics=Object.fromEntries(Object.entries(samples).map(([slot,data])=>{
          const sorted=data.slice().sort((a,b)=>a-b);
          return [slot,{median:sorted[9],p95:sorted[18],max:sorted[19]}];
        }));
        rows.push({rate,fixture:fixture.id,samples,metrics});
      }
      await context.close();
    }
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'mobile-load.json'),JSON.stringify({
      browser:browser.version(),viewport:[390,844],dpr:2,physicalDevice:false,rounds:20,
      warmupsPerBlock:3,measure:'synchronous RUN time; excludes animation and load',rows
    },null,2)+'\n');
    console.log(JSON.stringify(rows.map(({rate,fixture,metrics})=>({rate,fixture,metrics}))));
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
