'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.argv[2],out=path.resolve(process.argv[4]||process.argv[3]||process.cwd()),gate=process.env.EXAM5_GATE||'all';fs.mkdirSync(out,{recursive:true});const rows=[],errors=[];
const main=b=>'#include <stdio.h>\n#include <math.h>\nint main(void){\n'+b+'\nreturn 0;\n}\n';
(async()=>{const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});try{const p=await browser.newPage({viewport:{width:1440,height:1100},reducedMotion:'reduce'});p.on('pageerror',e=>errors.push(e.message));await p.goto(url);
async function test(stage,name,fn){if(gate!=='all'&&gate!==stage)return;try{const actual=await fn();rows.push({stage,name,pass:true,actual});}catch(e){rows.push({stage,name,pass:false,error:e.stack});}console.log(JSON.stringify({stage,name,pass:rows.at(-1).pass,error:rows.at(-1).error}));}
const expression=(expr,vars={},types={})=>p.evaluate(({expr,vars,types})=>({syntax:inspectConditionalExpressionSyntax(expr),result:evaluateExpression(expr,vars,null,types)}),{expr,vars,types});
const engine=(code,input='')=>p.evaluate(({code,input})=>{document.getElementById('codeInput').value=code;document.getElementById('scanfInput').value=input;visualizeCode();return structuredClone(cVisualizerLiteResult);},{code,input});
const core=code=>p.evaluate(code=>FunctionExecutionCore.execute(code),code),variables=r=>new Map(r.variables);
const settle=()=>p.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);
async function run(code,input='',typed=false){await p.evaluate(({code,input})=>{editor.setValue(code);scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));runCode();},{code,input});if(typed)await p.locator('.function-assist-accept').click();await settle();return p.evaluate(typed=>structuredClone(typed?functionAssistResult:cVisualizerLiteResult),typed);}
await test('5A','closed frozen registry and budgets',async()=>{const r=await p.evaluate(()=>({names:SafeMathBuiltins.names,frozen:Object.isFrozen(SafeMathBuiltins)&&Object.isFrozen(SafeMathBuiltins.names)&&Object.isFrozen(SafeMathBuiltins.limits),limits:SafeMathBuiltins.limits}));assert.deepEqual(r.names,['sin','cos','tan','sqrt','atan']);assert(r.frozen);assert.equal(r.limits.runtimeCalls,10000);assert.equal(r.limits.argumentMagnitude,1000000);return r;});
for(const [name,arg,expected] of [['sin',0,0],['cos',0,1],['tan',0,0],['sin',-0,-0],['tan',-0,-0]])await test('5A','registry exact '+name+' '+String(arg),async()=>{const r=await p.evaluate(({name,arg})=>SafeMathBuiltins.evaluate(name,arg),{name,arg});assert(r.ok);assert.equal(r.type,'double');assert.equal(r.value,expected);return r;});
for(const name of ['SIN','asin','atan2','constructor','__proto__','Math.sin'])await test('5A','registry unknown '+name,async()=>{const r=await p.evaluate(name=>SafeMathBuiltins.evaluate(name,0),name);assert(!r.ok);return r;});
for(const arg of [NaN,Infinity,-Infinity,'0',1000001,-1000001])await test('5A','registry rejects '+String(arg),async()=>{const r=await p.evaluate(arg=>SafeMathBuiltins.evaluate('sin',arg),arg);assert(!r.ok);return r;});
await test('5A','runtime budget before call and independent next RUN',async()=>{const r=await p.evaluate(()=>{const first=SafeMathBuiltins.withBudget(()=>{let last;for(let i=0;i<10000;i++){last=SafeMathBuiltins.evaluate('sin',0);if(!last.ok)throw Error('early stop');}return {last,overflow:SafeMathBuiltins.evaluate('sin',0)};});const next=SafeMathBuiltins.withBudget(()=>SafeMathBuiltins.evaluate('sin',0));return {first,next};});assert(!r.first.overflow.ok);assert(r.next.ok);return r;});
await test('5A','nonfinite result rejected with isolated numeric backend fault',async()=>{const source=fs.readFileSync(path.join(__dirname,'safe-math-builtins.js'),'utf8'),context=vm.createContext({Math:Object.assign(Object.create(Math),{sin:()=>Infinity}),module:{exports:{}}});vm.runInContext(source,context);const r=context.module.exports.evaluate('sin',0);assert(!r.ok);return r;});

