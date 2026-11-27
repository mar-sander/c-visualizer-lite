'use strict';
const {main,fnMain}=require('./engine.cjs');
const manual=[];
function add(id,body,out,options={}) {
  manual.push({id,code:main(body),out,selection:[],...options});
}
function func(id,fn,body,out,options={}) {
  manual.push({id,route:'function',code:fnMain(fn,body),out,selection:[],...options});
}
const fmt=(expression,format='%d')=>'printf("'+format+'",'+expression+');';
const loop=(header,body)=>header+'{\n'+body+'\n}';
const branch=(condition,yes,no)=>'if('+condition+'){\n'+yes+'\n}'+(no===undefined?'':'else{\n'+no+'\n}');
const stop={status:'error'};
const warning={status:'warning-continued'};
const wait={status:'waiting-input'};
const sel=(...names)=>names.map(x=>'main:'+x);
add('scalar/integer','int a=-7;\n'+fmt('a'),'-7',{selection:sel('a')});
add('scalar/uninitialized','int a;\n'+fmt('4'),'4',{selection:sel('a'),final:{'main:a':'uninitialized'}});
add('scalar/zero','int a=0;\n'+fmt('a'),'0',{final:{'main:a':0}});
add('scalar/sequential-declarators','int a=3,b=a+2,c;\n'+fmt('b'),'5',{final:{'main:c':'uninitialized'}});
add('scalar/staging-failure','int a=3,b=q;\n'+fmt('8'),'8',{...warning,absent:['main:a','main:b']});
add('scalar/assign-same','int a=3;\na=3;\n'+fmt('a'),'3',{same:['main:a'],selection:sel('a')});
add('scalar/assign-was-uninitialized','int a;\na=-3;\n'+fmt('a'),'-3',{selection:sel('a'),final:{'main:a':-3}});
add('scalar/positive-int-zero','int a=-0.4;\n'+fmt('a'),'0',{final:{'main:a':0}});
add('scalar/double-negative-zero','double a=-0.0;\n'+fmt('a','%f'),'-0.000000',{final:{'main:a':{$traceNumber:'-0'}}});
add('scalar/float-exact','float f=1.25;\n'+fmt('f','%f'),'1.250000',{final:{'main:f':1.25}});
add('scalar/double-negative','double a=-5.75;\n'+fmt('a','%.2f'),'-5.75');
add('scalar/char-promote',"char c='A';\n"+fmt('c'),'65',{final:{'main:c':65}});
add('scalar/char-blank',"char c=' ';\n"+fmt('c','%c'),' ');
add('scalar/float-arithmetic','float a=1.5,b=0.25;\na=a+b;\n'+fmt('a','%.2f'),'1.75');
add('scalar/integer-div-and-mod','int a=-17/5,b=-17%5;\n'+fmt('a+b'),'-5');
add('scalar/truncate-cast','int a=(int)(-2.99);\n'+fmt('a'),'-2');
add('scalar/char-domain',"char c=128;\n"+fmt('7'),'7',{...warning,absent:['main:c']});
add('scalar/undeclared-assignment','a=2;\n'+fmt('2'),'2',{...warning,absent:['main:a']});
add('scalar/redeclared','int a=1;\nint a=2;\n'+fmt('a'),'1',warning);
add('scalar/update','int a=1;\na++;\n'+fmt('a'),'2');
add('scalar/explicit-double','double x=(double)3/2;\n'+fmt('x','%.1f'),'1.5');
add('branch/true','int x=1;\n'+branch('x>0','x=4;','x=9;')+'\n'+fmt('x'),'4',{truth:[true],selection:sel('x')});
add('branch/false','int x=0;\n'+branch('x>0','x=4;','x=9;')+'\n'+fmt('x'),'9',{truth:[false]});
add('branch/no-else','int x=0;\n'+branch('x>0','x=4;')+'\n'+fmt('x'),'0',{truth:[false]});
add('branch/nested-true','int x=2;\n'+branch('x>1',branch('x<3','x=8;','x=9;'))+'\n'+fmt('x'),'8',{truth:[true,true]});
add('branch/skip-nested','int x=0;\n'+branch('x>1',branch('x<3','x=8;','x=9;'))+'\n'+fmt('x'),'0',{truth:[false]});
add('branch/else-if-second','int x=2;\n'+branch('x==1','x=11;')+'else '+branch('x==2','x=22;','x=44;')+'\n'+fmt('x'),'22',{truth:[false,true]});
add('branch/else-if-first-skips-second','int x=1;\n'+branch('x==1','x=11;')+'else '+branch('x==2','x=22;','x=44;')+'\n'+fmt('x'),'11',{truth:[true]});
add('branch/else-if-fallback','int x=4;\n'+branch('x==1','x=11;')+'else '+branch('x==2','x=22;','x=44;')+'\n'+fmt('x'),'44',{truth:[false,false]});
add('branch/failed-evaluation','int x;\n'+branch('x>0',fmt('2'))+'\n'+fmt('7'),'7',{...warning,truth:[]});
add('branch/math-condition','double x=0.0;\n'+branch('cos(x)>0.5',fmt('2')),'2',{truth:[true]});
add('branch/cast-condition','double x=0.9;\n'+branch('(int)x<1',fmt('2')),'2',{truth:[true]});
add('loop/for-zero','int i,s=8;\n'+loop('for(i=3;i<3;i++)','s=s+1;')+'\n'+fmt('s'),'8',{rows:[0,1,0],selection:sel('i','s')});
add('loop/for-one','int i,s=8;\n'+loop('for(i=3;i<=3;i++)','s=s+1;')+'\n'+fmt('s'),'9',{rows:[1,1,0]});
add('loop/sum-1-to-5','int i,sum=0;\n'+loop('for(i=1;i<=5;i++)','sum=sum+i;')+'\n'+fmt('sum','%d\\n'),'15\n',
  {rows:[5,1,0],selection:sel('i','sum'),series:[0,1,3,6,10,15],native:true});
