'use strict';
// Formal regression entry: default verify-suite URL/URL/evidence-directory interface.
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {createEngine,main,fnMain}=require('./function-qa-tests/engine.cjs');
const {checks,captureChecks,demandAt,assertBudget}=require('./function-qa-tests/oracle.cjs');
const {originals}=require('./function-qa-tests/research-cases.cjs');
const {assert,count}=checks();
const root=process.env.FUNC_QA_SOURCE||__dirname;
const referenceRoot=process.env.FUNC_QA_REFERENCE||root;
const out=process.argv[4]||process.argv[2];
if(!out) throw Error('Supply an evidence directory');
const product=createEngine(root,{probe:true}), reference=createEngine(referenceRoot);
const rows=[], localEngines=new Map(), seenBoundaries=new Set();
let deduplicatedBoundaries=0;
function engine(limits){
  const key=JSON.stringify(limits);
  if(!localEngines.has(key)) localEngines.set(key,createEngine(root,{limits,probe:true}));
  return localEngines.get(key);
}
function test(id,group,check){
  try {rows.push({id,group,pass:true,detail:check()});}
  catch(error){rows.push({id,group,pass:false,error:error.stack});}
}
const first=event=>s=>s.functionEvent===event;
const target=(event,name)=>s=>s.functionEvent===event&&s.target===name;
const greeting='printf("P  \\n");\n';
const knownFunction='int f(int p){int local=p;\nlocal=local+2;\nreturn local;}';
const knownBody='int x=7,y=0;\ny=f(x);\nprintf("%d",y);';
const body=(statements,extra='')=>main(greeting+statements+'\n'+extra);
const functionBody=(fn,statements)=>fnMain(fn,greeting+statements);
const focused=[
  ['main-declare-uninitialized',body('int x;\nx=4;'),target('declare','x'),'P  \n'],
  ['main-declare-initialized',body('double v=1.25;\nprintf("%.2f",v);'),target('declare','v'),'P  \n1.25'],
  ['main-multiple-middle',body('int x=2,y=x+1,z=y+1;\nprintf("%d",z);'),target('declare','y'),'P  \n4'],
  ['main-multiple-last',body('int a,b=2,c=b+1;\nprintf("%d",c);'),target('declare','c'),'P  \n3'],
  ['main-assignment',body('int x=8;\nx=3;\nprintf("%d",x);'),target('assign','x'),'P  \n3'],
  ['main-same-assignment',body('int x=8;\nx=8;\nprintf("%d",x);'),target('assign','x'),'P  \n8'],
  ['main-negative-zero',body('double d=1.0;\nd=-0.0;\nprintf("%.1f",d);'),target('assign','d'),'P  \n-0.0'],
  ['main-type-conversion',body('int x;\nx=-3.75;\nprintf("%d",x);'),target('assign','x'),'P  \n-3'],
  ['scanf-first-storage',body('int x;\nscanf("%d",&x);\nprintf("%d",x);'),first('scanf'),'P  \n9','\r\n  \r\n 9 '],
  ['scanf-overwrite',body('int x=6;\nscanf("%d",&x);\nprintf("%d",x);'),first('scanf'),'P  \n4',' 4'],
  ['scanf-same',body('int x=-5;\nscanf("%d",&x);\nprintf("%d",x);'),first('scanf'),'P  \n-5','-5'],
  ['scanf-second',body('int x;\nscanf("%d",&x);\nprintf("%d",x);\nscanf("%d",&x);\nprintf("%d",x);'),
    s=>s.functionEvent==='scanf'&&s.scanfInput.rawInput===' 8','P  \n48','4\n\n 8'],
  ['input-wait-first',body('int x;\nscanf("%d",&x);\nprintf("WRONG");'),first('input-wait'),'P  \n',' \n  ','waiting-input'],
  ['input-wait-second',body('int x,y;\nscanf("%d",&x);\nscanf("%d",&y);\nprintf("WRONG");'),first('input-wait'),'P  \n','7\n \n ','waiting-input'],
  ['printf-unicode',body('int n=4;\nprintf("距離😀 %d\\t ",n);'),s=>s.printfOutput?.text.includes('距離'),'P  \n距離😀 4\t '],
  ['printf-empty',body('int n=4;\nprintf("");'),s=>s.printfOutput?.text==='','P  \n'],
  ['call-attempt',functionBody(knownFunction,knownBody),first('call'),'P  \n9'],
  ['arguments-one',functionBody(knownFunction,knownBody),first('arguments'),'P  \n9'],
  ['arguments-four',functionBody('double f(int a,double b,int c,double d){return a+b+c+d;}',
    'double x=0.0;\nx=f(1,2.25,3,4.5);\nprintf("%.2f",x);'),first('arguments'),'P  \n10.75'],
  ['arguments-zero',functionBody('int f(void){return 4;}','int x=0;\nx=f();\nprintf("%d",x);'),first('arguments'),'P  \n4'],
  ['callee-declare',functionBody(knownFunction,knownBody),target('declare','local'),'P  \n9'],
  ['callee-declare-partial',functionBody('int f(int p){int local=p, second=local+2, third;return second;}',knownBody),
    target('declare','second'),'P  \n9'],
  ['callee-assign',functionBody(knownFunction,knownBody),target('assign','local'),'P  \n9'],
  ['branch-true',functionBody('int f(int x){if(x>0){return 5;}else{return 6;}}',knownBody),first('branch-decision'),'P  \n5'],
  ['branch-false',functionBody('int f(int x){if(x<0){return 5;}else{return 6;}}',knownBody),first('branch-decision'),'P  \n6'],
  ['callee-return',functionBody(knownFunction,knownBody),first('return'),'P  \n9'],
  ['return-conversion',functionBody('int f(double x){return x;}','int y;\ny=f(-4.75);\nprintf("%d",y);'),first('return'),'P  \n-4'],
  ['return-assignment',functionBody(knownFunction,knownBody),first('return-assign'),'P  \n9'],
  ['return-assignment-converts',functionBody('double f(int x){return (double)x+0.75;}','int y=0;\ny=f(3);\nprintf("%d",y);'),
    first('return-assign'),'P  \n3'],
  ['main-return',body('int x=6;\nprintf("%d",x);'),first('program-end'),'P  \n6']
];
for(const [id,code,find,output,input='',status='completed'] of focused){
  const tape=reference.run(code,input).result;
  const index=tape.steps.findIndex(find);
  test(id+'/unlimited','hand',()=>{
    assert(index>=0,id+' reference event');
    assert.equal(tape.status,status);
    assert.equal(tape.output,output);
    const result=product.run(code,input);
    assert.deepEqual(result.result,tape);
    captureChecks(assert,result,input);
  });
  if(index<0) continue;
  for(const [resource,required] of Object.entries(demandAt(tape.steps,index))) for(const shift of [-1,0,1]){
    if(required+shift<1) continue;
    const limits={[resource]:required+shift};
    const key=JSON.stringify([code,input,limits]);
    if(seenBoundaries.has(key)){deduplicatedBoundaries++;continue;}
    seenBoundaries.add(key);
    test(id+'/'+resource+'/'+shift,'commit-boundary',()=>{
      assertBudget(assert,engine(limits).run(code,input),tape,limits,input);
    });
  }
}