for(const name of ['sqrt','atan']){
  await test('5A',name+' signed zero and argument limits',async()=>{
    const checks = await p.evaluate(name=>{
      const zero = SafeMathBuiltins.evaluate(name,-0);
      const invalid = [NaN,Infinity,-Infinity,'1',1000001,-1000001];
      return {
        signed:zero.ok && Object.is(zero.value,-0),
        rejected:invalid.every(x=>!SafeMathBuiltins.evaluate(name,x).ok)
      };
    },name);
    assert(checks.signed && checks.rejected);
    return checks;
  });
  for(const argument of ['', '1,2', '"x"']){
    await test('5B',name+' invalid argument '+argument,async()=>{
      const code = main('double x='+name+'('+argument+');');
      const route = await p.evaluate(c=>FunctionAssistRouting.classify(c),code);
      assert.equal(route.route,'DIAGNOSTIC');
      return route.catalog.diagnostics;
    });
  }
  await test('5B',name+' header and name collision',async()=>{
    const missing = main('double x='+name+'(1);').replace('#include <math.h>\n','');
    const collision = main('int '+name+'=1;');
    for(const code of [missing,collision]){
      const route = await p.evaluate(c=>FunctionAssistRouting.classify(c),code);
      assert.equal(route.route,'DIAGNOSTIC');
      assert((await engine(code)).hasWarnings);
    }
  });
}
await test('5B','sqrt domain failure preserves target and stops output',async()=>{
  const r = await engine(main('double d=7.0;\nd=sqrt(-1);\nprintf("WRONG");'));
  assert(r.hasWarnings);
  assert.equal(variables(r).get('d'),'7');
  assert.equal(r.output,'');
  assert.match(JSON.stringify(r.diagnostics),/sqrt.*0以上/);
  return r.diagnostics;
});
for(const type of ['int','float']){
  await test('5B','nested math preserves declared '+type+' array element type',async()=>{
    const r=await run(main(type+' a[1]={1};\ndouble y;\ny=atan(sqrt(a[0]));\nprintf("%.6f",y);'));
    assert(!r.hasWarnings,JSON.stringify(r.diagnostics));
    assert.equal(r.output,'0.785398');
    const step=r.steps.find(s=>s.lineNo===6);
    assert(step.text.includes('sqrt(a[0])、引数 '+type+' 1 → double 1'),step.text);
    assert.match(step.text,/atan\(.*?\)、引数 double 1 → double 1/);
    return {output:r.output,step:step.text};
  });
}
await test('5B','nested sqrt and atan evaluate one array read and preserve types',async()=>{
  const r = await p.evaluate(()=>{
    let reads = 0;
    const result = evaluateExpression('atan(sqrt(a[0]))',{},access=>{
      reads++;
      return {ok:true,value:1,type:'int',access};
    },{});
    return {reads,result};
  });
  assert(r.result.ok,JSON.stringify(r));
  assert.equal(r.reads,1);
  assert.equal(r.result.type,'double');
  assert.deepEqual(r.result.mathCalls.map(c=>[c.name,c.argumentType,c.resultType]),
    [['sqrt','int','double'],['atan','double','double']]);
  assert(Math.abs(r.result.value-Math.PI/4)<1e-12);
  return r;
});
await test('5B','typed return uses math builtins and skips invalid domain in unselected branch',async()=>{
  const code = 'double angle(double x);\n'+main('double y;\ny=angle(4.0);\nprintf("%.6f",y);')
    +'double angle(double x){\nif(x>=0){return atan(sqrt(x));}else{return sqrt(-1);}\n}';
  const r = await core(code);
  assert(r.ok,JSON.stringify(r.diagnostics));
  assert.equal(r.output,'1.107149');
  assert.equal(r.metrics.calls,1);
  return {output:r.output};
});
await test('5B','staged double input and math results',async()=>{
  const code = main('double x,y,r,z;\nscanf("%lf",&x);\nscanf("%lf",&y);\nr=sqrt(x*x+y*y);\nz=atan(y/x);\nprintf("%.3f %.3f %.3f",r,z,z*180/3.142);');
  const partial = await run(code,'3');
  assert(partial.inputRequired);
  assert.equal(variables(partial).get('x'),'3');
  await p.locator('#scanfInput').fill('3\n4');
  await p.locator('#input-submit').click();
  await settle();
  const r = await p.evaluate(()=>structuredClone(cVisualizerLiteResult));
  assert.equal(r.output,'5.000 0.927 53.123');
  assert(r.steps.some(s=>s.text.includes('平方根')));
  assert(r.steps.some(s=>s.text.includes('ラジアン出力')));
  return {output:r.output};
});