add('loop/descending','int i;\n'+loop('for(i=4;i>=1;i--) ',fmt('i')),'4321',{rows:[4,1,0]});
add('loop/stride','int i,s=0;\n'+loop('for(i=1;i<8;i=i+2)','s=s+i;')+'\n'+fmt('s'),'16',{rows:[4,1,0]});
add('loop/while-zero','int x=0;\n'+loop('while(x<0)','x++;')+'\n'+fmt('x'),'0',{rows:[0,1,0]});
add('loop/while-one','int x=0;\n'+loop('while(x<1)','x++;')+'\n'+fmt('x'),'1',{rows:[1,1,0]});
add('loop/while-down','int x=4;\n'+loop('while(x>0)',fmt('x')+'\nx--;'),'4321',{rows:[4,1,0]});
add('loop/for-break-first','int i;\n'+loop('for(i=0;i<9;i++)','break;')+'\n'+fmt('i'),'0',{rows:[1,0,1],selection:sel('i')});
add('loop/while-break','int i=0;\n'+loop('while(i<9)','i++;\n'+branch('i==2','break;'))+'\n'+fmt('i'),'2',{rows:[2,0,1]});
add('loop/early-return','int i;\n'+loop('for(i=0;i<3;i++)','return 0;')+'\n'+fmt('i'),'',{rows:[1,0,0]});
add('loop/inner-restarts','int i,j,s=0;\n'+loop('for(i=1;i<=3;i++)',loop('for(j=0;j<i;j++)','s=s+1;'))+'\n'+fmt('s'),
  '6',{rows:[9,4,0],visits:4});
add('loop/inner-break-outer-continues','int i,j,s=0;\n'+loop('for(i=0;i<3;i++)',loop('for(j=0;j<4;j++)','s=s+1;\n'+branch('j==1','break;')))+'\n'+fmt('s'),
  '6',{rows:[9,1,3],visits:4});
