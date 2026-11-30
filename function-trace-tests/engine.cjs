'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const main=body=>'#include <stdio.h>\nint main(void){\n'+body+'\nreturn 0;\n}';
const program=(functions,body)=>main(body).replace('int main',functions+'\nint main');
function createEngine(root,{engineLimits,tickLimit}={}){
  const ids=['codeInput','outputResult','variableState','stepResult','codePreview','hintResult'];
  const elements=new Map(ids.map(id=>[id,{value:'',innerHTML:'',textContent:''}]));
  const context=vm.createContext({document:{
    getElementById:id=>elements.get(id)||null,querySelectorAll:()=>[],
    createElement:()=>({set innerHTML(value){this.textContent=value.replace(/<[^>]*>/g,'');},textContent:''})
  },window:{addEventListener(){}},TextEncoder});
  const files=['safe-math-builtins.js','script.js','function-preflight.js','trace-core.js','function-trace.js','function-execution-core.js'];
  for(const name of files){
    const file=path.join(root,name);
    if(name==='function-trace.js'&&!fs.existsSync(file))continue;
    let js=fs.readFileSync(file,'utf8');
    if(name==='function-execution-core.js'){
      for(const [key,value] of Object.entries(engineLimits||{})){
        const marker=new RegExp('\\b'+key+':\\d+');
        if(!marker.test(js.split('class CoreFault')[0])||!Number.isInteger(value)||value<1)throw Error('Bad isolated limit '+key);
        js=js.replace(marker,key+':'+value);
      }
      if(tickLimit){
        const marker='++statementsExecuted > limits.steps';
        if(js.split(marker).length!==2)throw Error('Missing isolated tick anchor');
        js=js.replace(marker,'++statementsExecuted > '+tickLimit);
      }
    }
    vm.runInContext(js,context,{filename:name,timeout:10000});
  }
  const scripts={
    disabled:new vm.Script('FunctionExecutionCore.execute(src,{input})'),
    attached:new vm.Script(`(() => {
      const product=FunctionExecutionCore.execute(src,{input},observer);
      return {product,record:LiteFunctionTrace.finish(observer,product)};
    })()`),
    enabled:new vm.Script(`(() => {
      const observer=LiteFunctionTrace.create(identity,limits,factory);
      const product=FunctionExecutionCore.execute(src,{input},observer);
      return {product,record:LiteFunctionTrace.finish(observer,product)};
    })()`)
  };
  const api=vm.runInContext('typeof LiteFunctionTrace === "undefined" ? null : LiteFunctionTrace',context);
  return {
    api,
    function({code,input=''},limits,factory,identity={runId:1,revision:0,codeGeneration:0,inputGeneration:0}){
      Object.assign(context,{src:code,input,limits,identity,factory});
      if(!api)return {product:structuredClone(scripts.disabled.runInContext(context,{timeout:5000})),record:null};
      const reply=scripts.enabled.runInContext(context,{timeout:5000});
      return {product:structuredClone(reply.product),record:reply.record};
    },
    attached({code,input=''},observer){
      Object.assign(context,{src:code,input,observer});
      try{return scripts.attached.runInContext(context,{timeout:5000});}
      finally{context.observer=null;}
    },
    disabled({code,input=''}){
      Object.assign(context,{src:code,input});
      return structuredClone(scripts.disabled.runInContext(context,{timeout:5000}));
    }
  };
}
module.exports={createEngine,main,program};
