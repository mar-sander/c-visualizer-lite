'use strict';
// Outside the production code and official expectations. Chooses the installed browser.
const real=require(process.env.TRACE_PLAYWRIGHT);
const chromium=Object.create(real.chromium);
chromium.launch=async ({channel,...options}={})=>{
  const browser=await real.chromium.launch({...options,...(process.env.TRACE_CHROME ?
    {executablePath:process.env.TRACE_CHROME} : channel ? {channel} : {})});
  if(process.env.TRACE_ENABLE!=='1') return browser;
  for(const method of ['newContext','newPage']){
    const original=browser[method].bind(browser);
    browser[method]=async (...args)=>{
      const ctx=await original(...args);
      await ctx.addInitScript(()=>{
        window.addEventListener('DOMContentLoaded',()=>{
          if(typeof configureNormalTraceForTest==='function') configureNormalTraceForTest({});
        },{once:true});
      });
      return ctx;
    };
  }
  return browser;
};
module.exports={...real,chromium};