add('loop/triple','int i,j,k,s=0;\n'+loop('for(i=0;i<2;i++)',loop('for(j=0;j<3;j++)',loop('for(k=0;k<2;k++)','s=s+1;')))+'\n'+fmt('s'),
  '12',{rows:[20,9,0],visits:9});
add('array/uninitialized','int a[3];\n'+fmt('1'),'1',{final:{'main:a[2]':'uninitialized'}});
add('array/partial-init','int a[3]={5};\n'+fmt('a[2]'),'0',{final:{'main:a[0]':5,'main:a[2]':0}});
add('array/mixed','int x=2,a[3]={1},y;\n'+fmt('a[0]+x'),'3',{final:{'main:y':'uninitialized'}});
add('array/read-index','int a[3]={2,5,8};\nint i=1;\n'+fmt('a[i+1]'),'8');
add('array/write-index','int a[3]={1,2,3};\nint i=1;\na[i+1]=9;\n'+fmt('a[2]'),'9',{final:{'main:a[2]':9}});
add('array/duplicate-read','int a[2]={5,6};\nint x;\nx=a[0]+a[0];\n'+fmt('x'),'10',{access:['a:0:read','a:0:read']});
add('array/read-order-and-write','int a[2]={5,6},b[2]={8,9};\na[1]=a[0]+b[1];\n'+fmt('a[1]'),'14',
  {access:['a:0:read','b:1:read','a:1:write']});
add('array/write-same','int a[2]={5,6};\na[0]=5;\n'+fmt('a[0]'),'5',{same:['main:a[0]']});
add('array/uninitialized-read','int a[2];\n'+fmt('a[0]')+'\n'+fmt('3'),'',stop);
add('array/negative-index','int a[2]={5};\n'+fmt('a[-1]')+'\n'+fmt('3'),'',stop);
add('array/upper-index','int a[2]={5};\na[2]=4;\n'+fmt('3'),'',stop);
add('array/swap','int a[2]={1,8};\nint temp;\ntemp=a[0];\na[0]=a[1];\na[1]=temp;\n'+fmt('a[0]*10+a[1]'),'81');
add('array/while-read-write','int a[3]={2,4,6};\nint i=0;\n'+loop('while(i<3)','a[i]=a[i]+1;\ni++;')+'\n'+fmt('a[1]'),
  '5',{rows:[3,1,0],final:{'main:a[0]':3,'main:a[1]':5,'main:a[2]':7}});
add('array/minmax','int a[5]={4,-1,8,0,3};\nint i,max,min,x;\nmax=a[0];\nmin=a[0];\n'+loop('for(i=1;i<5;i++)','x=a[i];\n'+branch('x>max','max=x;')+'\n'+branch('x<min','min=x;'))+'\nprintf("%d,%d",min,max);','-1,8',{native:true});
add('array/search','int a[5]={4,1,8,8,3};\nint i,x,found=-1;\n'+loop('for(i=0;i<5;i++)','x=a[i];\n'+branch('x==8','found=i;\nbreak;'))+'\n'+fmt('found'),'2',{rows:[3,0,1]});
add('array/sort','int a[4]={5,2,8,1};\nint i,j,x,y;\n'+loop('for(i=0;i<3;i++)',loop('for(j=0;j<3-i;j++)','x=a[j];\ny=a[j+1];\n'+branch('x>y','a[j]=y;\na[j+1]=x;')))+'\n'+loop('for(i=0;i<4;i++)',fmt('a[i]')),
  '1258',{final:{'main:a[0]':1,'main:a[3]':8},native:true});
add('array/compressed','int a[9];\nint i;\n'+loop('for(i=0;i<9;i++)','a[i]=i*i;')+'\n'+fmt('a[8]'),
  '64',{rows:[9,1,0],omission:true,final:{'main:a[6]':36}});
add('stdio/output-spacing','printf(" A \\n");\nprintf("  B\\t");',' A \n  B\t');
add('stdio/printf-width','printf("%5d",-12);','  -12');
add('stdio/precision-float','printf("%.3f",2.125);','2.125');
add('stdio/two-input-identical','int a;\nscanf("%d",&a);\nscanf("%d",&a);\n'+fmt('a'),'4',
  {input:'4\n4',inputs:['4','4'],same:['main:a']});