for(const {id,code} of originals) test(id,'original-reproduction',()=>{
  const reply=product.run(code),r=reply.result;
  captureChecks(assert,reply);
  if(id==='call-limit'){
    assert.equal(r.metrics.calls,100);
    assert.equal(r.diagnostics[0].code,'CALL_LIMIT');
    assert.equal(r.variables[0].value,100);
  }else if(id==='input-wait-function-route'){
    assert.equal(r.status,'waiting-input');
    assert.deepEqual(r.inputRequest,{kind:'scanf',lineNo:5,specifier:'%d',target:'x',expectedType:'int',ordinal:1});
  }else{
    assert.equal(r.status,'safety-stop');
    assert.equal(r.diagnostics[0].code,'RECORD_LIMIT');
    assert.equal(r.diagnostics[0].phase,'runtime');
    if(id.startsWith('snapshot')){
      assert.equal(r.diagnostics[0].lineNo,331);
      assert.deepEqual(r.variables[0],{name:'v0',key:'main:v0',type:'int',initialized:true,value:326,display:'326'});
      assert.equal(r.steps.filter(s=>s.functionEvent==='assign').length,326);
      assert.equal(r.metrics.snapshotCells,50112);
      assert.equal(r.metrics.calls,0);
    }else{
      assert.equal(r.diagnostics[0].lineNo,68);
      const expected=(' '.repeat(63)+'0').repeat(16*62);
      assert.equal(r.output.length,63488);
      assert.equal(r.output,expected);
      assert.deepEqual(r.variables[0],{name:'x',key:'main:x',type:'int',initialized:true,value:1,display:'1'});
      assert.equal(r.steps.filter(s=>s.functionEvent==='printf').length,62);
      assert.equal(r.steps.filter(s=>s.functionEvent==='program-end').length,0);
    }
  }
  return {status:r.status,metrics:r.metrics,stdoutLength:r.output.length,sha256:createHash('sha256').update(r.output).digest('hex')};
});