for(const [expr,value] of [['sin(0)',0],['cos(0)',1],['tan(0)',0],['sin(1)',0.8414709848078965],['cos(1)',0.5403023058681398],['tan(1)',1.5574077246549023],['cos((double)0)',1],['sin(0+1)*2',1.682941969615793],['cos(sin(0))',1],['(int)(cos(0)+1.9)',2],['sin(0)<cos(0)',1],['cos(0)/2',0.5]])await test('5B','shared expression '+expr,async()=>{const r=await expression(expr);assert(r.syntax,JSON.stringify(r));assert(r.result.ok,JSON.stringify(r));assert(Math.abs(r.result.value-value)<1e-12);assert.equal(r.result.type,expr.startsWith('(int)')||expr.includes('<')?'int':'double');assert(r.result.mathCalls.length);return r;});
await test('5B','NORMAL initializer assignment printf types and FLOW',async()=>{const r=await run(main('double a=0.0,s=sin(a);\ns=cos(a);\nprintf("%2d %.3f",7,sin(a)+s);'));assert(!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.output,' 7 1.000');assert.equal(r.variableTypes.s,'double');await p.locator('.result-flow-button').click();const view=await p.evaluate(()=>{activeStep=currentSteps.findIndex(s=>s.text.includes('数学組込'));renderStep();return flow.innerText;});assert(view.includes('sin(a)'));assert(view.includes('引数 double 0'));assert(view.includes('戻り値 double 0'));return {r,view};});
await test('5B','for and while bodies preserve execution and break',async()=>{const r=await engine(main('int i;\ndouble d=0.0;\nfor(i=0;i<3;i++){\nd=sin(i);\n}\ni=0;\nwhile(i<2){\nd=cos(i);\ni++;\n}\nprintf("%.3f",d);'));assert(!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.output,'0.540');return r;});
await test('5B','unselected branch has no tan evaluation and no renderer replay',async()=>{const r=await p.evaluate(code=>{const original=Math.tan;let count=0;/* registry invocation trace is taken from runtime metadata below */document.getElementById('codeInput').value=code;visualizeCode();return structuredClone(cVisualizerLiteResult);},main('int n=1;\ndouble d=0.0;\nif(n==1){\nd=sin(0);\n}else{\nd=tan(0);\n}\nprintf("%.3f",d);'));assert(!r.hasWarnings);assert.equal(r.output,'0.000');assert(r.steps.some(s=>s.text.includes('sin(')));assert(!r.steps.some(s=>s.text.includes('数学組込：tan')));return r;});
const typed='double wave(double v);\n'+main('double answer;\nanswer=wave(0.0);\nprintf("%.3f",answer);')+'double wave(double v){\ndouble local=sin(v);\nif(cos(v)>0.0){return cos(local);}else{return sin(local);}\n}\n';
await test('5B','Function Assist math isolated from user calls and typed FLOW',async()=>{const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),typed);assert.equal(route.route,'CONFIRM',JSON.stringify(route));assert.equal(route.catalog.calls.length,1);assert.equal(route.catalog.mathCalls.length,4);const r=await run(typed,'',true);assert(r.ok,JSON.stringify(r.diagnostics));assert.equal(r.output,'1.000');assert.equal(r.metrics.calls,1);await p.locator('.result-flow-button').click();const view=await p.evaluate(()=>{activeStep=currentSteps.findIndex(s=>s.functionEvent==='return');renderStep();return flow.innerText;});assert(view.includes('数学組込'));assert(view.includes('戻り値 double 1'));return {r,view};});
for(const code of [main('double d=sin(0);').replace('#include <math.h>\n',''),main('int sin=1;'),main('double d=0.0;\nif(0){\nd=sin(1+);\n}'),main('double d=0.0;\nif(0){\nd=sqrtf(0);\n}')])await test('5B','program preflight fail closed '+code.slice(-55),async()=>{const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),code);assert.equal(route.route,'DIAGNOSTIC',JSON.stringify(route));const r=await engine(code);assert(r.hasWarnings);assert.equal(r.variables.length,0);return {route:route.priority,diagnostics:r.diagnostics};});
await test('5B','array element read permitted only outside index grammar',async()=>{const r=await engine(main('int a[2]={0,1};\ndouble d;\nd=sin(a[0]);\nprintf("%.3f",d);'));assert(!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.output,'0.000');const bad=await engine(main('int a[2]={0,1};\nprintf("%d",a[(int)sin(0)]);'));assert(bad.hasWarnings);return {r,bad};});
await test('5B','user function actual math expressions remain rejected',async()=>{const r=await core(typed.replace('wave(0.0)','wave(sin(0))'));assert(!r.ok);assert.equal(r.metrics.calls,0);assert.equal(r.output,'');return r.diagnostics;});


