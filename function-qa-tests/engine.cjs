'use strict';
// Repository JS is loaded as trusted code. Generated C source only enters execute as data.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function createEngine(root,{limits={},probe=false,setup}={}){
  const elements=new Map(['codeInput','outputResult','variableState','stepResult','codePreview','hintResult']
    .map(name=>[name,{value:'',textContent:'',innerHTML:''}]));
  const context=vm.createContext({
    document:{getElementById:key=>elements.get(key)||null,querySelectorAll:()=>[],createElement:()=>({textContent:'',innerHTML:''})},
    window:{addEventListener(){}}
  });
  const files=['safe-math-builtins.js','script.js','function-preflight.js','function-execution-core.js','function-assist-routing.js'];
  for(const name of files){
    let source=fs.readFileSync(path.join(root,name),'utf8');
    if(name==='function-execution-core.js'){
      source=source.replace(/(const limits = Object.freeze\(\{)([^}]*)(\}\);)/,(_all,before,content,after)=>{
        for(const [key,value] of Object.entries(limits)){
          const entry=new RegExp('\\b'+key+':\\d+');
          if(!entry.test(content)||!Number.isSafeInteger(value)||value<1) throw Error('Invalid isolated limit '+key);
          content=content.replace(entry,key+':'+value);
        }
        return before+content+after;
      });
      if(probe){
        const anchor='    return {schemaVersion:1,developmentOnly:true,ok:';
        if(source.split(anchor).length!==2) throw Error('Probe insertion point not found');
        source=source.replace(anchor,`    __probe = {active:active.scopeId, output, inputIndex, successfulScanfCount,
          inputRequest, callCount, statementsExecuted, snapshotCells, outputSnapshotCharacters,
          scopes:[main,...(active===main?[]:[active])].map(frame=>({
            scopeId:frame.scopeId,
            variables:frame.state.variableOrder.map(name=>({name,type:frame.state.variableTypes[name],
              initialized:frame.state.variables[name]!==UNINITIALIZED,
              value:frame.state.variables[name]===UNINITIALIZED?null:frame.state.variables[name]}))
          }))};
`+anchor);
      }
    }
    vm.runInContext(source,context,{filename:name,timeout:10000});
  }
  if(setup) vm.runInContext(setup,context,{filename:'isolated-fault-injection.cjs',timeout:1000});
  const execute=new vm.Script('FunctionExecutionCore.execute(__source,{input:__input})');
  const coreLimits=structuredClone(vm.runInContext('FunctionExecutionCore.limits',context));
  return {
    limits:coreLimits,
    run(source,input=''){
      Object.assign(context,{__source:source,__input:input,__probe:null});
      const result=structuredClone(execute.runInContext(context,{timeout:8000}));
      return {result,probe:probe?structuredClone(context.__probe):null};
    }
  };
}
const main=(body,{end=true}={})=>'#include <stdio.h>\nint main(void){\n'+body+(end?'\nreturn 0;':'')+'\n}';
const fnMain=(fn,body,options)=>'#include <stdio.h>\n'+fn+'\nint main(void){\n'+body+(options?.end===false?'':'\nreturn 0;')+'\n}';
module.exports={createEngine,main,fnMain};