add('stdio/first-wait','int a;\nscanf("%d",&a);\n'+fmt('a'),'',wait);
add('stdio/partial-wait','int a;\nscanf("%d",&a);\nprintf("%d:",a);\nscanf("%d",&a);','2:',
  {...wait,input:'\n 2 ',inputs:[' 2 ']});
add('stdio/bad-input','int a;\nscanf("%d",&a);\n'+fmt('a'),'',{...stop,input:'4x'});
add('stdio/char-space','char c;\nscanf("%c",&c);\n'+fmt('c','%c'),' ',{input:' ',inputs:[' ']});
add('stdio/floating-input','double t;\nscanf("%lf",&t);\n'+fmt('t','%.2f'),'-1.50',{input:'-1.5',inputs:['-1.5']});
add('math/basic','double x=cos(0.0)+sin(0.0)+tan(0.0);\n'+fmt('x','%.3f'),'1.000',{native:true});
add('math/invalid-evaluated','double x=cos(1000001.0);\n'+fmt('3'),'',stop);
add('math/skip-invalid','double x=0.0;\n'+branch('x>1.0','x=cos(1000001.0);')+'\n'+fmt('x','%.1f'),'0.0');
add('unsupported/continue','int i;\n'+loop('for(i=0;i<3;i++)','continue;')+'\n'+fmt('45'),'',stop);
add('unsupported/while-nested','int i=1;\n'+loop('while(i>0)',loop('while(i>0)','i--;'))+'\n'+fmt('i'),'',stop);
add('unsupported/invalid-program','int notmain=0;','',{code:'int notmain=0;',status:'diagnostic'});
func('function/zero','int f(void){return 9;}','int x;\nx=f();\n'+fmt('x'),'9',{frames:['f#1'],native:true});
func('function/one','int f(int x){return x*x;}','int y;\ny=f(-4);\n'+fmt('y'),'16',{frames:['f#1'],native:true});
func('function/two','int f(int x,int y){return x-y;}','int x,y=4;\nx=f(7,y);\n'+fmt('x'),'3');
func('function/four','int f(int a,int b,int c,int d){return a-b+c-d;}','int x;\nx=f(1,2,4,8);\n'+fmt('x'),'-5');
func('function/returns-branch','int f(int a,int b){if(a>b){return a;}else{return b;}}','int x;\nx=f(1,8);\n'+fmt('x'),'8',{truth:[false],native:true});
func('function/name-reuse','int f(int x){int y=x+1;return y;}','int x=5,y,z;\ny=f(x);\nz=f(y);\nprintf("%d,%d,%d",x,y,z);',
  '5,6,7',{frames:['f#1','f#2'],selection:['main:x','f#1:x','f#2:x'],native:true});
func('function/parameter-to-int','int f(int n){return n;}','int x;\nx=f(-2.9);\n'+fmt('x'),'-2');
func('function/return-to-int','int f(double n){return n;}','int x;\nx=f(-2.9);\n'+fmt('x'),'-2');
func('function/target-to-int','double f(int n){return (double)n+0.5;}','int x;\nx=f(2);\n'+fmt('x'),'2');
func('function/increasing-arguments','double f(double x,int y){return x+y;}','double r;\nr=f(1.25,4);\n'+fmt('r','%.2f'),'5.25');
func('function/math','double f(double x){return cos(x);}','double r;\nr=f(0.0);\n'+fmt('r','%.2f'),'1.00',{native:true});
func('function/error-uninitialized','int f(int x){int y;return y;}','int r;\nr=f(1);\n'+fmt('r'),'',stop);
func('function/wait','int f(int x){return x+1;}','int x,r;\nscanf("%d",&x);\nr=f(x);\n'+fmt('r'),'',wait);
func('function/input-replay','int f(int x){return x+1;}','int x,r;\nscanf("%d",&x);\nr=f(x);\n'+fmt('r'),'3',{input:'\n 2 ',inputs:[' 2 ']});
func('function/unsupported-loop','int f(int x){while(x>0){x--; }return x;}','int r;\nr=f(1);', '',stop);
func('function/unsupported-array','int f(int x){return x;}','int r,a[3];\nr=f(1);','',stop);

