'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createEngine,main,fnMain}=require('../trace-tests/engine.cjs');
const {createEngine:createFunctionEngine}=require('../function-qa-tests/engine.cjs');
const core=require('../trace-core.js'),record=require('../trace-recorder.js');
const [baseline,dest]=process.argv.slice(2);
if(!dest) throw Error('Usage: node manual.cjs BASE EVIDENCE');
const root=path.resolve(__dirname,'..');
const engine=createEngine(root),base=createEngine(baseline);
const identity={runId:1,revision:0,codeGeneration:0,inputGeneration:0};
const tests=[];
const test=(group,id,code,fn,input='')=>tests.push({group,id,code,input,fn});
const inside=(h,b)=>h+'{\n'+b+'\n}';
const projected=(log,id)=>core.project(log,{columns:['main:'+id]}).rows.at(-1).after['main:'+id].value;
function observed(test,limits){
  const {result,log}=engine.run(test,record.create(identity,limits));
  assert.deepEqual(structuredClone(result),structuredClone(base.run(test).result));
  assert(log&&core.isRecord(log),'missing valid TRACE');
  return {result,log};
}
for(const kind of ['for','while','for-array']){
  for(const n of [0,1,6,7,499,500,501]){
    for(const action of ['normal','break','error']){
      const array=kind==='for-array',column=array?'a[0]':'s';
      const head=kind==='while'?'while(i<'+n+')':'for(i=0;i<'+n+';i++)';
      const trip=action==='break'?inside('if(i==2)','break;')+'\n':action==='error'?'x=7/(i-2);\n':'';
      const body=trip+column+'='+column+'+i;'+(kind==='while'?'\ni++;':'');
      const code=main('int i=0,s=0,x=0;\n'+(array?'int a[2]={0,1};\n':'')+inside(head,body)+'\nprintf("%d",'+column+');');
      const stop=n>2&&action!=='normal',actual=stop?2:Math.min(n,500),sum=actual*(actual-1)/2||0;
      const stopped=action==='error'&&stop||!stop&&n>500;
      test('control',kind+'/'+n+'/'+action,code,fixture=>{
        const {result,log}=observed(fixture);
        assert.equal(log.coverage.complete,true);
        assert.equal(result.output,stopped?'':String(sum));
        assert.equal(projected(log,column),sum);
        assert.equal(projected(log,'i'),actual);
        const table=core.project(log,{table:'loops',columns:['main:'+column]}).rows;
        assert.equal(table.length,actual+1);
        assert.equal(table.at(-1).end,stop?action==='break'?'break':'runtime-error':n>500?'safety-limit':'condition-false');
        if(stop&&action==='break'){
          assert.equal(table.at(-1).updateAfter.state,'not-evaluated');
          assert.equal(table.at(-1).bodyAfter['main:'+column].value,sum);
        }
        if(n>=7&&!stop) assert(log.flow.some(link=>link.omission));
      });
    }
  }
}
const scanners=[
  ['int-plus','int','%d','\n +33 \t','\n BAD',33],
  ['int-min-safe','int','%d','-9007199254740991','-9007199254740992',-9007199254740991],
  ['int-canonical-zero','int','%d','-0','--0',0],
  ['int-bare-cr','int','%d','+5\r','2e0',5],
  ['char-space','char','%c',' ','  ',32],
  ['char-tab','char','%c','\t','日本',9],
  ['char-edge','char','%c','\x7f','\x80',127],
  ['char-bare-cr','char','%c','\r','\\r',13],
  ['float-rounded','float','%f','\r\n +0.1 ','0x1',Math.fround(0.1)],
  ['float-negative-zero','float','%f','-.0','-..0',-0],
  ['double-negative-zero','double','%lf',' \t-0 ','--2',-0],
  ['double-point','double','%lf','-2.','2e+1',-2]
];
for(const [id,type,fmt,valid,invalid,value] of scanners){
  const code=main(type+' x;\nprintf("  A\\t日本 😀\\n");\nscanf("'+fmt+'",&x);\nprintf("  Z\\t");');
  for(const [mode,input] of [['valid',valid],['invalid',invalid],['waiting','']]){
    test('input',id+'/'+mode,code,fixture=>{
      const {result,log}=observed(fixture);
      const prefix='  A\t日本 😀\n';
      assert.equal(result.output,prefix+(mode==='valid'?'  Z\t':''));
      assert.equal(log.execution.state,{valid:'completed',invalid:'error',waiting:'waiting-input'}[mode]);
      if(mode!=='valid'){
        assert.equal(log.events.some(e=>e.kind==='scanf'),false);
        return;
      }
      const e=log.events.find(e=>e.kind==='scanf');
      const line=input.replace(/\r\n/g,'\n').split('\n').at(-1);
      assert.equal(e.input.raw,line);
      assert.equal(e.input.ordinal,1);
      assert.equal(e.input.lineIndex,input.includes('\n')?1:0);
      const stored=projected(log,'x');
      assert(Object.is(stored?.$traceNumber==='-0'?-0:stored,value));
      assert.deepEqual(core.parse(JSON.stringify(log)),log);
    },input);
  }
}
const boundaryCases=[
  ['multi','int a=1,b=2;\nprintf("%d",b);',e=>e.writes?.[0].name==='b'],
  ['same-write','int a=1;\na=a;',e=>e.kind==='assign'],
  ['array','int a[2];\na[1]=4;',e=>e.kind==='array-write'],
  ['printf','int a=1;\nprintf("AB  ");\nprintf("%d",a);',e=>e.stdout==='AB  '],
  ['scanf','int a;\nprintf("A ");\nscanf("%d",&a);',e=>e.kind==='scanf','4'],
  ['input-wait','int a;\nprintf("A ");\nscanf("%d",&a);',e=>e.kind==='input-wait'],
  ['branch','int a=1;\nif(a){\na=2;\n}',e=>e.kind==='branch-condition'],
  ['for-init','int i;\nfor(i=0;i<2;i++){\nprintf("%d",i);\n}',e=>e.kind==='for-init'],
  ['for-update','int i;\nfor(i=0;i<2;i++){\nprintf("%d",i);\n}',e=>e.kind==='for-update'],
  ['while-condition','int i=0;\nwhile(i<2){\ni++;\n}',e=>e.kind==='loop-condition'],
  ['program-end','int i=1;\nprintf("%d",i);',e=>e.kind==='program-end']
];
for(const [id,body,match,input=''] of boundaryCases){
  const code=main(body),fixture={code,input};
  const full=observed(fixture).log,target=full.events.find(match);
  assert(target?.originalStep,id);
  for(const shift of [-1,0,1]){
    const steps=target.originalStep+shift;
    test('engine-budget',id+'/'+shift,code,fixture=>{
      const normalLimits={steps};
      const limited=createEngine(root,{limits:normalLimits});
      const old=createEngine(baseline,{limits:normalLimits});
      const {result,log}=limited.run(fixture,record.create(identity));
      assert.deepEqual(structuredClone(result),structuredClone(old.run(fixture).result));
      assert(log&&core.isRecord(log));
      const events=log.events.filter(e=>e.originalStep).map(e=>e.originalStep);
      const expected=full.events.filter(e=>e.originalStep&&e.originalStep<=steps).map(e=>e.originalStep);
      assert.deepEqual(events,expected);
      assert.equal(log.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),result.output);
      assert.equal(log.events.some(match),shift>=0);
      assert.equal(log.coverage.complete,true);
    },input);
  }
}
const executionProbe=fs.mkdtempSync(path.join(os.tmpdir(),'qa1-func-tick-'));
try{
  const files=['safe-math-builtins.js','script.js','function-preflight.js','function-execution-core.js','function-assist-routing.js'];
  for(const f of files)fs.copyFileSync(path.join(root,f),path.join(executionProbe,f));
  const destFile=path.join(executionProbe,'function-execution-core.js');
  const original=fs.readFileSync(destFile,'utf8');
  const anchor='++statementsExecuted > limits.steps';
  assert.equal(original.split(anchor).length,2);
  fs.writeFileSync(destFile,original.replace(anchor,'++statementsExecuted > 3'));
  const injected=createFunctionEngine(executionProbe,{probe:true});
  const code=fnMain('int f(int a){return a;}','int x=0;\nx=1;\nprintf("%d",x);\nx=f(x);');
  test('injected','function-execution-limit-isolated',code,fixture=>{
    assert.equal(createFunctionEngine(root).run(fixture.code).result.status,'completed');
    const {result,probe}=injected.run(fixture.code);
    assert.equal(result.diagnostics[0].code,'EXECUTION_LIMIT');
    assert.equal(result.status,'safety-stop');
    assert.equal(probe.statementsExecuted,4);
    assert.equal(probe.callCount,0);
    assert.equal(probe.active,'main');
    assert.equal(result.variables[0].value,1);
    assert.equal(result.output,'1');
    assert.equal(result.steps.at(-1).functionEvent,'safety-stop');
  });
}finally{fs.rmSync(executionProbe,{recursive:true,force:true});}
const rows=tests.map(({group,id,code,input,fn})=>{
  try{fn({code,input});return {group,id,status:'PASS',source:code,input};}
  catch(error){return {group,id,code,input,status:'FAIL',diagnostic:error.message};}
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(s=>[s,rows.filter(r=>r.status===s).length]));
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,'manual.json'),JSON.stringify({counts,rows},null,2)+'\n');
console.log(JSON.stringify({counts,firstFailures:rows.filter(r=>r.status==='FAIL').slice(0,12)},null,2));
if(counts.FAIL)process.exitCode=1;
