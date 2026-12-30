'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.argv[2]||'http://localhost:18873/index.html',out=path.resolve(process.argv[4]||process.argv[3]||process.cwd()),gate=process.env.EXAM3_GATE||'all';fs.mkdirSync(out,{recursive:true});
const rows=[],errors=[],main=b=>'int main(void){\n'+b+'\nreturn 0;\n}\n';
const program=({rt='double',pt=['double'],args='2.5',target='double',body='return p0*p0;',before='',name='measure',proto}={})=>`${rt} ${name}(${proto??(pt.length?pt.join(','):'void')});\n`+main(`${before}\n${target} answer=99;\nanswer=${name}(${args});\nprintf("${target==='int'?'%d':'%f'}",answer);`)+`${rt} ${name}(${pt.length?pt.map((t,i)=>t+' p'+i).join(','):'void'}){\n${body}\n}\n`;
const EXAM05="#include <stdio.h>\n\ndouble square(double a);\n\nint main(void)\n{\n    double d = 5.0;\n    double area;\n\n    area = square(d);\n\n    printf(\"面積=%f\\n\", area);\n\n    return 0;\n}\n\ndouble square(double a)\n{\n    double menseki;\n\n    menseki = a * a;\n\n    return menseki;\n}\n";
(async()=>{const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});try{const c=await browser.newContext({viewport:{width:1440,height:1100},reducedMotion:'reduce'}),p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);
async function test(stage,name,fn){if(gate!=='all'&&gate!==stage)return;try{const actual=await fn();rows.push({stage,name,pass:true,actual});}catch(e){rows.push({stage,name,pass:false,error:e.stack});}console.log(JSON.stringify({stage,name,pass:rows.at(-1).pass,error:rows.at(-1).error}));}
const inspect=code=>p.evaluate(code=>({catalog:FunctionPreflight.inspectFunctionStructure(code),route:FunctionAssistRouting.classify(code).route}),code);
const core=(code,input='')=>p.evaluate(({code,input})=>FunctionExecutionCore.execute(code,{input}),{code,input});
const value=(r,n='answer')=>r.variables.find(v=>v.name===n);
await test('3A','original EXAM05 descriptor and routing',async()=>{const r=await inspect(EXAM05),f=r.catalog.functions.find(f=>f.name==='square');assert.equal(r.route,'CONFIRM');assert.deepEqual(f.descriptor,{returnType:'double',parameterTypes:['double']});assert.equal(f.parameters[0].name,'a');assert(r.catalog.calls[0].directMainAssignment);return f;});
for(const rt of ['int','double'])for(let n=0;n<=4;n++)for(const flip of [0,1])await test('3A',rt+' '+n+' parameters order '+flip,async()=>{const pt=Array.from({length:n},(_,i)=>(i+flip)%2?'double':'int'),code=program({rt,pt,args:pt.map((t,i)=>t==='int'?String(i+1):(i+1)+'.5').join(','),body:'return 1;'}),r=await inspect(code);assert.equal(r.route,'CONFIRM',JSON.stringify(r.catalog.diagnostics));const f=r.catalog.functions.find(f=>f.name==='measure');assert.deepEqual(f.descriptor,{returnType:rt,parameterTypes:pt});return {descriptor:f.descriptor};});
for(const lit of ['5.0','-2.5','+ 2.5','.5','5.','0','-4','+ 1'])await test('3A','safe literal '+lit,async()=>{const r=await inspect(program({args:lit}));assert.equal(r.route,'CONFIRM');});
for(const [name,code,diag] of [
 ['return mismatch',program().replace('double measure(double);','int measure(double);'),'SIGNATURE_MISMATCH'],
 ['parameter mismatch',program().replace('double measure(double);','double measure(int);'),'SIGNATURE_MISMATCH'],
 ['parameter order',program({pt:['int','double'],args:'1,2.0'}).replace('measure(int,double);','measure(double,int);'),'SIGNATURE_MISMATCH'],
 ['parameter count mismatch',program().replace('measure(double);','measure(double,double);'),'SIGNATURE_MISMATCH'],
 ['5 parameters',program({pt:Array(5).fill('int'),args:'1,2,3,4,5'}),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['old unspecified empty',program({pt:[],args:''}).replaceAll('(void)','()'),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['unnamed definition',program().replace('double p0){','double){'),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['duplicate names',program({pt:['int','int'],args:'1,2'}).replace('int p1){','int p0){'),'DUPLICATE_PARAMETER'],
 ['unknown call',program().replace('answer=measure','answer=missing'),'UNKNOWN_FUNCTION_CALL'],
 ['undefined target',program().replace('double answer=99;',''),'ASSIGNMENT_TARGET_UNSUPPORTED'],
 ['array target',program().replace('double answer=99;','int answer[2]={1,2};'),'ASSIGNMENT_TARGET_UNSUPPORTED'],
 ['char return',program({rt:'char'}),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['void return',program({rt:'void'}),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['pointer parameter',program({pt:['double *'],args:'2'}),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['array parameter',program().replaceAll('double p0','double p0[2]'),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['duplicate definition',program()+'double measure(double p0){return p0;}','DUPLICATE_DEFINITION'],
 ['missing definition',program().split('double measure(double p0)')[0],'MISSING_FUNCTION_DEFINITION'],
 ['reserved parameter',program().replace('double p0){','double return){'),'FUNCTION_SIGNATURE_UNSUPPORTED'],
 ['shadow function',program({before:'int measure=2;'}),'CALLEE_SHADOWED'],
])await test('3A','reject '+name,async()=>{const r=await inspect(code);assert.equal(r.route,'DIAGNOSTIC');assert(r.catalog.diagnostics.some(d=>d.code===diag),JSON.stringify(r.catalog.diagnostics));});
await test('3A','typed callee single-statement while matches braced execution after confirmation',async()=>{
 const observed=[];
 for(const header of ['while(0)p0=p0+1;','while(0){p0=p0+1;}']){
  const code=program({body:header+'\nreturn p0;'});
  const line=code.split('\n').indexOf(header)+1;
  const preflight=await inspect(code);
  assert.equal(preflight.route,'CONFIRM');
  assert.deepEqual(preflight.catalog.diagnostics,[]);
  await begin(code);
  const result=await accept();
  assert.equal(result.status,'completed');
  assert.equal(result.output,'2.500000');
  assert.equal(value(result).type,'double');
  assert.equal(value(result).value,2.5);
  assert.equal(value(result,'p0'),undefined);
  const conditions=result.steps.filter(step=>step.functionEvent==='loop-condition');
  assert.deepEqual(conditions.map(step=>[step.lineNo,step.loopDecision.next]),[[line,'exit']]);
  assert(!result.steps.some(step=>step.functionEvent==='assign'&&step.lineNo===line));
  const returned=result.steps.find(step=>step.functionEvent==='return');
  assert.equal(returned.lineNo,line+1);
  assert.equal(returned.returnValue,2.5);
  assert.equal(await p.evaluate(()=>editor.getValue()),code);
  observed.push({output:result.output,answer:value(result),conditionLine:line,returnLine:returned.lineNo});
 }
 assert.deepEqual(observed[0],observed[1]);
 return observed;
});
for(const args of ['',',','1,','1,2','p0+1','a++','(1.5)','1e3','0x2','2.0f','a[0]','&a','measure(1)','1;printf("WRONG")','NaN()'])await test('3A','reject argument '+args,async()=>{const r=await inspect(program({args}));assert.equal(r.route,'DIAGNOSTIC');});
await test('3A','no-function NORMAL remains',async()=>assert.equal((await inspect(main('int a=1;'))).route,'NORMAL'));
for(const name of ['break','continue','double','return'])await test('3A','reject reserved parameter '+name,async()=>assert.equal((await inspect(program().replace('double p0){','double '+name+'){'))).route,'DIAGNOSTIC'));
for(const rt of ['char','void','int *'])await test('3A','unexecuted unsupported signature cannot fall through '+rt,async()=>{const r=await inspect(program({rt}).replace(/answer=measure\(2.5\);/,''));assert.equal(r.route,'DIAGNOSTIC');});
await test('3B','EXAM05 stdout and full typed frame sequence',async()=>{const r=await core(EXAM05);assert(r.ok,JSON.stringify(r.diagnostics));assert.equal(r.output,'面積=25.000000\n');assert.deepEqual(value(r,'area'),{name:'area',key:'main:area',type:'double',initialized:true,value:25,display:'25'});assert.equal(value(r,'d').type,'double');assert(!value(r,'a'));assert(!value(r,'menseki'));const events=r.steps.map(s=>s.functionEvent);assert.deepEqual(events,['declare','declare','call','arguments','declare','assign','return','return-assign','printf','program-end']);const arg=r.steps.find(s=>s.functionEvent==='arguments');assert.equal(arg.activeScopeId,'square#1');assert.equal(arg.scopesAtStep[1].variables[0].type,'double');assert.equal(arg.scopesAtStep[1].variables[0].value,5);const local=r.steps.find(s=>s.functionEvent==='declare'&&s.functionName==='square');assert.equal(local.scopesAtStep[1].variables.find(v=>v.name==='menseki').initialized,false);assert.equal(r.steps[0].scopesAtStep[0].variables.length,1);const ret=r.steps.find(s=>s.functionEvent==='return');assert.equal(ret.returnType,'double');assert.equal(ret.returnValue,25);assert.equal(ret.returnExpression.type,'double');return r;});
for(const rt of ['int','double'])for(const pt of ['int','double'])for(const target of ['int','double'])for(const actual of ['int','double'])await test('3B',`typed conversions ${actual}->${pt}->${rt}->${target}`,async()=>{const code=program({rt,pt:[pt],target,args:'source',before:actual+' source=2.5;',body:'return p0+0.75;'}),r=await core(code);assert(r.ok,JSON.stringify(r.diagnostics));const src=actual==='int'?2:2.5,param=pt==='int'?Math.trunc(src):src,ret=rt==='int'?Math.trunc(param+0.75):param+0.75,stored=target==='int'?Math.trunc(ret):ret;assert.equal(value(r).value,stored);assert.equal(value(r).type,target);const a=r.steps.find(s=>s.functionEvent==='arguments'),x=r.steps.find(s=>s.functionEvent==='return'),y=r.steps.find(s=>s.functionEvent==='return-assign');assert.equal(a.argumentBindings[0].sourceType,actual);assert.equal(a.argumentBindings[0].value,param);assert.equal(a.scopesAtStep[1].variables[0].type,pt);assert.equal(x.returnValue,ret);assert.equal(x.returnExpression.value,param+0.75);assert.equal(y.returnType,rt);assert.equal(y.targetType,target);assert.equal(y.storedValue,stored);return {source:src,param,ret,stored};});
for(const [args,expected] of [['-2.9',-2],['- .5',0],['+ .5',0],['5.',5],['-0.0',0],['2.5',2]])await test('3B','signed decimal conversion '+args,async()=>{const r=await core(program({rt:'int',pt:['int'],target:'double',args,body:'return p0;'}));assert(r.ok,JSON.stringify(r.diagnostics));assert.equal(value(r).value,expected);return {value:value(r)};});
for(let n=0;n<=4;n++)for(const flip of [0,1])await test('3B','execute '+n+' mixed parameters '+flip,async()=>{const pt=Array.from({length:n},(_,i)=>(i+flip)%2?'double':'int'),code=program({pt,args:pt.map((_,i)=>(i+1)+'.5').join(','),body:'return '+(pt.length?pt.map((_,i)=>'p'+i).join('+'):'7.25')+';'}),r=await core(code);assert(r.ok,JSON.stringify(r.diagnostics));const expected=n?pt.reduce((sum,t,i)=>sum+(t==='int'?i+1:i+1.5),0):7.25;assert.equal(value(r).value,expected);return {value:expected};});
for(const x of ['-2.5','0.0','2.5'])await test('3B','double branch return '+x,async()=>{const r=await core(program({args:x,body:'if(p0<0.0){return -p0;}else{return p0+0.5;}'}));assert(r.ok,JSON.stringify(r.diagnostics));assert.equal(value(r).value,Number(x)<0?-Number(x):Number(x)+0.5);return {value:value(r)};});
await test('3B','different prototype names and main shadow separated',async()=>{const r=await core(program({proto:'double other',before:'double p0=100.5,local=777.5;',body:'double local;\nlocal=p0*p0;\np0=99.0;\nreturn local;'}));assert(r.ok);assert.equal(value(r,'p0').value,100.5);assert.equal(value(r,'local').value,777.5);assert.equal(value(r).value,6.25);return r;});
for(const [name,code,phase] of [
 ['argument uninitialized',program({before:'double source;',args:'source'}),'runtime'],
 ['callee uninitialized return',program({body:'double local;\nreturn local;'}),'runtime'],
 ['callee uninitialized assignment',program({body:'double local;\nlocal=local+1;\nreturn local;'}),'runtime'],
 ['argument int overflow',program({pt:['int'],args:'9007199254740992.0'}),'runtime'],
 ['return int overflow',program({rt:'int',body:'return 9007199254740992.0;'}),'runtime'],
 ['target int overflow',program({target:'int',body:'return 9007199254740992.0;'}),'runtime'],
 ['argument nonfinite',program({args:'9'.repeat(310)+'.0'}),'runtime'],
 ['return nonfinite multiply',program({args:'9'.repeat(160)+'.0'}),'runtime'],
 ['division by zero',program({body:'return p0/0.0;'}),'runtime'],
 ['missing return',program({body:'double local=2.0;'}),'validation'],
 ['empty return',program({body:'return;'}),'validation'],
 ['duplicate local',program({body:'double local;\nint local;\nreturn p0;'}),'validation'],
 ['parameter duplicate local',program({body:'double p0;\nreturn p0;'}),'validation'],
 ['unreachable invalid syntax',program({before:'printf("WRONG");',body:'return p0;\np0=1+;'}),'validation'],
 ['unselected invalid return',program({before:'printf("WRONG");',body:'if(0){return 1+;}else{return p0;}'}),'validation'],
 ['callee undeclared assignment',program({body:'foreign=2.0;\nreturn p0;'}),'runtime'],
 ['caller not visible in callee',program({before:'double foreign=2.0;',body:'return foreign;'}),'runtime'],
 ['callee array access',program({before:'printf("WRONG");',body:'return data[0];'}),'validation'],
 ['argument uninitialized float',program({pt:['float'],before:'float source;',args:'source'}),'runtime'],
 ['char scalar argument preserved refusal',program({before:"char source='A';",args:'source'}),'runtime'],
])await test('3B','safe rejection '+name,async()=>{const r=await core(code);assert(!r.ok);assert.equal(r.status,'error');assert.equal(r.diagnostics[0].phase,phase);assert(!r.output.includes('WRONG'));const v=value(r);if(v)assert.equal(v.value,99);if(name.startsWith('argument ')||name.includes('scalar argument'))assert.equal(r.metrics.calls,0);return {diagnostics:r.diagnostics,metrics:r.metrics};});
await test('3B','float scalar passed to double parameter',async()=>{
 const r=await core(program({before:'float source=2.5f;',args:'source'}));
 assert(r.ok);assert.equal(value(r).value,6.25);
 const binding=r.steps.find(s=>s.functionEvent==='arguments').argumentBindings[0];
 assert.equal(binding.sourceType,'float');assert.equal(binding.parameterType,'double');
});
const withRhs=(expr,options={})=>program({pt:['float'],rt:'float',target:'int',
 before:'float source=2.5;',args:'source',body:'return p0+1;',...options})
 .replace('answer=measure(source);','answer='+expr+';');
const withConsumer=(body,definition='float sample(float x){return x+0.5f;}')=>definition+'\n'+main(body);
await test('3B','short circuit in call consumers',async()=>{
 const r=await core(withConsumer(
   'int result=1 || sample(0);\nif(sample(1)>0 && (1 || sample(0))){result=2;}\n'+
   'printf("%d %d",result,0 && sample(0));'));
 assert(r.ok);assert.equal(r.output,'2 0');assert.equal(r.metrics.calls,1);
 assert.equal(r.steps.filter(s=>s.functionEvent==='return-resume').length,1);
});
for(const [stmt,commit] of [
 ['int result=sample(2)/0;','declare'],
 ['printf("%f %f", sample(2), sample(1)/0);','printf'],
 ['if(sample(2)/0){printf("WRONG");}','branch-decision']
])await test('3B','no consumer commit after error '+commit,async()=>{
 const r=await core(withConsumer(stmt));
 assert.equal(r.status,'error');assert.equal(r.output,'');assert.equal(r.metrics.calls,commit==='printf'?2:1);
 assert(!r.steps.some(s=>s.functionEvent===commit));assert.equal(r.variables.length,0);
 assert.equal(r.steps.at(-1).activeScopeId,'main');
});
await test('3B','same function twice with one caller write',async()=>{
 const r=await core(withRhs('measure(source)+measure(source)'));
 assert(r.ok);assert.equal(value(r).value,7);assert.equal(r.metrics.calls,2);
 assert.equal(r.steps.filter(s=>s.functionEvent==='return-assign').length,1);
});
for(const expr of ['measure(source)+measure(source++)','source++ + measure(source)',
 'measure(source)+(source=0)','measure(source)+','measure(source)&&source']){
 await test('3B','reject before execution '+expr,async()=>{
   const r=await core(withRhs(expr));assert.equal(r.status,'error');
   assert.equal(r.metrics.calls,0);assert.equal(r.steps.length,1);
   assert(['preflight','validation'].includes(r.diagnostics[0].phase));
 });
}
for(const body of ['printf("side effect");','scanf("%f",&p0);']){
 await test('3B','no IO in expression call '+body,async()=>{
   const r=await core(withRhs('measure(source)+1',{body:body+'\nreturn p0;'}));
   assert.equal(r.diagnostics[0].code,'CALL_CONTEXT_UNSUPPORTED');
   assert.equal(r.output,'');assert.equal(r.metrics.calls,0);
 });
}
for(const [expr,reason] of [['measure(source)/0','EXPRESSION_VALUE'],
 ['measure(source)*10000000000000000.0','VALUE_RANGE']]){
 await test('3B','no partial assignment '+expr,async()=>{
   const r=await core(withRhs(expr));assert.equal(r.status,'error');
   assert.equal(r.diagnostics[0].code,reason);assert.equal(value(r).value,99);
   assert.equal(r.metrics.calls,1);assert.equal(r.steps.at(-2).functionEvent,'return');
   assert(!r.steps.some(s=>s.functionEvent==='return-assign'));
 });
}
const tooLarge='4'+'0'.repeat(38)+'.0';
for(const [expr,reason,calls] of [
 ['measure(source)+measure('+tooLarge+')','ARGUMENT_VALUE',1],
 ['measure(source)/0+measure(source)','EXPRESSION_VALUE',1],
 ['measure(source)+measure(1)/0','EXPRESSION_VALUE',2]
])await test('3B','unfinished multi-call RHS '+expr,async()=>{
 const r=await core(withRhs(expr));
 assert.equal(r.diagnostics[0].code,reason);assert.equal(r.metrics.calls,calls);
 assert.equal(value(r).value,99);assert(!r.steps.some(s=>s.functionEvent==='return-assign'));
});
await test('3B','call limit inside a multi-call RHS',async()=>{
 const code=withRhs('measure(source)+measure(source)').replace('answer=measure(source)+',
   'answer=measure(7);\n'.repeat(99)+'answer=measure(source)+');
 const r=await core(code);
 assert.equal(r.status,'safety-stop');assert.equal(r.diagnostics[0].code,'CALL_LIMIT');
 assert.equal(r.metrics.calls,100);assert.equal(value(r).value,8);
 assert.equal(r.steps.at(-2).functionEvent,'return-resume');
 assert.equal(r.steps.filter(s=>s.functionEvent==='return-assign').length,99);
});
for(const [stage,options,reason] of [
 ['argument',{args:tooLarge},'ARGUMENT_VALUE'],
 ['local',{body:'float part='+tooLarge+';\nreturn part;'},'VALUE_RANGE'],
 ['return',{rt:'float',body:'return '+tooLarge+';'},'RETURN_VALUE'],
 ['assignment',{target:'float',body:'return '+tooLarge+';'},'VALUE_RANGE']
])await test('3B','float overflow at '+stage,async()=>{
 const r=await core(program({pt:['float'],...options}));
 assert.equal(r.status,'error');assert.equal(r.diagnostics[0].code,reason);
 assert.equal(r.metrics.calls,stage==='argument'?0:1);
 assert.equal(value(r).value,99);assert(!r.steps.some(s=>s.functionEvent==='return-assign'));
});
await test('3B','unexecuted value fault after return remains unexecuted',async()=>{const r=await core(program({body:'return p0;\np0=1/0;'}));assert(r.ok);assert.equal(value(r).value,2.5);});
for(const count of [100,101])await test('3B','call budget '+count,async()=>{const code='double f(void);\n'+main('double x=0.0;\n'+'x=f();\n'.repeat(count))+'double f(void){return 1.5;}';const r=await core(code);assert.equal(r.ok,count===100);assert.equal(r.metrics.calls,100);if(count===101){assert.equal(r.status,'safety-stop');assert.equal(r.diagnostics[0].code,'CALL_LIMIT');}return r.metrics;});
for(const count of [128,129])await test('3B','frame budget '+count,async()=>{const code=program({body:'double '+Array.from({length:count-1},(_,i)=>'v'+i).join(',')+';\nreturn p0;'}),r=await core(code);assert.equal(r.ok,count===128);if(count===129)assert.equal(r.diagnostics[0].code,'VARIABLE_LIMIT');return r.metrics;});
for(const [n,code,expected] of [
 ['expression depth',program({body:'return '+'('.repeat(33)+'p0'+')'.repeat(33)+';'}),'EXPRESSION_DEPTH'],
 ['expression tokens',program({body:'return '+'p0+'.repeat(129)+'p0;'}),'EXPRESSION_LIMIT'],
 ['expression length',program({body:'return '+'1+'.repeat(1100)+'1;'}),'EXPRESSION_LIMIT'],
 ['source length',' '.repeat(60001),'SOURCE_LIMIT'],
 ['steps', 'double f(double p);\n'+main('double x=0.0;\n'+'x=f(x);\n'.repeat(100))+'double f(double p){\n'+'p=p+1.0;\n'.repeat(50)+'return p;\n}','RECORD_LIMIT'],
 ['snapshot','double f(double p);\n'+main('double x=0.0;\n'+'x=f(x);\n'.repeat(100))+'double f(double p){double '+Array.from({length:127},(_,i)=>'v'+i).join(',')+';\nreturn p;}','RECORD_LIMIT']
])await test('3B','budget '+n,async()=>{const r=await core(code);assert.equal(r.status,'safety-stop');assert.equal(r.diagnostics[0].code,expected);return r.metrics;});
await test('3B','frozen budgets and independent repeated snapshots',async()=>{const limits=await p.evaluate(()=>FunctionExecutionCore.limits);assert.deepEqual(limits,{sourceCharacters:60000,statements:2000,calls:100,steps:5000,variablesPerFrame:128,identifierCharacters:128,expressionCharacters:2048,expressionTokens:256,expressionDepth:32,outputCharacters:65536,snapshotCells:50000,outputSnapshotCharacters:2000000});const a=await core(EXAM05),saved=JSON.stringify(a);const b=await core(program());assert(b.ok);assert.equal(JSON.stringify(a),saved);const d=await core(EXAM05);assert.deepEqual(d,a);return limits;});
function settle(){return p.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);}
async function begin(code=EXAM05,input=''){
 await p.goto(url);await p.waitForFunction(()=>document.querySelector('.CodeMirror')?.CodeMirror);
 await p.evaluate(({code,input})=>{historyEntries=[];persistHistory();editor.setValue(code);scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));runCode();},{code,input});
 assert.equal(await p.locator('.function-assist-accept').count(),1);
}
async function accept(){await p.locator('.function-assist-accept').click();await settle();return p.evaluate(()=>structuredClone(functionAssistResult));}
async function goStep(index){return p.evaluate(index=>{activeStep=index;renderStep();return {index:activeStep,text:flow.innerText,step:structuredClone(currentSteps[index]),boxes:[...document.querySelectorAll('[data-variable-key]')].map(e=>({key:e.dataset.variableKey,type:e.dataset.variableType,text:e.innerText}))};},index);}
await test('3C','init, condition and printf use recorded call returns',async()=>{
 await begin(withConsumer('float saved=sample(2)+sample(1);\n'+
   'if(saved==sample(3)+0.5){printf("%.1f %.1f", saved, sample(0));}'));
 const r=await accept();assert(r.ok);assert.equal(r.output,'4.0 0.5');assert.equal(r.metrics.calls,4);
 const read=()=>p.evaluate(()=>{
   const doc=LiteFunctionTrace.parse(JSON.stringify(getCurrentFunctionTrace()));
   return LiteFunctionTrace.project(doc,{table:'calls'}).rows;
 });
 const calls=await read();assert.deepEqual(calls.map(c=>c.consumer),['declare','declare','condition','printf']);
 assert(calls.every(c=>c.restore.write===null));
 await p.locator('.result-flow-button').click();
 await p.evaluate(()=>{
   window.evaluations=0;
   window.evaluateArithmeticExpression=()=>{window.evaluations++;throw Error('replay evaluated');};
 });
 const at=kind=>r.steps.findIndex(s=>s.functionEvent===kind);
 const initialized=await goStep(at('declare'));assert(initialized.boxes.some(b=>b.key==='main:saved' && b.text.includes('4')));
 const resumed=await goStep(at('return-resume'));assert(!resumed.boxes.some(b=>b.key==='main:saved'));
 assert(resumed.text.includes('代入はまだ行いません'));
 const out=await goStep(at('printf'));assert.equal(out.step.outputAtStep,'4.0 0.5');
 assert.deepEqual(await read(),calls);assert.equal(await p.evaluate(()=>window.evaluations),0);
});
await test('3C','mixed calls, distinct frames and replay without evaluation',async()=>{
 const expr='(int)(measure(source)*offset(2,source)-measure(1))+answer';
 const code='double offset(int n,float a){return n+a;}\n'+
   withRhs(expr,{body:'float temp=p0+1;\nreturn temp;'});
 await begin(code);const r=await accept();assert(r.ok);assert.equal(r.output,'112');
 const trace=()=>p.evaluate(()=>{
   const record=LiteFunctionTrace.parse(JSON.stringify(getCurrentFunctionTrace()));
   return LiteFunctionTrace.project(record,{table:'calls',columns:['measure#1:temp','measure#3:temp']}).rows;
 });
 const rows=await trace();
 assert.deepEqual(rows.map(c=>c.scopeId),['measure#1','offset#2','measure#3']);
 assert.deepEqual(rows.map(c=>c.returning.converted),[['float',3.5],['double',4.5],['float',2]]);
 assert.equal(rows[0].final['measure#1:temp'].value,3.5);
 assert.equal(rows[2].final['measure#3:temp'].value,2);
 assert.deepEqual(rows.map(c=>c.restore.write?.after.value),[undefined,undefined,112]);
 assert.equal(rows[2].restore.write.before.value,99);
 await p.locator('.result-flow-button').click();
 await p.evaluate(()=>{
   window.evaluations=0;
   const original=window.evaluateArithmeticExpression;
   window.evaluateArithmeticExpression=(...args)=>{window.evaluations++;return original(...args);};
 });
 const middle=r.steps.findIndex(s=>s.functionEvent==='return-resume');
 const end=r.steps.findIndex(s=>s.functionEvent==='return-assign');
 for(const i of [middle,middle+1,end,middle,end]){
   const view=await goStep(i);
   assert(view.boxes.find(b=>b.key==='main:answer').text.includes(i===end?'112':'99'));
   if(i===middle){assert(view.text.includes('計算を続けます'));assert.equal(view.step.scopesAtStep.length,1);}
   if(i===middle+1)assert(view.text.includes('呼出順は規定されていません'));
 }
 assert.deepEqual(await trace(),rows);assert.equal(await p.evaluate(()=>window.evaluations),0);
});
await test('3C','single call, cast, old target read and one final write',async()=>{
 const expr='answer-(int)(measure(source)*2.5)+0.75';
 await begin(withRhs(expr));const r=await accept();
 assert.equal(r.output,'91');assert.equal(r.metrics.calls,1);
 const i=r.steps.findIndex(s=>s.functionEvent==='return-assign');
 assert.equal(r.steps[i-1].returnValue,3.5);
 assert.equal(r.steps[i].rhs.value,91.75);assert.equal(r.steps[i].storedValue,91);
 assert.equal(r.steps[i].castConversions[0].targetValue,8);
 const trace=()=>p.evaluate(()=>{
   const record=LiteFunctionTrace.parse(JSON.stringify(getCurrentFunctionTrace()));
   return LiteFunctionTrace.project(record,{table:'calls'}).rows;
 });
 const rows=await trace();assert.equal(rows.length,1);
 assert.equal(rows[0].expression,expr);assert.deepEqual(rows[0].returning.converted,['float',3.5]);
 assert.deepEqual(rows[0].restore.rhs,['double',91.75]);
 assert.equal(rows[0].restore.write.before.value,99);assert.equal(rows[0].restore.write.after.value,91);
 await p.locator('.result-flow-button').click();
 for(const pos of [i,i-1,i]){
   const v=await goStep(pos);
   const box=v.boxes.find(b=>b.key==='main:answer');
   assert(box.text.includes(pos===i?'91':'99'));
   if(pos===i)assert(v.text.includes('戻り値：float 3.5 → 右辺 '+expr+'：double 91.75 → answer：int 91'));
 }
 assert.deepEqual(await trace(),rows);
});
await test('3C','float rounding across frames, FLOW, STEP and trace',async()=>{
 // Halfway between consecutive binary32 values at 2^24 rounds to the even one.
 const code=program({rt:'float',pt:['float'],args:'16777217.0',target:'int',
   before:'double p0=17;',body:'float part;\npart=p0+1.0;\nreturn part+1.0;'});
 await begin(code);const r=await accept();assert(r.ok);assert.equal(r.output,'16777216');
 assert.equal(value(r,'p0').value,17);assert(!value(r,'part'));
 const readTrace=()=>p.evaluate(()=>{
   const doc=LiteFunctionTrace.parse(JSON.stringify(getCurrentFunctionTrace()));
   return LiteFunctionTrace.project(doc,{table:'calls',columns:['measure#1:p0','measure#1:part']}).rows;
 });
 const rows=await readTrace();assert.equal(rows.length,1);
 const [row]=rows;assert.equal(row.status,'resumed');
 assert.deepEqual(row.bindings[0].source,['double',16777217]);
 assert.deepEqual(row.bindings[0].bound,['float',16777216]);
 assert.deepEqual(row.final['measure#1:part'],{type:'float',state:'value',value:16777216});
 assert.deepEqual(row.returning.source,['double',16777217]);
 assert.deepEqual(row.returning.converted,['float',16777216]);
 assert.equal(row.restore.write.type,'int');assert.equal(row.restore.write.after.value,16777216);
 await p.locator('.result-flow-button').click();
 for(const event of ['arguments','return','return-assign','return','arguments']){
   const view=await goStep(r.steps.findIndex(s=>s.functionEvent===event));
   const local=view.boxes.find(b=>b.key==='measure#1:part');
   if(event==='return-assign'){assert(!local);continue;}
   assert(view.text.includes('float'));
   const box=event==='return'?local:view.boxes.find(b=>b.key==='measure#1:p0');
   assert.equal(box.type,'float');assert(box.text.includes('16777216'));
 }
 assert.deepEqual(await readTrace(),rows);
});
for(const width of [390,900,1440])for(const renamed of [false,true])await test('3C','original/renamed typed FLOW and STEP roundtrip '+width+' '+renamed,async()=>{
 const code=renamed?EXAM05.replaceAll('square','tile').replaceAll('menseki','product').replace(/\ba\b/g,'edge').replace(/\bd\b/g,'side').replaceAll('area','result'):EXAM05;
 await p.setViewportSize({width,height:1100});await begin(code);const r=await accept();assert.equal(r.output,'面積=25.000000\n');assert(r.ok);const saved=JSON.stringify(r);await p.locator('.result-flow-button').click();const views=[];
 for(let i=0;i<r.steps.length;i++){const v=await goStep(i);assert.equal(v.step.functionEvent,r.steps[i].functionEvent);for(const scope of v.step.scopesAtStep)for(const variable of scope.variables){const box=v.boxes.find(b=>b.key===variable.key);assert(box);assert.equal(box.type,variable.type);assert(box.text.includes(variable.type+' '+variable.name));assert(box.text.includes(variable.initialized?variable.display:'—'));}if(['call','arguments','return','return-assign'].includes(v.step.functionEvent))assert(v.text.includes('double'));views.push(v);}
 for(let i=r.steps.length-1;i>=0;i--)await goStep(i);assert.equal(await p.evaluate(()=>JSON.stringify(functionAssistResult)),saved);
 await goStep(r.steps.findIndex(s=>s.functionEvent==='return'));await p.locator('.function-assist-step').scrollIntoViewIfNeeded();await p.screenshot({path:path.join(out,`typed-return-${width}-${renamed}.png`),fullPage:true});assert(await p.locator('.function-assist-step').isVisible());
 return {stdout:r.output,views};});
await test('3C','two distinct return conversion displays',async()=>{await begin(program({rt:'int',target:'double',body:'return p0+0.75;'}));const r=await accept();await p.locator('.result-flow-button').click();const a=await goStep(r.steps.findIndex(s=>s.functionEvent==='return')),b=await goStep(r.steps.findIndex(s=>s.functionEvent==='return-assign'));assert(a.text.includes('double 3.25 → 戻り値：int 3'));assert(b.text.includes('戻り値：int 3 → answer：double 3'));return {return:a.text,assignment:b.text};});
await test('3C','double return to int display does not conflate phases',async()=>{await begin(program({target:'int'}));const r=await accept();await p.locator('.result-flow-button').click();const a=await goStep(r.steps.findIndex(s=>s.functionEvent==='return')),b=await goStep(r.steps.findIndex(s=>s.functionEvent==='return-assign'));assert(a.text.includes('double 6.25'));assert(b.text.includes('戻り値：double 6.25 → answer：int 6'));return {return:a.text,assignment:b.text};});
await test('3C','cancel outside click reopen and repeated RUN',async()=>{await begin();assert.equal(await p.evaluate(()=>historyEntries.length),0);await p.locator('.function-assist-cancel').click();assert.equal(await p.locator('.function-assist-accept').count(),0);assert.equal(await p.evaluate(()=>historyEntries.length),0);await p.evaluate(()=>runCode());await p.locator('#app-title').count().then(async n=>{if(n)await p.locator('#app-title').click();else await p.locator('header').first().click({position:{x:2,y:2}});});assert.equal(await p.locator('.function-assist-accept').count(),1);await p.evaluate(()=>runCode());const r=await accept();assert(r.ok);assert.equal(await p.evaluate(()=>historyEntries.length),1);await p.evaluate(()=>runCode());assert.equal(await p.locator('.function-assist-accept').count(),1);return {output:r.output};});
await test('3C','double acceptance executes once and history restore no automatic RUN',async()=>{await begin();await p.evaluate(()=>{const button=document.querySelector('.function-assist-accept');button.click();button.dispatchEvent(new MouseEvent('click'));});await settle();assert.equal(await p.evaluate(()=>functionAssistResult.output),'面積=25.000000\n');assert.equal(await p.evaluate(()=>historyEntries.length),1);await p.evaluate(()=>{selectedHistoryId=historyEntries[0].id;renderHistory();historyDialog.showModal();});await p.locator('.history-restore').click();assert.equal(await p.evaluate(()=>currentSteps.length),0);assert.equal(await p.locator('.function-assist-accept').count(),0);assert.equal(await p.evaluate(()=>historyEntries.length),1);await p.evaluate(()=>runCode());assert.equal(await p.locator('.function-assist-accept').count(),1);});
await test('3C','typed function INPUT wait resume and reusable result',async()=>{const code=program({args:'source',before:'int source;\nscanf("%d",&source);'});await begin(code);await accept();assert.equal(await p.evaluate(()=>functionAssistAttempt.status),'WAITING_FUNCTION');assert.equal(await p.evaluate(()=>functionAssistAttempt.lastWaiting.metrics.calls),0);await p.evaluate(()=>{scanfInput.value='5';scanfInput.dispatchEvent(new Event('input',{bubbles:true}));executeCode('input');});await settle();assert.equal(await p.evaluate(()=>functionAssistResult.output),'25.000000');assert.equal(await p.evaluate(()=>historyEntries.length),1);const saved=await p.evaluate(()=>JSON.stringify(functionAssistResult));await p.evaluate(()=>executeCode('input'));await settle();assert.equal(await p.evaluate(()=>JSON.stringify(functionAssistResult)),saved);assert.equal(await p.evaluate(()=>historyEntries.length),1);return {output:'25.000000'};});
await test('3C','invalid typed input records failure history and revokes approval',async()=>{await begin(program({pt:['int'],args:'9007199254740992.0'}));await accept();assert.equal(await p.locator('.failure-state').count(),1);const history=await p.evaluate(()=>structuredClone(historyEntries));assert.equal(history.length,1);assert(history[0].warnings.length>0);assert.equal(await p.evaluate(()=>functionAssistAttempt.approved),false);return {history};});
assert.deepEqual(errors,[]);
const report={gate,total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,skipped:0,rows,errors,browser:browser.version(),physicalDevice:false};fs.writeFileSync(path.join(out,'typed-functions-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({total:report.total,passed:report.passed,failed:report.failed}));process.exitCode=report.failed?1:0;
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