const reference=JSON.parse(fs.readFileSync(path.join(__dirname,'math-reference-data.json'),'utf8'));
for(const row of reference.numeric)for(const name of ['sin','cos','tan'])await test('5C','C reference '+name+' '+row.argument,async()=>{const r=await expression(name+'(v)',{v:row.argument},{v:'double'});assert(r.syntax&&r.result.ok,JSON.stringify(r));assert.equal(r.result.type,'double');const delta=Math.abs(r.result.value-row[name]),tolerance=reference.numericTolerance*Math.max(1,Math.abs(row[name]));assert(delta<=tolerance);return {argument:row.argument,actual:r.result.value,reference:row[name],delta,tolerance};});
for(const [declaration,expr,type] of [['int v=0;','sin(v)','int'],['double v=0.5;','cos(v)','double'],['float v=0.1f;','sin(v)','float'],["char v='A';",'sin(v)','char']])await test('5C','numeric argument promotion '+type,async()=>{const r=await engine(main(declaration+'\ndouble result;\nresult='+expr+';\nprintf("%.3f",result);'));assert(!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.variableTypes.result,'double');assert(r.steps.some(s=>s.text.includes('引数 '+type)));return r;});
await test('5C','sin accepts an explicit float argument in preflight and execution',async()=>{
  const code=main('double result;\nresult=sin((float)1);\nprintf("%f",result);');
  assert.equal(await p.evaluate(code=>FunctionAssistRouting.classify(code).route,code),'NORMAL');
  const r=await engine(code);
  assert(!r.hasWarnings,JSON.stringify(r.diagnostics));
  assert.equal(r.output,'0.841471');
  const step=r.steps.find(s=>s.castConversions?.length);
  assert.equal(step.castConversions[0].targetType,'float');
  assert(step.text.includes('引数 float'));
  const evaluated=await expression('sin((float)1)');
  assert.equal(evaluated.result.mathCalls[0].argumentType,'float');
  return r;
});
for(const expr of ['sin()','sin(0,1)','cos()','tan(1,2)','sin("x")','sin(&x)','sin(*x)','sin(x=1)','sin(x++)','sin(++x)','sin((double))','sin(1+)','sin(1<2)','sin((1<2))','asin(0)','pow(1,2)','SIN(0)','Math.sin(0)','obj.sin(0)','(sin)(0)','(*sin)(0)','constructor(0)'])await test('5C','program syntax rejects '+expr,async()=>{const code=main('int x=0;\ndouble result=99.0;\nif(0){\nresult='+expr+';\n}\nprintf("WRONG");');const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),code);assert.equal(route.route,'DIAGNOSTIC',JSON.stringify(route));const r=await engine(code);assert(r.hasWarnings);assert.equal(r.variables.length,0);assert.equal(r.output,'');return {priority:route.priority,diagnostics:r.diagnostics};});
for(const body of ['double sin(double x);\n'+main('int n=1;')+'double sin(double x){return x;}','double cos;\n'+main('int n=1;'),main('int x=0,tan=1;'),'double f(double sin);\n'+main('int n=1;')+'double f(double sin){return sin;}'])await test('5C','name collision not builtin replacement '+body.slice(0,35),async()=>{const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),body);assert.equal(route.route,'DIAGNOSTIC');assert(route.catalog.diagnostics.some(d=>d.code==='MATH_NAME_COLLISION'));return route.catalog.diagnostics;});
for(const expr of ['sin(missing)','sin(1/0)','cos(1.0/0.0)','sin(1000001.0)','tan(-1000001.0)','sin('+'9'.repeat(310)+'.0)'])await test('5C','runtime refusal without target mutation '+expr.slice(0,40),async()=>{const r=await engine(main('double n=99.0;\nn='+expr+';\nprintf("WRONG");'));assert(r.hasWarnings);assert.equal(variables(r).get('n'),'99');assert.equal(r.output,'');return r.diagnostics;});
await test('5C','uninitialized math input and if runtime failure stop',async()=>{const r=await engine(main('double d;\nint n=99;\nif(sin(d)>0){\nn=0;\n}\nprintf("WRONG");'));assert(r.hasWarnings);assert.equal(variables(r).get('n'),'99');assert.equal(r.output,'');return r.diagnostics;});
for(const [label,expr,allowed] of [['nest4','sin('.repeat(4)+'0'+')'.repeat(4),true],['nest5','sin('.repeat(5)+'0'+')'.repeat(5),false],['calls16',Array(16).fill('sin(0)').join('+'),true],['calls17',Array(17).fill('sin(0)').join('+'),false],['outer33','('.repeat(33)+'sin(0)'+')'.repeat(33),false],['chars','sin('+' '.repeat(2048)+'0)',false],['tokens','sin(0)'+'+1'.repeat(130),false]])await test('5C','expression budget '+label,async()=>{const a=await expression(expr);assert.equal(a.syntax,allowed);assert.equal(a.result.ok,allowed);const code=main('double n=99.0;\nif(0){\nn='+expr+';\n}');const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),code);assert.equal(route.route,allowed?'NORMAL':'DIAGNOSTIC',JSON.stringify(route));return {syntax:a.syntax,result:a.result};});
await test('5C','program math quota stops before later output and resets for next RUN',async()=>{const expr=Array(16).fill('sin(0)').join('+'),code=main('int i;\ndouble d=99.0;\nfor(i=0;i<500;i++){\nd='+expr+';\nd='+expr+';\n}\nprintf("WRONG");');const r=await engine(code);assert(r.hasWarnings);assert.equal(r.output,'');assert(r.diagnostics.some(d=>d.message.includes('10000')));const next=await engine(main('printf("%.3f",cos(0));'));assert(!next.hasWarnings);assert.equal(next.output,'1.000');return {stop:r.diagnostics,next:next.output};});
await test('5C','function user-call quota retained independently of math',async()=>{const code='double f(double v);\n'+main('double d;\n'+Array(101).fill('d=f(0.0);').join('\n'))+'double f(double v){return cos(v);}';const r=await core(code);assert(!r.ok);assert.equal(r.metrics.calls,100);assert.equal(r.limits.calls,100);assert.equal(r.output,'');return {diagnostics:r.diagnostics,metrics:r.metrics,limits:r.limits};});
await test('5C','while condition FLOW and chain math decision records',async()=>{const r=await run(main('int i=0,n=0;\nwhile(cos(i)>0.5){\ni++;\n}\nif(sin(0)>1){\nn=1;\n}else if(cos(0)>0){\nn=2;\n}else{\nn=3;\n}\nprintf("%d %d",i,n);'));assert(!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.output,'2 2');await p.locator('.result-flow-button').click();const v=await p.evaluate(()=>{activeStep=currentSteps.findIndex(s=>s.branchDecision?.mathCalls);renderStep();return flow.innerText;});assert(v.includes('数学組込'));return {output:r.output,view:v};});


