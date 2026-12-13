'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {createEngine,main,fnMain} = require('./trace-tests/engine.cjs');
const {reciprocal} = require('./tests-do1-fixtures.js');
const normalTrace = require('./trace-recorder.js');
const traceCore = require('./trace-core.js');
const functionTrace = require('./function-trace.js');
const notebook = require('./trace-ui-model.js');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const out = process.argv[4] || process.cwd();
const url = process.argv[2];
const rows = [];
const identity = {runId:1,revision:0,codeGeneration:0,inputGeneration:0};
const engine = createEngine(__dirname);
const branch = main('int mode,n;\nscanf("%d",&mode);\nif(mode==1){\nscanf("%d",&n);\nprintf("%d\\n",n);\n}else{\nprintf("SKIP\\n");\n}');
const sumInput = main('int i,n,sum=0;\nfor(i=1;i<=3;i++){\nscanf("%d",&n);\nsum=sum+n;\n}\nprintf("%d\\n",sum);');
const nested = main('int i=1,j,sum=0;\ndo{\nj=1;\ndo{\nsum=sum+i*j;\nj++;\n}while(j<=3);\ni++;\n}while(i<=2);\nprintf("%d\\n",sum);');
const math = '#include <math.h>\n'+main('double x;\nx=sin((float)1);\nprintf("%f\\n",x);');
const division = main('int a=3,b=2;\nfloat x,y;\nx=(float)a/b;\ny=(float)(a/b);\nprintf("%f\\n",x);\nprintf("%f\\n",y);');
const sumTo = fnMain('int sum_to(int n){\nint i=1,sum=0;\ndo{\nsum=sum+i;\ni++;\n}while(i<=n);\nreturn sum;\n}',
  'int result;\nresult=sum_to(5);\nprintf("%d\\n",result);');
const readValue = fnMain('float read_value(void){\nint n;\ndo{\nscanf("%d",&n);\n}while(n==0);\nreturn (float)n/2;\n}',
  'float result;\nresult=read_value();\nprintf("%f\\n",result);');
const reciprocalOutput = 'n を入力：'.repeat(3)+'4 の逆数は0.250000\n';
const average = main('int a,b,c,sum;\nfloat mean;\nprintf("P");\nscanf("%d %d %d",&a,&b,&c);\nsum=a+b+c;\nmean=(float)sum/3;\nprintf("%d %f",sum,mean);');
const roots = '#include <math.h>\n'+main([
  'float a,b,c,d;', 'scanf("%f%f%f",&a,&b,&c);', 'd=b*b-4*a*c;',
  'if(d>0){', 'printf("%f %f",(-b+sqrt(d))/(2*a),(-b-sqrt(d))/(2*a));',
  '}else if(d==0){', 'printf("%f",-b/(2*a));', '}else{', 'printf("imag");', '}'
].join('\n'));
const paired = main('int i,a,b,s=0;\nfor(i=0;i<2;i++){\nif(i>=0){\nscanf("%d%d",&a,&b);\ns=s+a+b;\n}\n}\nprintf("%d",s);');
const readPair = fnMain('double pair(void){\nint x;\ndouble y;\nscanf("%d %lf",&x,&y);\nreturn x+y;\n}',
  'double r;\nr=pair();\nprintf("%.2f",r);');
const arrayInput=main('int i,a[5],sum=0;\nfor(i=0;i<5;i++){\nscanf("%d",&a[i]);\nsum=sum+a[i];\nprintf("%d ",sum);\n}\nprintf("%.2f",(float)sum/5);');
const mixedInput=main('int i=0,a[2];\nscanf("%d%d %d",&i,&a[i],&a[(i+1)]);\nprintf("%d %d %d",i,a[0],a[1]);');
const fixtures = [
  ['array-input',arrayInput,'1\n2\n3\n4\n6','1 3 6 10 16 3.20'],
  ['mixed-input',mixedInput,'1\n7\n8','1 7 8'],
  ['average',average,'2\n4\n5','P11 3.666667'],
  ['distinct',roots,'1\n-3\n2','2.000000 1.000000'],
  ['repeated',roots,'1\n2\n1','-1.000000'],
  ['imaginary',roots,'1\n0\n1','imag'],
  ['pairs',paired,'1\n2\n3\n4','10'],
  ['subroutine',readPair,'5\n1.25','6.25','function'],
  ['01',reciprocal,'0\n0\n4',reciprocalOutput],
  ['02',branch,'1\n12','12\n'],
  ['02 skip',branch,'2','SKIP\n'],
  ['03',sumInput,'2\n3\n4','9\n'],
  ['04',nested,'','18\n'],
  ['05',math,'','0.841471\n'],
  ['06',division,'','1.500000\n1.000000\n'],
  ['07',sumTo,'','15\n','function'],
  ['08',readValue,'0\n3','1.500000\n','function']
];
const list = values => Array.from(values);
async function test(name,check){
  try{await check();rows.push({name,pass:true});}
  catch(error){rows.push({name,pass:false,error:error.stack});}
}
function run(code,input='',route='normal',options={},executor=engine){
  const recorder=route==='function'?functionTrace:normalTrace;
  const observer=recorder.create(identity,route==='normal'?{...traceCore.LIMITS,...options}:options);
  const capture=executor.run({code,input,route},observer,route==='function'?recorder:null);
  const log=route==='function'?recorder.finish(observer,capture.result):capture.log;
  assert(log,'TRACE validation rejected observed execution');
  return {result:capture.result,log};
}
function loopRows(log,columns=[]){
  return (log.route==='function'?functionTrace:traceCore).project(log,{table:'loops',columns}).rows;
}

