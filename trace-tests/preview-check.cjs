'use strict';
const fs=require('node:fs'), path=require('node:path'), {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {chromium}=require('./playwright-shim.cjs');
const [file,sha,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node trace-tests/preview-check.cjs PREVIEW.html COMMIT EVIDENCE');
(async()=>{
  const browser=await chromium.launch({headless:true});
  const results=[];
  try{
    for(const width of [390,900,1440]){
      const page=await browser.newPage({viewport:{width,height:960},reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(pathToFileURL(path.resolve(file)).href);
      const data=await page.evaluate(()=>{
        const candidate=document.querySelector('meta[name="source-commit"]').content;
        editor.setValue('int main(void){\nint i,s=0;\nfor(i=1;i<=5;i++){\ns=s+i;\n}\nprintf("%d",s);\nreturn 0;\n}');
        runCode();
        return {candidate,output:cVisualizerLiteResult.output,trace:getCurrentNormalTrace(),
          markup:!!document.querySelector('.CodeMirror'),
          mediaEmbedded:document.querySelector('video source').src.startsWith('data:video/mp4;base64,')};
      });
      assert.deepEqual(data,{candidate:sha,output:'15',trace:null,markup:true,mediaEmbedded:true});
      await page.waitForFunction(()=>!pendingRunSuccess&&!resultReveal);
      await page.locator('.result-flow-button').click();
      await page.locator('#step-next').click();
      assert.equal(await page.evaluate(()=>activeStep),1);
      assert.deepEqual(errors,[]);
      results.push({width,status:'PASS',output:data.output,mediaEmbedded:data.mediaEmbedded});
      await page.close();
    }
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'preview.json'),JSON.stringify({commit:sha,browser:browser.version(),mode:'file URL',results},null,2)+'\n');
    console.log(JSON.stringify(results));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
