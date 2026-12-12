'use strict';
// Test adapter for the frozen JavaScript engine, based on its existing VM test entry points.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');

const files=['safe-math-builtins.js','script.js','function-preflight.js','function-execution-core.js','function-assist-routing.js'];
function createEngine(root,{limits,coreLimits}={}) {
  const ids=['codeInput','outputResult','variableState','stepResult','codePreview','hintResult'];
  const elements=new Map(ids.map(id=>[id,{value:'',innerHTML:'',textContent:''}]));
  const context=vm.createContext({document:{
    getElementById:id=>elements.get(id)||null,
    querySelectorAll:()=>[],
    createElement:()=>({set innerHTML(value){this.textContent=value.replace(/<[^>]*>/g,'');},textContent:''})
  },window:{addEventListener(){}}});
  for(const file of files) {
    let code=fs.readFileSync(path.join(root,file),'utf8');
    const bounds=file==='script.js'?limits:file==='function-execution-core.js'?coreLimits:null;
    if(bounds) {
      const declaration=file==='script.js'?'NORMAL_RECORDING_LIMITS':'limits';
      const pattern=new RegExp('(const '+declaration+' = Object.freeze\\(\\{)([^}]*)(\\}\\);)');
      if(!pattern.test(code)) throw Error('Missing test-only budget anchor in '+file);
      code=code.replace(pattern,(_all,prefix,body,suffix)=>{
        for(const [key,value] of Object.entries(bounds)) {
          const entry=new RegExp('\\b'+key+':\\d+');
          if(!entry.test(body) || !Number.isSafeInteger(value)||value<0) throw Error('Unknown/invalid test limit '+key);
          body=body.replace(entry,key+':'+value);
        }
        return prefix+body+suffix;
      });
    }
    vm.runInContext(code,context,{filename:file,timeout:10000});
  }
  const observeNormal=new vm.Script('({log:visualizeCode(traceObserver), result:window.cVisualizerLiteResult})');
  const executeCore=new vm.Script('FunctionExecutionCore.execute(traceSource,{input:traceInput},traceObserver)');
  const classify=new vm.Script('FunctionAssistRouting.classify(traceSource)');
  const tokenize=new vm.Script('tokenizeExpression(traceExpression)');
  return {
    run(test, observer = null, functionRecorder = null) {
      const {code,input='',route='normal'}=test;
      context.traceObserver=observer;
      context.LiteFunctionTrace=functionRecorder;
      elements.get('codeInput').value=code;
      elements.set('scanfInput',{value:input});
      context.traceSource=code;
      context.traceInput=input;
      try{
        if(route==='function') return {result:executeCore.runInContext(context,{timeout:5000})};
        return observeNormal.runInContext(context,{timeout:5000});
      }
      finally{context.traceObserver=null;}
    },
    tokenize(expression) {
      context.traceExpression=expression;
      return tokenize.runInContext(context,{timeout:5000});
    },
    classify(code) {
      context.traceSource=code;
      return classify.runInContext(context,{timeout:5000});
    }
  };
}
const main=body=>'#include <stdio.h>\nint main(void){\n'+body+'\nreturn 0;\n}';
const fnMain=(fn,body)=>'#include <stdio.h>\n'+fn+'\nint main(void){\n'+body+'\nreturn 0;\n}';
module.exports={createEngine,main,fnMain};