await test('5C','legal math for header executes',async()=>{
  const code=main('int i;\nfor(i=0;sin(i)<0.5;i++){\nprintf("X");\n}');
  const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),code);
  assert.equal(route.route,'NORMAL');
  const r=await engine(code);
  assert(!r.hasWarnings,JSON.stringify(r.diagnostics));
  assert.equal(r.output,'X');
  assert.equal(variables(r).get('i'),'1');
  const decisions=r.steps.filter(s=>s.loopDecision?.kind==='for').map(s=>s.loopDecision);
  assert.deepEqual(decisions.map(d=>d.result),[true,false]);
  assert.deepEqual(decisions.map(d=>d.mathCalls.map(c=>[c.name,c.argumentValue,c.resultType])),[
    [['sin',0,'double']],[['sin',1,'double']]
  ]);
  return {output:r.output,decisions};
});
for(const [label,code] of [
 ['bare statement',main('sin(0);')],
 ['quoted header',main('double d=sin(0);').replace('<math.h>','"math.h"')]
])await test('5C','closed context '+label,async()=>{const route=await p.evaluate(code=>FunctionAssistRouting.classify(code),code);assert.equal(route.route,'DIAGNOSTIC');const r=await engine(code);assert(r.hasWarnings);assert.equal(r.variables.length,0);assert.equal(r.output,'');return r.diagnostics;});
await test('5C','standalone preflight without shared syntax fails closed',async()=>{const context=vm.createContext({module:{exports:{}}});vm.runInContext(fs.readFileSync(path.join(__dirname,'function-preflight.js'),'utf8'),context);const r=context.module.exports.inspectFunctionStructure(main('double d=sin(0);'));assert(r.diagnostics.some(d=>d.code==='MATH_SYNTAX_UNAVAILABLE'));return r.diagnostics;});

