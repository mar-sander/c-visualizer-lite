'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),{host}=require('./host.cjs');
const [base,out]=process.argv.slice(2);
if(!out) throw Error('Usage: node render-continuity-probe.cjs BASE EVIDENCE');
const roots={base,candidate:path.join(__dirname,'..')};
const raw=fs.readFileSync(path.join(base,'tests-result-continuity.cjs'),'utf8').replace(/\r\n/g,'\n');
function replaceOnce(text,old,next){
  if(text.split(old).length!==2)throw Error('Expected one original test anchor: '+old);
  return text.replace(old,()=>next);
}
async function run(root,scenario,url){
  const area=path.resolve(out,root+'-'+scenario);
  fs.mkdirSync(area,{recursive:true});
  const file=path.join(area,'isolated-test.cjs');
  let instrumented=replaceOnce(raw,
    '      glyphs.push({ch,x:r.x,y:r.y,width:r.width,height:r.height,visible,inViewport,unobstructed,color});',
    '      glyphs.push({ch,x:r.x,y:r.y,width:r.width,height:r.height,visible,inViewport,unobstructed,color,font:getComputedStyle(node.parentElement).font});');
  instrumented=replaceOnce(instrumented,'   return {label,time:performance.now(),actual,prefixPresent:actual.startsWith(prefix),',
    '   return {label,time:performance.now(),actual,prefixPresent:actual.startsWith(prefix),'+
    'fontStatus:document.fonts.status,computedFont:value&&getComputedStyle(value).font,viewport:[innerWidth,innerHeight,scrollX,scrollY,devicePixelRatio],');
  instrumented=replaceOnce(instrumented,' assert.equal(s.connected,true,label);',
    ' if(label.includes("1440")) console.log("SNAPSHOT "+JSON.stringify(s));\n assert.equal(s.connected,true,label);');
  if(scenario==='no-injection-screenshot'){
    // Retain every original assertion, remove only this diagnostic IO to test its influence.
    instrumented=replaceOnce(instrumented,"     if(index===1)await p.screenshot({path:path.join(evidence,'injection-'+width+'.png'),fullPage:true});",
      '     /* diagnostic screenshot omitted in this controlled run */');
  }
  if(scenario==='independent-input-prefixes'){
    instrumented=replaceOnce(instrumented,"     await edit(p,input);await p.evaluate(()=>{window.continuityValue=document.querySelector('.result-value');});",
      "     if(index>1){await run(p,index===2?'10':'10\\n20'); await p.locator('.result-value').scrollIntoViewIfNeeded();}\n"+
      "     await edit(p,input);await p.evaluate(()=>{window.continuityValue=document.querySelector('.result-value');});");
  }
  fs.writeFileSync(file,instrumented);
  const log=fs.openSync(path.join(area,'runner.log'),'w');
  const child=spawn(process.execPath,[file,url,url,area],{stdio:['ignore',log,log],env:{...process.env,LEGACY_CONTROL:'0'}});
  const exit=await new Promise((resolve,reject)=>{child.on('exit',resolve);child.on('error',reject);});
  fs.closeSync(log);
  const report=JSON.parse(fs.readFileSync(path.join(area,'result-continuity.json')));
  return {root,scenario,exit,passed:report.passed,failed:report.failed,failures:report.rows.filter(row=>!row.pass)};
}
(async()=>{
  const {server,url}=await host(roots);
  const rows=[];
  try{
    for(const [root,scenario] of [['base','observed'],['candidate','observed'],['candidate','no-injection-screenshot'],['candidate','independent-input-prefixes']]){
      const row=await run(root,scenario,url(root));
      rows.push(row);
      console.log(root,scenario,row.passed,row.failed);
    }
  }finally{server.close();}
  fs.writeFileSync(path.join(out,'continuity-controls.json'),JSON.stringify({rows},null,2)+'\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