for(const shift of [-1,0,1]) test('actual/snapshot-cells/'+shift,'actual-budget',()=>{
  const code=main('int '+Array.from({length:125},(_,i)=>'v'+i+'='+i).join(',')+';\n'+
    'v0=v0+1;\n'.repeat(337+shift),{end:false});
  const reply=product.run(code),r=reply.result;
  captureChecks(assert,reply);
  assert.equal(r.status,shift===1?'safety-stop':'completed');
  assert.equal(r.variables[0].value,337+Math.min(shift,0));
  assert.equal(r.metrics.snapshotCells,50000+125*shift);
  if(shift===1) assert.equal(r.diagnostics[0].code,'RECORD_LIMIT');
});
for(const shift of [-1,0,1]) test('actual/output-snapshot/'+shift,'actual-budget',()=>{
  const code=main('int n=0;\nprintf("'+('a'.repeat(50000))+'");\n'+'n=n+1;\n'.repeat(39+shift),{end:false});
  const reply=product.run(code),r=reply.result;
  captureChecks(assert,reply);
  assert.equal(r.status,shift===1?'safety-stop':'completed');
  assert.equal(r.variables[0].value,39+Math.min(shift,0));
  assert.equal(r.output,'a'.repeat(50000));
  assert.equal(r.metrics.outputSnapshotCharacters,2000000+50000*shift);
  if(shift===1) assert.equal(r.diagnostics[0].code,'RECORD_LIMIT');
});
for(const shift of [-1,0,1]) test('actual/output-characters/'+shift,'actual-budget',()=>{
  const line='printf("'+('%64d'.repeat(256))+'",'+Array(256).fill(0).join(',')+');\n';
  const tail='printf("'+('%64d'.repeat(255))+'%'+(64+Math.min(shift,0))+'d",'+Array(256).fill(0).join(',')+');';
  const code=main(line.repeat(3)+tail+(shift===1?'\nprintf("!");':''));
  const reply=product.run(code),r=reply.result;
  captureChecks(assert,reply);
  assert.equal(r.output.length,65536+Math.min(shift,0));
  assert.equal(r.status,shift===1?'safety-stop':'completed');
  if(shift===1) assert.equal(r.diagnostics[0].code,'OUTPUT_LIMIT');
});
for(const shift of [-1,0,1]) test('actual/step-slot/'+shift,'actual-budget',()=>{
  // 99 calls × 50 STEP (4 call boundary + 46 assignments) → 4,950. A declaration adds one.
  const callee='int f(int p){'+('p=p+1;\n'.repeat(46))+'return p;}';
  const code=fnMain(callee,'int x=0;\n'+'x=f(x);\n'.repeat(99)+'x=x+1;\n'.repeat(48+shift),{end:false});
  const reply=product.run(code),r=reply.result;
  captureChecks(assert,reply);
  assert.equal(r.status,shift===1?'safety-stop':'completed');
  assert.equal(r.steps.length,4999+shift);
  assert.equal(r.variables[0].value,99*46+48+Math.min(shift,0));
  if(shift===1) assert.equal(r.diagnostics[0].code,'RECORD_LIMIT');
});