async function checks(){
  for(const [id,code,input,output,route='normal'] of fixtures) await test('TEST '+id+' output and trace',()=>{
    assert.equal(engine.classify(code).route,route==='normal'?'NORMAL':'CONFIRM');
    const {result,log}=run(code,input,route);
    assert.equal(result.hasWarnings ?? !result.ok,false,JSON.stringify(result.diagnostics));
    assert.equal(result.output,output);
    assert.equal(log.execution.state ?? log.execution.status,'completed');
    if(id==='01') assert.deepEqual(loopRows(log).map(row=>row.condition),[true,true,false]);
    if(id==='04'){
      const entries=log.events.filter(e=>e.kind==='loop-enter').map(e=>e.loop);
      assert.deepEqual(entries.map(e=>[e.parent,e.parentIteration]),[[null,null],[1,1],[1,2]]);
      assert.equal(new Set(entries.map(e=>e.id)).size,3);
    }
    if(id==='06'){
      const casts=result.steps.filter(step=>step.castConversions?.length).flatMap(step=>step.castConversions);
      assert.deepEqual(list(casts.map(c=>c.sourceValue)),[3,1]);
    }
  });
  for(const [code,inputs,route] of [
    [arrayInput,['','1','1\n2','1\n2\n3','1\n2\n3\n4','1\n2\n3\n4\n6'],'normal'],
    [mixedInput,['','1','1\n7','1\n7\n8'],'normal'],
    [average,['','2','2\n4','2\n4\n5'],'normal'],
    [paired,['','1','1\n2','1\n2\n3','1\n2\n3\n4'],'normal'],
    [readPair,['','5','5\n1.25'],'function'],
    [reciprocal,['','0','0\n0','0\n0\n4'],'normal'],
    [branch,['','1','1\n12'],'normal'],[sumInput,['','2','2\n3','2\n3\n4'],'normal'],
    [readValue,['','0','0\n3'],'function']]){
    await test('progressive input ordinal and committed prefix '+inputs.at(-1)+' '+route,()=>{
      const results=inputs.map(input=>run(code,input,route));
      const complete=results.at(-1).log.events;
      for(const [index,{result,log}] of results.slice(0,-1).entries()){
        assert.equal(result.inputRequest.ordinal,index+1);
        assert.equal(log.execution.state ?? log.execution.status,'waiting-input');
        const count=log.events.findIndex(event=>event.kind==='input-wait');
        assert(count>=0);
        assert.deepEqual(log.events.slice(0,count),complete.slice(0,count));
        assert.equal(log.events.filter(event=>event.kind==='scanf').length,index);
      }
    });
  }
  await test('multi scanf validates every destination before the first write',()=>{
    for(const args of ['&a,&missing','&a,&d','&a','&a,&a,&a','&a,a']){
      const code=main('int a=9;\ndouble d;\nscanf("%d%d",'+args+');\nprintf("WRONG");');
      const {result,log}=run(code,'1\n2');
      assert(result.hasWarnings);
      assert.equal(new Map(result.variables).get('a'),'9');
      assert.equal(result.output,'');
      assert(!log.events.some(e=>e.kind==='scanf'));
    }
    const bad=run(readPair.replace('%d %lf','%d %f'),'1\n2','function');
    assert.equal(bad.result.diagnostics[0].code,'SCANF_TYPE');
    assert(!bad.log.events.some(e=>e.kind==='scanf'));
  });
  await test('multi scanf keeps the valid prefix on bad data, skips blanks and leaves surplus',()=>{
    const partial=run(average,'2\n \nBAD\n5');
    assert(partial.result.hasWarnings);
    assert.equal(partial.result.output,'P');
    assert.deepEqual(partial.log.events.filter(e=>e.kind==='scanf').map(e=>e.input.target),['a']);
    const done=run(average,'2\n \n4\n5\nunused');
    assert.equal(done.result.output,'P11 3.666667');
    assert.deepEqual(done.log.events.filter(e=>e.kind==='scanf').map(e=>e.input.lineIndex),[0,2,3]);
    assert(run(average,'2 4 5').result.hasWarnings);
    const bad=run(readPair,'5\nbad','function');
    assert.equal(bad.result.status,'error');
    assert.equal(bad.log.events.filter(e=>e.kind==='scanf').length,1);
  });
  await test('numeric trailing spaces do not wait for or consume another row',()=>{
    const code=main('int n;\nfloat x;\ndouble y;\nscanf("%d%f  ",&n,&x);\nprintf("%d",n);\nscanf("%lf ",&y);\nprintf(" %.2f",x+y);');
    const plain=code.replace('%f  "','%f"').replace('%lf "','%lf"');
    for(const [input,target] of [['','n'],['6','x'],['6\n2.5','y'],['6\n2.5\n1.25',null]]){
      const {result,log}=run(code,input);
      assert.equal(result.inputRequest?.target??null,target);
      assert.equal(result.output,target==='y'?'6':target?'':'6 3.75');
      assert.deepEqual(log.events,run(plain,input).log.events);
    }
    assert(run(code,'6\nBAD').result.hasWarnings);
    for(const spaces of [126,127]){
      const single=main('int n;\nscanf("%d'+' '.repeat(spaces)+'",&n);\nprintf("%d",n*(n+1)/2);');
      const {result}=run(single,'6');
      assert.equal(result.hasWarnings,spaces===127);
      assert.equal(result.output,spaces===126?'21':'');
    }
    const pair=readPair.replace('%d %lf','%d %lf ');
    assert.equal(run(pair,'5','function').result.inputRequest.target,'y');
    assert.equal(run(pair,'5\n1.25','function').result.output,'6.25');
    assert(run(main('char c;\nscanf("%c ",&c);'),'A').result.hasWarnings);
  });
  await test('multi scanf rejects unsupported grammar and enforces bounds',()=>{
    const code=(format,args)=>main('int a;\nscanf("'+format+'",'+args+');');
    for(const format of ['%d\t', '%d\\t','%d　',' %d%d','%d,%d','%*d%d','%c%d','%d%c','%d%u']){
      assert(run(code(format,format.split('%').length===3?'&a,&a':'&a'),'1\n2').result.hasWarnings);
    }
    for(const count of [16,17]){
      const {result,log}=run(code('%d'.repeat(count),Array(count).fill('&a').join(',')),Array(count).fill('1').join('\n'));
      assert.equal(result.hasWarnings,count>16);
      assert.equal(log.events.filter(e=>e.kind==='scanf').length,count>16?0:16);
    }
    for(const spaces of [124,125]){
      const {result}=run(code('%d'+' '.repeat(spaces)+'%d','&a,&a'),'1\n2');
      assert.equal(result.hasWarnings,spaces>124);
      if(spaces===124) assert.equal(new Map(result.variables).get('a'),'2');
    }
  });
  await test('multi scanf preserves the last committed step on budget exhaustion',()=>{
    const short=createEngine(__dirname,{limits:{steps:3}});
    const code=main('int a=9,b=8;\nscanf("%d%d",&a,&b);');
    const {result}=run(code,'2\n4','normal',{},short);
    assert.equal(result.executionStop.stopKind,'recording-budget');
    assert.equal(new Map(result.variables).get('a'),'2');
    assert.equal(new Map(result.variables).get('b'),'8');
    assert.equal(result.steps.filter(s=>s.scanfInput).length,1);
  });
  await test('array scanf commits one write per conversion and separate accumulation reads',()=>{
    const data=[1,2,3,4,6];
    for(let n=0;n<=data.length;n++){
      const {result,log}=run(arrayInput,data.slice(0,n).join('\n'));
      assert.equal(result.inputRequest?.target,n===5?undefined:'a['+n+']');
      assert.deepEqual(list(result.arrays[0].values),data.map((v,i)=>i<n?v:null));
      const events=log.events.flatMap(e=>e.accesses||[]);
      assert.equal(events.length,2*n);
      for(const [i,a] of events.entries()){
        assert.equal(a.mode,i%2?'read':'write');
        assert.equal(a.index,Math.floor(i/2));
        assert.equal(a.value,data[a.index]);
      }
      const steps=list(result.steps.filter(s=>s.scanfInput));
      assert.equal(steps.length,n);
      for(const [i,s] of steps.entries()){
        const v=s.arrayViews[0];
        assert.deepEqual(list(v.values),data.map((x,k)=>k<=i?x:null));
        assert.equal(v.accesses[0].previousInitialized,false);
        assert.equal(v.accesses[0].mode,'write');
        assert.equal(s.scanfInput.target,'a['+i+']');
      }
    }
  });
  await test('array scanf freezes addresses before input, preserves repeated cell history',()=>{
    const wait=run(mixedInput,'1');
    assert.equal(wait.result.inputRequest.target,'a[0]');
    const repeat=main('int a[1];\nscanf("%d%d%d",&a[0],&a[0],&a[0]);');
    const {result,log}=run(repeat,'4\n4\n-2');
    const writes=log.events.filter(e=>e.kind==='scanf');
    assert.equal(writes.length,3);
    assert.equal(writes[1].delta,undefined);
    assert.deepEqual(writes.map(e=>e.accesses[0].before.value),[undefined,4,4]);
    assert.equal(result.arrays[0].values[0],-2);
    const bad=run(repeat,'4\nbad');
    assert(bad.result.hasWarnings);
    assert.equal(bad.result.arrays[0].values[0],4);
    assert.equal(bad.log.events.filter(e=>e.input).length,1);
  });
  await test('array scanf rejects bad destinations before any wait or write',()=>{
    for(const arg of ['&a[-1]','&a[2]','&a[k]','&a[f]','&a[1/0]','&a[i++]','&a[i=0]','&a[a[0]]','&i[0]','&missing[0]','a','&a','&a[0]+1']){
      const code=main('int i=0,k,a[2];\nfloat f=1;\nscanf("%d%d",&i,'+arg+');\nprintf("WRONG");');
      for(const input of ['','1\n2']){
        const {result,log}=run(code,input);
        assert(result.hasWarnings,arg);
        assert(!result.inputRequest);
        assert.equal(new Map(result.variables).get('i'),'0');
        assert.equal(result.output,'');
        assert(!log.events.some(e=>e.input||e.request));
      }
    }
    for(const fmt of ['%f','%lf','%c']){
      const {result}=run(main('int a[1];\nscanf("'+fmt+'",&a[0]);'));
      assert(result.hasWarnings && !result.inputRequest);
    }
  });
  await test('array scanf rollback and TRACE target/access validation',()=>{
    const code=main('int a[2];\nscanf("%d%d",&a[0],&a[1]);');
    const short=createEngine(__dirname,{limits:{steps:2}});
    const stopped=run(code,'7\n9','normal',{},short);
    assert.equal(stopped.result.executionStop.stopKind,'recording-budget');
    assert.deepEqual(list(stopped.result.arrays[0].values),[7,null]);
    assert.equal(stopped.log.events.filter(e=>e.input).length,1);
    const {log}=run(code,'7');
    const json=JSON.stringify(log);
    traceCore.parse(json);
    for(const change of [
      e=>{e.input.target='a[1]';},e=>{e.accesses[0].index=1;},e=>{e.accesses[0].mode='read';},
      e=>{delete e.accesses;},e=>{e.accesses.push(e.accesses[0]);}
    ]){
      const doc=JSON.parse(json);
      change(doc.events.find(e=>e.input));
      assert.throws(()=>traceCore.parse(JSON.stringify(doc)),/Invalid TRACE/);
    }
    assert.throws(()=>traceCore.parse(json.replace('"target":"a[1]"','"target":"a[2]"')),/input request/);
  });
  await test('standalone postfix array updates record one read and one write at the same index',()=>{
    const code=main('int i,a[3]={0};\nfor(i=0;i<5;i++){\nif(i<2){\na[0]++;\n}else if(i<4){\na[1]++;\n}else{\na[2]++;\n}\n}\na[(i-4)]--;\nprintf("%d %d %d",a[0],a[1],a[2]);');
    const {result,log}=run(code);
    assert.equal(result.output,'2 1 1');
    const updates=log.events.filter(e=>e.kind==='array-write');
    assert.deepEqual(updates.map(e=>e.writes[0].index),[0,0,1,1,2,1]);
    for(const event of updates){
      const [read,write]=event.accesses;
      assert.equal(event.accesses.length,2);
      assert.equal(event.writes.length,1);
      assert.equal(read.mode,'read');
      assert.equal(write.mode,'write');
      assert.equal(read.index,write.index);
      assert.equal(write.before.value,read.value);
      assert.equal(write.value,read.value+(event===updates.at(-1)?-1:1));
      const step=result.steps.find(s=>s.step===event.originalStep);
      const change=step.arrayViews[0].accesses[0];
      assert.equal(change.previousValue,read.value);
      assert.equal(change.value,write.value);
      assert.equal(step.lineNo,event.line);
    }
  });
  await test('array postfix errors and recording stops leave the cell untouched',()=>{
    for(const [decl,statement] of [
      ['int a[1];','a[0]++;'],['int a[1]={0};','a[1]--;'],['int a[1]={0};','a[-1]++;'],
      ['int a[1]={9007199254740991};','a[0]++;'],['int a[1]={-9007199254740991};','a[0]--;'],
      ['int a[1]={0};','++a[0];'],['int a[1]={0};','a[i++]++;'],['int a[1]={0};','i=a[0]++;']
    ]){
      const {result,log}=run(main(decl+'\nint i=0;\n'+statement+'\nprintf("X");'));
      assert(result.hasWarnings,statement);
      assert.equal(result.output,'');
      assert.equal(new Map(result.variables).get('i'),'0');
      assert.equal(result.arrays[0].values[0],decl.includes('=')?Number(decl.match(/\{(-?\d+)\}/)[1]):null);
      assert(!log.events.some(e=>e.kind==='array-write'));
    }
    const short=createEngine(__dirname,{limits:{steps:1}});
    const {result,log}=run(main('int a[1]={4};\na[0]--;'),'','normal',{},short);
    assert.equal(result.executionStop.stopKind,'recording-budget');
    assert.equal(result.arrays[0].values[0],4);
    assert(!log.events.some(e=>e.kind==='array-write'));
  });
  await test('float arrays round on storage, preserve the element type and record snapshots',()=>{
    const code=main('float a[5]={0.1f,16777217,-.5F,-0.0},x=2;\nint i=1;\nfloat y=a[i-1];\ndouble z=a[2]*x;\na[i]=a[0]+0.2;\na[2]=16777217;\nprintf("%.2f %.1f %.1f %.1f %f",y,z,a[1],a[2],a[4]);');
    const {result,log}=run(code);
    assert(!result.hasWarnings,JSON.stringify(result.diagnostics));
    assert.equal(result.output,'0.10 -1.0 0.3 16777216.0 0.000000');
    assert.equal(result.arrays[0].type,'float');
    assert.deepEqual(list(result.arrays[0].values),[Math.fround(.1),Math.fround(.3),16777216,-0,0]);
    assert.equal(result.steps[0].arrayViews[0].values[1],16777216);
    const writes=log.events.filter(e=>e.kind==='array-write');
    assert.deepEqual(writes[0].accesses.map(a=>a.mode),['read','write']);
    assert.equal(writes[0].writes[0].before.value,16777216);
    assert.equal(writes[0].writes[0].after.value,Math.fround(.3));
    assert.equal(writes[0].writes[0].type,'float');
    assert(traceCore.parse(JSON.stringify(log)));
    const bad=JSON.parse(JSON.stringify(log));
    bad.events.find(e=>e.kind==='array-declare').writes.at(-1).type='int';
    assert.throws(()=>traceCore.parse(JSON.stringify(bad)),/Invalid TRACE/);
  });
  await test('float array indexing with parallel int data and mixed arithmetic',()=>{
    const {result,log}=run(main('float a[4]={1.5,4,2.5,1.5};\nint r[4]={1,4,3,1},i,j;\nfor(i=1;i<=4;i++){\nfor(j=0;j<4;j++){\nif(r[j]==i){\nprintf("%d %.1f ",j+1,a[j]);\n}\n}\n}'));
    assert.equal(result.output,'1 1.5 4 1.5 3 2.5 2 4.0 ');
    assert.deepEqual(log.events.flatMap(e=>e.accesses||[]).filter(a=>a.name==='a').map(a=>a.index),[0,3,2,1]);
    const mixed=run(main('float a[2]={1.25,2.5};\nint b[2]={3,5};\nfloat sum=0;\nint i;\nfor(i=0;i<2;i++){\nsum=sum+b[i]*a[i];\n}\nprintf("%.2f %d",sum,10+(int)sum);'));
    assert.equal(mixed.result.output,'16.25 26');
    const zero=run(main('float a[100];\na[99]=-0.0f;\na[0]=a[99];\nprintf("%f",a[0]);'));
    assert(Object.is(zero.result.arrays[0].values[0],-0));
    assert(traceCore.parse(JSON.stringify(zero.log)));
  });
  await test('float array errors reject illegal destinations, invalid literals and out-of-range stores',()=>{
    const big='9'.repeat(40)+'.0';
    for(const statement of ['a[0]++;','a[0]--;','scanf("%d",&a[0]);','scanf("%f",&a[0]);',
      'a[1]=2;','a[-1]=3;','a[0]='+big+';','a[0]=a[1];']){
      const {result,log}=run(main('float a[1]={1.25};\n'+statement+'\nprintf("X");'),'8');
      assert(result.hasWarnings&&!result.inputRequired,statement);
      assert.equal(result.output,'');
      assert.equal(result.arrays[0].values[0],1.25);
      assert(!log.events.some(e=>e.kind==='array-write'||e.kind==='scanf'));
    }
    for(const decl of ['a[101]','a[0]','a[1]={1,2}','a[1]={1+2}','a[1]={'+big+'}','a[1]={1},b[1]={x}']){
      const {result}=run(main('float '+decl+';'));
      assert(result.hasWarnings,decl);
      assert.equal(result.arrays.length,0);
    }
    const uninit=run(main('float a[1];\nprintf("%f",a[0]);'));
    assert(uninit.result.hasWarnings);
    assert.equal(uninit.result.arrays[0].initialized[0],false);
    const short=createEngine(__dirname,{limits:{steps:1}});
    const {result,log}=run(main('float a[1]={0.25};\na[0]=1.25;'),'','normal',{},short);
    assert.equal(result.executionStop.stopKind,'recording-budget');
    assert.equal(result.arrays[0].values[0],.25);
    assert(!log.events.some(e=>e.kind==='array-write'));
  });
  await test('logical precedence, scalar truth, unary negation and value contexts',()=>{
    const cases=[
      ['1 || 0 && 0',1],['(1 || 0) && 0',0],['1 && 2+3*4==14',1],
      ['!2==0 && !(1>2)',1],['0==2<3 || 0',0],['0!=2<3 && 1',1],
      ['!0 + 3*(0 || -0.25f)',4],['!!2.0 && !-0.0',1],["'!' != 0 && !0",1],
      ['0 && 9/0 || 2 && 3',1],['1 || (0 && 1/0) || 1/0',1],
      ['(int)(0 || 2.5) + (0 && 1/0)',1]
    ];
    for(const [expression,expected] of cases){
      const {result,log}=run(main('int n='+expression+';\nprintf("%d %d",n,'+expression+');'));
      assert.equal(result.output,expected+' '+expected,expression+JSON.stringify(result.diagnostics));
      assert.equal(log.execution.state,'completed');
    }
  });
  await test('logical operands skip all runtime operations and observer entries',()=>{
    const code='#include <math.h>\n'+main('int i=0,a[2]={3,4};\nint u;\nwhile(i<2 && a[i]>0){\ni++;\n}\nif(0 && u){\nprintf("X");\n}else if(a[0] || (int)sqrt(-1)){\nprintf("Y");\n}\nfor(i=0;i<2 && a[i];i++){\nprintf("%d",i);\n}');
    const {result,log}=run(code);
    assert.equal(result.output,'Y01',JSON.stringify(result.diagnostics));
    const conditions=log.events.filter(e=>e.decision);
    assert.deepEqual(conditions.map(e=>list(e.accesses||[]).map(a=>a.index)),[[0],[1],[],[],[0],[0],[1],[]]);
    assert.deepEqual(conditions.flatMap(e=>e.decision.shortCircuit||[]),['&&','&&','||','&&']);
    assert(!conditions.some(e=>e.decision.math || e.decision.cast));
    assert.equal(result.steps.filter(s=>s.text.includes('短絡評価')).length,4);
    assert(traceCore.parse(JSON.stringify(log)));
    const bad=JSON.parse(JSON.stringify(log));
    bad.events.find(e=>e.decision?.shortCircuit).decision.shortCircuit=['&'];
    assert.throws(()=>traceCore.parse(JSON.stringify(bad)),/Invalid TRACE/);
  });
  await test('logical syntax is checked before evaluation and required right operands can fail',()=>{
    for(const expr of ['0 && (2+)','1 || a[i++]','1 || x=1','0 && ++i','1 || 2 & 3','1 | 0','1 & & 1','0 && foo(1)','1 || ('+'!'.repeat(40)+'1)']){
      const {result,log}=run(main('int i=9,a[1]={0};\nfor(i=0;'+expr+';i++){\nbreak;\n}'));
      assert(result.hasWarnings,expr);
      assert.equal(new Map(result.variables).get('i'),'9',expr);
      assert(!log.events.some(e=>e.kind==='loop-condition'));
    }
    for(const expr of ['1 && 1/0','0 || a[1]','1 && u','0 || (1 && 2%0)']){
      const {result,log}=run(main('int u,a[1]={1};\nif('+expr+'){\nprintf("X");\n}\nprintf("Y");'));
      assert(result.hasWarnings,expr);
      assert.equal(result.output,'');
      assert.equal(log.execution.state,'error');
      assert(!log.events.some(e=>e.kind==='branch-condition'));
    }
  });
  await test('logical do-while input replay, range ends and input budget',()=>{
    const code=main('int n,i,x,c[5]={0};\nscanf("%d",&n);\nfor(i=0;i<n;i++){\ndo{\nscanf("%d",&x);\n}while(x<0 || x>100);\nif(x<=20){\nc[0]++;\n}else if(x<=40){\nc[1]++;\n}else if(x<=60){\nc[2]++;\n}else if(x<=80){\nc[3]++;\n}else{\nc[4]++;\n}\n}\nprintf("%d%d%d%d%d",c[0],c[1],c[2],c[3],c[4]);');
    const data=[10,-1,0,20,21,40,41,60,61,80,81,101,100];
    for(let n=0;n<=data.length;n++){
      const {result,log}=run(code,data.slice(0,n).join('\n'));
      assert.equal(log.events.filter(e=>e.kind==='scanf').length,n);
      assert.equal(log.events.filter(e=>e.kind==='array-write').length,data.slice(1,n).filter(x=>x>=0&&x<=100).length);
      if(n<data.length) assert.equal(result.inputRequest.ordinal,n+1);
      else assert.equal(result.output,'22222');
    }
    const tooLong=run(code,'1\n'+'0'.repeat(60000));
    assert.equal(tooLong.result.executionStop.resource,'inputCharacters');
    assert(!tooLong.result.inputRequest);
  });
  await test('for condition reads the current array bound including the last NO',()=>{
    const {result,log}=run(main('int i,j,a[3]={1,0,2};\nfor(i=0;i<3;i++){\nfor(j=0;j<a[i];j++){\nprintf("◆");\n}\nprintf("\\n");\n}'));
    assert.equal(result.output,'◆\n\n◆◆\n');
    assert(!result.hasWarnings);
    const checks=log.events.filter(e=>e.kind==='loop-condition'&&e.accesses);
    assert.deepEqual(checks.map(e=>e.decision.result),[true,false,false,true,true,false]);
    assert.deepEqual(checks.map(e=>e.accesses[0].index),[0,0,1,2,2,2]);
    for(const e of checks){
      assert.equal(e.accesses.length,1);
      assert.equal(e.accesses[0].mode,'read');
      assert(!e.writes);
      const step=result.steps.find(s=>s.step===e.originalStep);
      const reads=step.arrayViews[0].accesses;
      assert.equal(reads.length,1);
      assert.equal(reads[0].value,e.accesses[0].value);
      assert.equal(step.loopDecision.result,e.decision.result);
    }
  });
  await test('for reads updated bounds and expression indices without spurious writes',()=>{
    const {result,log}=run(main('int i,k=0,a[2]={0,4};\nfor(i=0;i<a[k+1];i++){\na[1]=1;\n}\nprintf("%d",i);'));
    assert.equal(result.output,'1');
    assert.deepEqual(log.events.flatMap(e=>e.accesses||[]).map(a=>[a.mode,a.index,a.value]),
      [['read',1,4],['write',1,1],['read',1,1]]);
  });
  await test('for invalid array conditions stop without synthetic NO',()=>{
    for(const expr of ['a[0]','a[-1]','a[1]','a[k]','a[1/0]']){
      const {result,log}=run(main('int i,k,a[1];\nfor(i=0;i<'+expr+';i++){\nprintf("X");\n}\nprintf("Y");'));
      assert.equal(result.executionStop.stopKind,'runtime-error');
      assert.equal(result.output,'');
      assert(result.hasWarnings);
      assert.equal(log.execution.state,'error');
      assert(!log.events.some(e=>e.kind==='loop-condition'));
      assert(!result.steps.some(s=>s.loopDecision));
    }
  });
  await test('for array bound retains the iteration limit',()=>{
    for(const n of [500,501]){
      const {result,log}=run(main('int i,a[1]={'+n+'};\nfor(i=0;i<a[0];i++){\n}\nprintf("%d",i);'));
      assert.equal(result.hasWarnings,n>500);
      assert.equal(result.output,n===500?'500':'');
      assert.equal(log.events.filter(e=>e.kind==='loop-condition').length,501);
    }
  });
  await test('mixed normal loops, arrays and innermost break',()=>{
    const code=main('int i=0,j=0,a[2]={5,9},s=0;\nif(1){\ndo{\nfor(j=0;j<2;j++){\ns=s+a[(int)(0.5+j)];\nbreak;\n}\nwhile(j<1){\nj++;\n}\ni++;\n}while(i<2);\n}\nprintf("%d",s);');
    const {result,log}=run(code);
    assert.equal(result.output,'10',JSON.stringify(result.diagnostics));
    assert.equal(log.events.filter(e=>e.kind==='break').length,2);
    assert.equal(log.events.filter(e=>e.kind==='loop-enter').length,5);
    assert.equal(notebook.create(log,code).visits.length,5);
  });
  await test('do-while break has a row without a condition result',()=>{
    const code=main('int n=0;\ndo{\nn++;\nif(n==2){\nbreak;\n}\n}while(1);');
    const {log}=run(code);
    const observed=loopRows(log,['main:n']);
    assert.deepEqual(observed.map(row=>row.condition),[true,null]);
    assert.equal(observed[1].bodyAfter['main:n'].value,2);
    assert.equal(observed[1].conditionAt.state,'not-evaluated');
    const model=notebook.create(log,code);
    assert.equal(model.page(model.roots[0]).rows.length,2);
  });
  await test('Function Assist mixed nested scopes and post-test observations',()=>{
    const code=fnMain('int demo(void){\nint i=0,j=0,s=0;\ndo{\nfor(j=0;j<2;j++){\ns=s+1;\n}\nwhile(j<3){\nj++;\n}\ni++;\n}while(i<2);\nreturn s;\n}', 'int n;\nn=demo();\nprintf("%d",n);');
    const {result,log}=run(code,'','function');
    assert.equal(result.output,'4',JSON.stringify(result.diagnostics));
    const groups=log.events.filter(event=>event.kind==='loop-enter');
    assert.equal(groups.length,5);
    assert(new Set(groups.slice(1).map(event=>event.loop.parent)).has(groups[0].loop.visitId));
    assert.equal(loopRows(log).filter(row=>row.source.kind==='while' && row.end==='body-end').length,2);
  });
  await test('cast arguments, rounding, return and scoped float destination',()=>{
    const code=fnMain('float convert(double n){\nreturn (float)n;\n}',
      'float result;\nresult=convert((float)(double)16777217);\nprintf("%f",result);');
    const {result,log}=run(code,'','function');
    assert(result.ok,JSON.stringify(result.diagnostics));
    assert.equal(result.output,'16777216.000000');
    assert.equal(log.events.find(e=>e.kind==='call').call.bindings[0].source[0],'float');
  });
  await test('failed casts leave previous value and prevent subsequent execution',()=>{
    for(const expr of ['(int)9007199254740992.0','(float)(1.0/0.0)','(double)','(long)2']){
      const {result}=run(main('int n=7;\nn='+expr+';\nprintf("UNREACHED");'));
      assert(result.hasWarnings);
      assert.equal(result.output,'');
      assert.equal(new Map(result.variables).get('n'),'7');
    }
  });
  await test('nested scanf faults propagate without loop completion',()=>{
    const normal=main('int n=0;\nfor(n=0;n<2;n++){\ndo{\nscanf("%d",&n);\n}while(0);\n}\nprintf("UNREACHED");');
    const a=run(normal,'bad');
    assert.equal(a.result.executionStop.stopKind,'input-error');
    assert.equal(a.result.output,'');
    assert.equal(a.log.events.filter(e=>e.kind==='body-end').length,0);
    const b=run(readValue,'0\nbad','function');
    assert.equal(b.result.status,'error');
    assert.equal(b.result.diagnostics[0].functionName,'read_value');
    assert(b.result.diagnostics[0].callLineNo);
    assert(!b.result.steps.some(s=>s.functionEvent==='return-assign'));
  });
  await test('iteration, execution-record and trace caps are enforced under replay',()=>{
    const zeros=Array(499).fill('0').join('\n');
    assert.equal(run(reciprocal,zeros).result.inputRequest.ordinal,500);
    const a=run(reciprocal,zeros+'\n0\n4');
    assert.equal(a.result.executionStop.stopKind,'safety-limit');
    assert.equal(a.log.events.filter(e=>e.kind==='scanf').length,500);
    const b=run(sumInput,'2\n3\n4','normal',{events:8});
    assert.equal(b.log.coverage.reason,'event-cap');
    assert.equal(b.result.output,'9\n');
    const short = createEngine(__dirname,{limits:{steps:20},coreLimits:{steps:16}});
    const c=run(reciprocal,'0\n0\n0\n0\n4','normal',{},short);
    assert.equal(c.result.executionStop.stopKind,'recording-budget');
    const d=run(readValue,'0\n0\n0\n0\n3','function',{events:8},short);
    assert.equal(d.result.status,'safety-stop');
    assert.equal(d.log.coverage.reason,'event-cap');
  });
  const cc=spawnSync('gcc',['--version'],{encoding:'utf8'});
  if(cc.status!==0){
    rows.push({name:'Native reference compiler',skip:true,reason:'gcc unavailable'});
  }else for(const [id,code,input,output] of fixtures){
    await test('gcc defined C reference '+id,()=>{
      const prefix=path.join(out,'native-'+id.replace(' ','-'));
      fs.writeFileSync(prefix+'.c',code);
      const compiled=spawnSync('gcc',['-std=c17',prefix+'.c','-lm','-o',prefix],{encoding:'utf8'});
      assert.equal(compiled.status,0,compiled.stderr);
      const reference=spawnSync(prefix,{input:input+'\n',encoding:'utf8',timeout:3000});
      assert.equal(reference.status,0,reference.stderr);
      assert.equal(reference.stdout,output);
    });
  }
  if(!url) return;
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  try{
    for(const device of [
      {viewport:{width:1366,height:900}},
      {viewport:{width:393,height:873},isMobile:true,hasTouch:true,deviceScaleFactor:2.75}
    ]) await test('HTTP RUN, INPUT, STEP and TRACE at '+device.viewport.width,async()=>{
      const context=await browser.newContext({...device,reducedMotion:'reduce'});
      try{
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(url);
        await page.evaluate(code=>document.querySelector('.CodeMirror').CodeMirror.setValue(code),readValue);
        await page.locator('#visualize').click();
        await page.locator('.function-assist-accept').click({timeout:5000});
        const waiting=page.locator('.function-input-waiting .waiting-state');
        await waiting.waitFor({timeout:5000});
        const send=async text=>{
          await page.locator('#scanfInput').fill(text);
          await page.locator('#input-submit').click();
        };
        await send('0');
        await page.waitForFunction(()=>document.querySelector('.function-input-waiting .waiting-state')?.textContent.includes('2個目'));
        await send('0\n3');
        await page.locator('.result-flow-button').waitFor({timeout:8000});
        assert.equal(await page.locator('.result-value .input-notation').count(),2);
        await page.locator('.result-flow-button').click();
        await page.locator('.trace-disclosure').filter({hasText:'read_value'}).click({timeout:8000});
        await page.locator('.trace-visit tbody tr').last().waitFor({timeout:8000});
        assert.deepEqual(await page.locator('.trace-visit tbody tr').evaluateAll(rs=>rs.map(row=>row.dataset.result)),['yes','no']);
        const content=await page.locator('.trace-visit').innerText();
        assert(content.includes('DO-WHILE') && content.includes('後判定時'));
        await page.evaluate(()=>{
          activeStep=currentSteps.findIndex(step=>step.functionEvent==='return');
          renderStep();
        });
        assert((await page.locator('.function-assist-step').innerText()).includes('明示変換'));
        assert.deepEqual(errors,[]);
      }finally{await context.close();}
    });
  }finally{await browser.close();}
}
checks().catch(error=>rows.push({name:'Runner',pass:false,error:error.stack})).finally(()=>{
  const skipped=rows.filter(row=>row.skip).length;
  const total=rows.length-skipped;
  const passed=rows.filter(row=>row.pass).length;
  const failed=total-passed;
  fs.writeFileSync(path.join(out,'L-DO2-integration.json'),JSON.stringify({total,passed,failed,skipped,rows},null,2)+'\n');
  process.exitCode=failed?1:0;
});