function fixture(file,name){const text=fs.readFileSync(path.join(__dirname,file),'utf8'),pattern=new RegExp('\\b'+name+'=("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')'),match=pattern.exec(text);assert(match,'Missing fixed fixture '+name);const literal=match[1];if(literal[0]==='"')return JSON.parse(literal);let result='';for(let i=1;i<literal.length-1;i++){if(literal[i]!=='\\'){result+=literal[i];continue;}const c=literal[++i],esc={n:'\n',r:'\r',t:'\t',"'":"'",'"':'"','\\':'\\'};assert(Object.hasOwn(esc,c),'Unexpected literal escape '+c);result+=esc[c];}return result;}
const official={
 'EXAM-01':fixture('tests-loop-break-arrays.cjs','EXAM01'),
 'EXAM-02':fixture('tests-cast-width.cjs','ORIGINAL'),
 'EXAM-03':fixture('tests-loop-break-arrays.cjs','EXAM03'),
 'EXAM-04':fixture('tests-array-index-expressions.cjs','exam'),
 'EXAM-05':fixture('tests-typed-functions.cjs','EXAM05')
};
for(const [name,code]of Object.entries(official))await test('5D','formal fixture bytes '+name,async()=>{const sha=require('node:crypto').createHash('sha256').update(code).digest('hex'),expected=reference.formalCases.find(x=>x.case===name);assert.equal(sha,expected.sourceSha256);return {sha256:sha,reusedPublishedFixture:true};});
for(const c of reference.formalCases)await test('5D','formal C stdout '+c.case+' input '+c.input.replaceAll('\n','/'),async()=>{const r=await run(official[c.case],c.input,c.case==='EXAM-05');assert(c.case==='EXAM-05'?r.ok:!r.hasWarnings,JSON.stringify(r.diagnostics));assert.equal(r.output,c.stdout);if(c.case==='EXAM-01'){assert.deepEqual(r.arrays[0].values,[1,2,3,4,5]);assert(r.steps.some(s=>s.breakDecision));}if(c.case==='EXAM-02'){assert.equal(r.variableTypes.x,'int');assert.equal(r.variableTypes.a,'double');assert.equal(variables(r).get('x'),'105');}if(c.case==='EXAM-03'){const j=c.input==='99'?10:[11,12,16,17,25,28,29,30,31,33].indexOf(+c.input);assert.equal(variables(r).get('j'),String(j));assert(r.steps.flatMap(s=>s.arrayViews||[]).flatMap(a=>a.accesses).every(a=>a.resolvedIndex>=0&&a.resolvedIndex<10));}if(c.case==='EXAM-04'){const index=+c.input.split('\n')[0]-1;assert(r.steps.flatMap(s=>s.arrayViews||[]).flatMap(a=>a.accesses).some(a=>a.name==='start'&&a.resolvedIndex===index));}if(c.case==='EXAM-05'){assert(r.steps.some(s=>s.functionEvent==='return'&&s.returnType==='double'&&s.returnValue===25));assert(r.steps.some(s=>s.scopesAtStep.length===2));}return {stdout:r.output,variables:r.variables,types:r.variableTypes,steps:r.steps.length};});
for(const name of Object.keys(official))await test('5D','formal FLOW every snapshot reverse '+name,async()=>{const input=name==='EXAM-03'?'16':name==='EXAM-04'?'5\n1':'',r=await run(official[name],input,name==='EXAM-05'),frozen=JSON.stringify(r);await p.locator('.result-flow-button').click();const traceNext=p.locator('.trace-next');if(await traceNext.count())await traceNext.click();const frames=[];for(let i=0;i<r.steps.length;i++){const s=r.steps[i];assert.equal(await p.evaluate(()=>activeStep),i);const view=await p.evaluate(()=>({text:flow.innerText,arrays:[...flow.querySelectorAll('.lite-array-card')].map(a=>({name:a.querySelector('.lite-array-name').textContent,values:[...a.querySelectorAll('.lite-array-value')].map(x=>x.textContent)}))}));if(s.arrayViews)assert.deepEqual(view.arrays,s.arrayViews.map(a=>({name:a.name,values:a.values.map((v,j)=>a.initialized[j]?String(v):'—')})));if(name==='EXAM-02'&&s.text.includes('数学組込'))assert(view.text.includes('戻り値 double'));if(name==='EXAM-05'&&s.functionEvent==='return')assert(view.text.includes('戻り値：double'));frames.push({index:i,text:view.text});if(i<r.steps.length-1)await p.locator('#step-next').click();}for(let i=r.steps.length-1;i>0;i--)await p.locator('#step-prev').click();assert.equal(await p.evaluate(()=>JSON.stringify(functionAssistResult||cVisualizerLiteResult)),frozen);return {steps:r.steps.length,frames};});
await test('5D','instrumented original sin7 cos7 tan6 no evaluation on FLOW replay',async()=>{const context=await browser.newContext({reducedMotion:'reduce'});await context.addInitScript(()=>{window.__mathTrace=[];const sine=Math.sin,cosine=Math.cos,tangent=Math.tan;Math.sin=x=>{window.__mathTrace.push({name:'sin',argument:x});return sine(x);};Math.cos=x=>{window.__mathTrace.push({name:'cos',argument:x});return cosine(x);};Math.tan=x=>{window.__mathTrace.push({name:'tan',argument:x});return tangent(x);};});const q=await context.newPage();try{await q.goto(url);await q.evaluate(code=>{editor.setValue(code);scanfInput.value='';window.__mathTrace=[];runCode();},official['EXAM-02']);await q.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);const before=await q.evaluate(()=>({trace:structuredClone(window.__mathTrace),r:structuredClone(cVisualizerLiteResult)}));assert(!before.r.hasWarnings,JSON.stringify(before.r.diagnostics));assert.equal(before.r.output,reference.formalCases.find(x=>x.case==='EXAM-02').stdout);assert.equal(before.trace.filter(x=>x.name==='sin').length,7);assert.equal(before.trace.filter(x=>x.name==='cos').length,7);assert.equal(before.trace.filter(x=>x.name==='tan').length,6);assert(!before.trace.some(x=>x.name==='tan'&&x.argument===3.14159*90/180));assert.equal(before.trace.filter(x=>x.name==='sin').at(-1).argument,3.14159*90/180);await q.locator('.result-flow-button').click();const traceNext=q.locator('.trace-next');if(await traceNext.count())await traceNext.click();for(let i=0;i<before.r.steps.length-1;i++)await q.locator('#step-next').click();for(let i=before.r.steps.length-1;i>0;i--)await q.locator('#step-prev').click();assert.deepEqual(await q.evaluate(()=>window.__mathTrace),before.trace);
// The selected core branch evaluates cos(v) once, not once per validation pass.
await q.evaluate(code=>{editor.setValue(code);window.__mathTrace=[];runCode();},typed);assert.equal(await q.evaluate(()=>window.__mathTrace.length),0);await q.locator('.function-assist-accept').click();await q.waitForFunction(()=>!pendingRunSuccess&&!pendingInputInjection&&!resultReveal);const coreTrace=await q.evaluate(()=>window.__mathTrace);assert.deepEqual(coreTrace.map(x=>x.name),['sin','cos','cos']);return {trace:before.trace,coreTrace,stdout:before.r.output,flowReplayAddedCalls:0};}finally{await context.close();}});
await test('5D','search staged INPUT then history restore never auto RUNs',async()=>{let r=await run(official['EXAM-03']);assert(r.inputRequired);assert.equal(r.inputRequest.target,'key');await p.evaluate(()=>{scanfInput.value='16';scanfInput.dispatchEvent(new Event('input',{bubbles:true}));submitInput();});await settle();r=await p.evaluate(()=>structuredClone(cVisualizerLiteResult));assert.equal(r.output,reference.formalCases.find(x=>x.case==='EXAM-03'&&x.input==='16').stdout);await p.locator('#history-open').click();await p.locator('.history-restore').click();assert.equal(await p.evaluate(()=>finalState),null);assert.equal(await p.evaluate(()=>editor.getValue()),official['EXAM-03'].replace(/\r\n/g,'\n'));return {stdout:r.output,restoredWithoutRun:true};});
await test('5D','gengo INPUT waits at each field and reads start4',async()=>{let r=await run(official['EXAM-04']);assert(r.inputRequired);for(const input of ['5','5\n1']){await p.evaluate(input=>{scanfInput.value=input;scanfInput.dispatchEvent(new Event('input',{bubbles:true}));submitInput();},input);await settle();r=await p.evaluate(()=>structuredClone(cVisualizerLiteResult));if(input==='5')assert(r.inputRequired);}assert(!r.inputRequired&&!r.hasWarnings);assert.equal(r.output,reference.formalCases.find(x=>x.case==='EXAM-04'&&x.input==='5\n1').stdout);return r;});
for(const width of [390,900,1440])for(const name of ['EXAM-02','EXAM-03','EXAM-05'])await test('5D','formal viewport '+name+' '+width,async()=>{await p.setViewportSize({width,height:1100});const r=await run(official[name],name==='EXAM-03'?'33':'',name==='EXAM-05');assert(name==='EXAM-05'?r.ok:!r.hasWarnings);await p.locator('.result-flow-button').click();await p.evaluate(name=>{activeStep=currentSteps.findIndex(s=>name==='EXAM-02'?s.text?.includes('数学組込'):name==='EXAM-03'?s.arrayViews?.some(a=>a.accesses.length):s.functionEvent==='return');renderStep();},name);assert(await p.locator('.flow-detail').isVisible());const bounds=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(bounds.scroll<=bounds.width);await p.screenshot({path:path.join(out,'5d-'+name+'-'+width+'.png'),fullPage:true});return {stdout:r.output,bounds};});

assert.deepEqual(errors,[]);const report={gate,total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,skipped:0,rows,errors,browser:browser.version(),physicalDevice:false};fs.writeFileSync(path.join(out,'math-builtins-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({total:report.total,passed:report.passed,failed:report.failed}));process.exitCode=report.failed?1:0;
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