const negatives=[
  ['expression-value',body('int x=7;\nx=9/0;\nprintf("WRONG");'),'EXPRESSION_VALUE','runtime','error','P  \n'],
  ['scanf-integer',body('int x;\nscanf("%d",&x);\nprintf("WRONG");'),'SCANF_INTEGER','runtime','error','P  \n','z'],
  ['scanf-value',body('int x;\nscanf("%d",&x);\nprintf("WRONG");'),'SCANF_VALUE','runtime','error','P  \n','9007199254740992'],
  ['scanf-type',body('double x=1.5;\nscanf("%d",&x);\nprintf("WRONG");'),'SCANF_TYPE','runtime','error','P  \n','8'],
  ['printf-value',body('int x;\nprintf("%d",x);\nprintf("WRONG");'),'PRINTF_VALUE','runtime','error','P  \n'],
  ['target-range',functionBody('double f(void){return 9007199254740992.0;}','int y=7;\ny=f();\nprintf("WRONG");'),
    'VALUE_RANGE','runtime','error','P  \n'],
  ['return-range',functionBody('int f(double x){return x;}','int y=7;\ny=f(9007199254740992.0);\nprintf("WRONG");'),
    'RETURN_VALUE','runtime','error','P  \n'],
  ['missing-call',body('int x;\nx=missing(1);\nprintf("WRONG");'),'UNKNOWN_FUNCTION_CALL','preflight','error',''],
  ['input-admission',main('int x;\nscanf("%d",&x);'),'INPUT_LIMIT','validation','safety-stop','',' '.repeat(60001)],
  ['source-admission',' '.repeat(60001),'SOURCE_LIMIT','validation','safety-stop',''],
  ['frame-limit',main('int '+Array.from({length:129},(_,i)=>'n'+i).join(',')+';'),'VARIABLE_LIMIT','runtime','safety-stop','']
];
for(const [id,code,codeName,phase,status,stdout,input=''] of negatives) test('diagnostic/'+id,'hand',()=>{
  const truth=reference.run(code,input).result, reply=product.run(code,input),r=reply.result;
  assert.equal(r.status,status);
  assert.equal(r.output,stdout);
  assert.deepEqual(r.diagnostics,truth.diagnostics);
  assert.equal(r.diagnostics[0].phase,phase);
  assert.equal(r.diagnostics[0].code,codeName);
  captureChecks(assert,reply,input);
  if(id!=='target-range'){
    assert.deepEqual(r,truth);
  }else{
    assert.equal(r.steps.at(-1).scopeId,'f#1');
    assert.equal(r.variables[0].value,7);
    assert.equal(r.steps.at(-2).functionEvent,'return');
    assert.equal(r.steps.filter(s=>s.functionEvent==='return-assign').length,0);
  }
});
test('single-body/main-branch-without-braces','hand',()=>{
  const source=body('if(1)return 0;');
  const reply=product.run(source,''), result=reply.result;
  const expected=product.run(body('if(1){return 0;}'),'').result;
  assert.equal(result.status,'completed');
  assert.equal(result.output,'P  \n');
  assert.equal(result.output,expected.output);
  assert.deepEqual(result.diagnostics,[]);
  const line=source.split('\n').findIndex(text=>text.includes('if(1)return 0;'))+1;
  assert.equal(result.steps.find(step=>step.functionEvent==='program-end').lineNo,line);
  captureChecks(assert,reply,'');
});
for(const [id,code,needle] of [
  ['after-declare',body('int x=5;\nint y=321;\nprintf("WRONG");'),321],
  ['after-assign',body('int x=5;\nx=321;\nprintf("WRONG");'),321],
  ['after-scanf',body('int x=5;\nscanf("%d",&x);\nprintf("WRONG");'),321],
  ['after-return-assignment',functionBody('double f(void){return 321.75;}','int y=7;\ny=f();\nprintf("WRONG");'),321]
]) test('fault/'+id,'exceptions',()=>{
  const setup=`const originalDisplay = displayScalarValue;
    displayScalarValue = (value,type) => {
      if(Object.is(value,${needle}) && ${id==='after-return-assignment' ? 'type==="int"' : 'true'})
        throw Error('isolated formatter fault');
      return originalDisplay(value,type);
    };`;
  const faulty=createEngine(root,{setup,probe:true});
  const input=id==='after-scanf'?'321':'';
  const reply=faulty.run(code,input),r=reply.result;
  captureChecks(assert,reply,input);
  assert.equal(r.status,'error');
  assert.equal(r.diagnostics[0].code,'CORE_INTERNAL_ERROR');
  assert.equal(r.output,'P  \n');
});
test('fault/printf-snapshot','exceptions',()=>{
  const setup=`const displayBeforeFault=displayScalarValue;
    let selectedDisplays=0;
    displayScalarValue=(value,type)=>{
      if(value===5 && type==='int' && ++selectedDisplays===2) throw Error('isolated stdout snapshot fault');
      return displayBeforeFault(value,type);
    };`;
  const code=body('int x=5;\nprintf("NEW");\nprintf("WRONG");');
  const reply=createEngine(root,{probe:true,setup}).run(code);
  captureChecks(assert,reply);
  assert.equal(reply.result.status,'error');
  assert.equal(reply.result.diagnostics[0].code,'CORE_INTERNAL_ERROR');
  assert.equal(reply.result.output,'P  \n');
});
test('call/attempt-counter-at-refused-call','commit-boundary',()=>{
  const code=functionBody(knownFunction,knownBody);
  const reply=engine({steps:4}).run(code);
  captureChecks(assert,reply);
  assert.equal(reply.result.metrics.calls,1);
  assert.equal(reply.result.metrics.statementsExecuted,3);
  assert.equal(reply.result.steps.filter(first('call')).length,0);
  assert.equal(reply.result.variables.find(v=>v.name==='y').value,0);
});
test('copy/terminal-snapshots-independent','hand',()=>{
  const e=engine({steps:6});
  const code=functionBody(knownFunction,knownBody);
  const {result:r}=e.run(code);
  const previous=structuredClone(r.steps.at(-2));
  r.variables[0].value=901;
  r.steps.at(-1).scopesAtStep[0].variables[0].value=899;
  assert.deepEqual(r.steps.at(-2),previous);
  assert.notEqual(e.run(code).result.variables[0].value,901);
});
const passed=rows.filter(row=>row.pass).length;
const report={total:rows.length,passed,failed:rows.length-passed,skipped:0,deduplicatedBoundaries,assertions:count(),engineVersion:process.version,rows};
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'function-committed-state.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({total:report.total,passed,failed:report.failed,assertions:count(),
  failedTitles:rows.filter(r=>!r.pass).map(({id,error})=>[id,error.split('\n').slice(0,7).join(' ')])}));
if(report.failed) process.exitCode=1;