for(const test of manual.filter(test=>test.id.includes('math'))) {
  test.code='#include <math.h>\n'+test.code;
}

function checkExpected(test,table,assert=require('node:assert/strict')) {
  const {statements,iterations,loops,finalCells,execution,stdoutPrefix}=table;
  assert.equal(execution.state,test.status||'completed');
  assert.equal(stdoutPrefix,test.out);
  const cells=new Map(finalCells.map(v=>[v.id,v]));
  for(const [id,value] of Object.entries(test.final||{})) {
    const recorded=cells.get(id);
    if(value==='uninitialized') assert.equal(recorded?.state,'uninitialized',id);
    else assert.deepEqual(recorded?.value,value,id);
  }
  for(const id of test.absent||[]) assert.equal(cells.has(id),false,id);
  if(test.same) for(const id of test.same)
    assert(statements.some(e=>e.kind!=='declare' && e.writes?.some(w=>w.id===id&&w.before.state==='value'&&
      JSON.stringify(w.before)===JSON.stringify(w.after))),id);
  if(test.truth) assert.deepEqual(statements.filter(e=>e.kind.startsWith('branch-')).map(e=>e.decision.result??e.decision.conditionMet),test.truth);
  if(test.rows) assert.deepEqual([iterations.filter(r=>r.entered).length,iterations.filter(r=>r.end==='condition-false').length,
    iterations.filter(r=>r.end==='break').length],test.rows);
  if(test.visits!==undefined) assert.equal(loops.length,test.visits);
  if(test.inputs) assert.deepEqual(statements.filter(x=>x.kind==='scanf').map(x=>x.input.rawInput),test.inputs);
  if(test.access) assert(statements.some(x=>JSON.stringify(x.accesses?.map(a=>[a.name,a.index,a.mode].join(':')))===JSON.stringify(test.access)));
  if(test.omission) assert(statements.some(e=>e.flow.state==='omitted-from-flow'));
  if(test.frames) assert.deepEqual([...new Set(statements.map(e=>e.frame))].filter(f=>f!=='main'),test.frames);
  if(test.selection?.includes('f#1:x') && test.frames?.length===2) {
    const call=statements.find(e=>e.kind==='arguments');
    assert.equal(call.before['f#1:x'].state,'out-of-scope');
    assert.equal(call.after['f#1:x'].value,5);
    assert.equal(call.after['f#2:x'].state,'out-of-scope');
  }
  if(test.series) {
    const key='main:sum';
    const bodies=iterations.filter(r=>r.entered);
    assert.deepEqual(bodies.map(r=>r.bodyBefore[key].value),test.series.slice(0,-1));
    assert.deepEqual(bodies.map(r=>r.bodyAfter[key].value),test.series.slice(1));
    assert.deepEqual(bodies.map(r=>r.updateAfter['main:i'].value),bodies.map(r=>r.iteration+1));
    assert.equal(iterations.at(-1).conditionAt[key].value,test.series.at(-1));
    assert.equal(iterations.at(-1).bodyAfter.state,'not-evaluated');
  }
  if(test.afterSeries) assert.deepEqual(iterations.filter(r=>r.entered).map(r=>r.bodyAfter['main:s'].value),test.afterSeries);
  if(test.breakAt!==undefined) {
    assert.equal(iterations.length,test.breakAt+1);
    assert.equal(iterations.at(-1).end,'break');
    assert.equal(iterations.at(-1).updateSeq,null);
  }
  if(test.rowShape) assert.deepEqual(iterations.map(r=>[r.condition,r.entered,r.iteration,r.end,Boolean(r.updateSeq)]),test.rowShape);
}
module.exports={manual,checkExpected,fmt,loop,branch,sel};
