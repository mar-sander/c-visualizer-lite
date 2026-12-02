'use strict';
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync}=require('node:fs');
const path=require('node:path');
const {engines,api,normal,main,program}=require('../unified-trace-tests/support.cjs');
const {create,canShow,text,sameCapture,conditionText}=require('../trace-ui-model.js');
const {createEngine}=require('../trace-tests/engine.cjs');
const whilePrograms=require('./fixtures/while-programs.cjs');
const {tokenize}=createEngine(path.resolve(__dirname,'..'));
const demos=require('./fixtures/programs.cjs');
const engine=engines();
const rows=[];
function check(id,fn){
  try{fn();rows.push({id,status:'PASS'});}
  catch(error){rows.push({id,status:'FAIL',message:error.stack});}
}
function from(code,input,limits){
  const fixture=code.code ? code : {code:main(code),input,limits};
  const {record}=engine.run(fixture);
  return {record,model:create(record,fixture.code,tokenize)};
}
const values=(rows,key,point='bodyAfter')=>rows.map(row=>text(row[point][key]));
const sum=from(demos.sum);
const root=sum.model.roots[0];
const projection=sum.model.page(root).rows;
for(let i=0;i<6;i++){
  check('sum/condition/'+i,()=>{
    assert.equal(projection[i].expression,(i+1)+' <= 5');
    assert.equal(projection[i].condition,i<5);
    assert.equal(text(projection[i].conditionAt['main:i']),String(i+1));
  });
  check('sum/value/'+i,()=>{
    assert.equal(text(sum.model.cell(projection[i],'main:sum').value),String([1,3,6,10,15,15][i]));
  });
}
check('sum/header-source',()=>assert.equal(root.code,'for(i = 1; i <= 5; i++){'));
check('sum/select-control',()=>assert.deepEqual(root.columns,['main:i','main:sum']));
check('sum/false-no-body',()=>assert.equal(projection[5].bodyAfter.state,'not-evaluated'));
check('sum/false-no-change',()=>assert.equal(sum.model.cell(projection[5],'main:sum').note,'変更なし'));
check('sum/exit-values',()=>assert.deepEqual(Object.values(sum.model.exit(root).cells).map(text),['6','15']));
check('sum/exit-not-program-final',()=>{
  const m=from({code:demos.sum.code.replace('    printf','    sum = 700;\n    printf')}).model;
  assert.equal(m.exit(m.roots[0]).cells['main:sum'].value,15);
});
const max=from(demos.maximum).model, mr=max.roots[0], maxRows=max.page(mr).rows;
check('max/selected-array',()=>assert.deepEqual(mr.arrayColumns,['data[i]']));
for(let i=0;i<5;i++){
  check('max/observed-index/'+i,()=>{
    const accesses=maxRows[i].accesses.get('data[i]')||[];
    assert.deepEqual(accesses.map(a=>a.id),Array([1,2,2,1,0][i]).fill('data['+(i+1)+']'));
    assert.deepEqual(accesses.map(a=>a.value),Array(accesses.length).fill([12,78,91,55,null][i]));
  });
  check('max/committed-maximum/'+i,()=>assert.equal(max.cell(maxRows[i],'main:max').value.value,[38,78,91,91,91][i]));
}
check('max/no-invented-reference',()=>assert.equal(maxRows[4].accesses.size,0));
check('max/unchanged-branch',()=>assert.equal(max.cell(maxRows[0],'main:max').note,'変更なし'));

const linked=from(demos.nested).model, outer=linked.roots[0], iter=linked.page(outer).rows;
check('two-level/parent-values',()=>assert.deepEqual(iter.map(r=>linked.cell(r,'main:s').value.value),[1,4,9,9]));
for(let i=0;i<3;i++){
  const child=iter[i].children[0];
  check('two-level/association/'+i,()=>{
    assert.equal(child.parentIteration,i+1);
    assert.equal(child.parent,outer.id);
    assert.equal(child.header,5);
  });
  check('two-level/inner-values/'+i,()=>{
    assert.deepEqual(linked.page(child).rows.map(r=>linked.cell(r,'main:s').value.value),[[0,1,1],[2,4,4],[6,9,9]][i]);
  });
  check('two-level/inner-exit/'+i,()=>assert.equal(linked.exit(child).cells['main:j'].value,2));
}
check('two-level/no-child-on-false',()=>assert.deepEqual(iter[3].children,[]));
const deep=from(demos.triple).model;
check('three-level/visits',()=>assert.equal(deep.visits.length,7));
check('three-level/leaf-association',()=>{
  const a=deep.roots[0], b=deep.page(a).rows[1].children[0], c=deep.page(b).rows[1].children[0];
  assert.equal(c.parent,b.id);
  assert.equal(c.parentIteration,2);
  assert.equal(deep.exit(c).cells['main:s'].value,12);
});
check('three-level/repeated-control-not-keyed-by-value',()=>{
  const children=deep.page(deep.roots[0]).rows.flatMap(r=>r.children);
  assert.equal(children.length,2);
  assert.notEqual(children[0].id,children[1].id);
  assert.equal(children[0].header,children[1].header);
});
const many=from(demos.multiple).model;
check('multiple/independent-execution-order',()=>assert.deepEqual(many.roots.map(v=>v.header),[4,7]));
check('multiple/descent-2',()=>assert.deepEqual(values(many.page(many.roots[0]).rows,'main:n','conditionAt'),['8','6','4','2','0']));
check('multiple/final-separate',()=>assert.deepEqual(many.roots.map(v=>many.exit(v).cells['main:total'].value),[20,23]));

const breaks=from(demos.breaks).model;
for(const [i,row] of breaks.page(breaks.roots[0]).rows.slice(0,3).entries()){
  check('inner-break/'+i,()=>{
    const child=row.children[0];
    assert.deepEqual(breaks.page(child).rows.map(r=>r.condition),[true,true]);
    assert.equal(breaks.exit(child).reason,'break');
    assert.equal(breaks.exit(child).cells['main:j'].value,1);
  });
}
check('outer-break',()=>{
  const {model:m}=from('int i;\nfor(i=0;i<6;i++){\nif(i==2){\nbreak;\n}\n}');
  assert.deepEqual(m.page(m.roots[0]).rows.map(r=>r.condition),[true,true,true]);
  assert.equal(m.exit(m.roots[0]).cells['main:i'].value,2);
});
check('early-false',()=>{
  const {model:m}=from('int idx;\nfor(idx=2;idx<0;idx++){\nprintf("NO");\n}');
  const v=m.roots[0];
  assert.deepEqual(v.columns,['main:idx']);
  assert.equal(m.page(v).rows[0].iteration,null);
  assert.equal(m.exit(v).cells['main:idx'].value,2);
});
check('non-control-updater',()=>{
  const {model:m}=from('int i=0,k=0;\nfor(i=0;i<3;k++){\ni++;\n}');
  const v=m.roots[0], first=m.page(v).rows[0];
  assert.equal(v.control,'main:i');
  assert.equal(m.cell(first,'main:k').update.value,1);
  assert.equal(m.cell(first,'main:k').value.value,0);
});
check('condition-without-comparison',()=>{
  assert.equal(conditionText({expression:'x',comparison:null}),'x');
  assert.equal(conditionText({expression:'x <= y',comparison:{operator:'<='}}),'x <= y');
});
check('unchanged-write',()=>{
  const {model:m}=from('int i,x=1;\nfor(i=0;i<2;i++){\nx=x;\n}');
  assert.equal(m.cell(m.page(m.roots[0]).rows[0],'main:x').note,'同値を書込み');
});
check('no-for-fallback',()=>{
  const {model:m,record}=from('printf("for(i)");');
  assert.equal(m.roots.length,0);
  assert.equal(canShow(record),false);
});
check('mixed-while-and-for',()=>{
  const {model:m,record}=from({code:whilePrograms.mixed});
  assert(canShow(record));
  assert.deepEqual(m.roots.map(v=>[v.kind,v.number,v.parent]),[
    ['while',1,null],['for',1,null],['while',2,null]
  ]);
  assert.deepEqual(m.roots.map(v=>m.exit(v).cells['main:s'].value),[4,10,12]);
  const forVisit=m.roots[1];
  assert.deepEqual([forVisit.control,forVisit.columns],['main:j',['main:j','main:s']]);
  assert.deepEqual(m.page(forVisit).rows.map(row=>m.cell(row,'main:s').value.value),[7,10,10]);
});
check('while/sum-phase-and-exit',()=>{
  const {model:m,record}=from({code:whilePrograms.sum});
  assert(canShow(record));
  const v=m.roots[0];
  assert.equal(v.control,null);
  assert.deepEqual(v.columns,['main:i','main:sum']);
  assert.deepEqual(v.columns.map(id=>m.columnTime(v,id)),['判定時 → 本体後','本体後']);
  const rows=m.page(v).rows;
  assert.deepEqual(rows.map(row=>row.candidate),[1,2,3,4,5,6]);
  assert.deepEqual(rows.map(row=>row.condition),[true,true,true,true,true,false]);
  assert.deepEqual(rows.map(row=>m.cell(row,'main:i').value.value),[1,2,3,4,5,6]);
  assert.deepEqual(rows.slice(0,-1).map(row=>m.cell(row,'main:i').transition.value.value),[2,3,4,5,6]);
  assert.deepEqual(rows.slice(0,-1).map(row=>m.cell(row,'main:sum').value.value),[1,3,6,10,15]);
  assert.equal(m.cell(rows.at(-1),'main:sum').value.state,'not-evaluated');
  assert.deepEqual([m.exit(v).label,m.exit(v).cells['main:sum'].value],['終了判定時',15]);
});
for(const limit of [0,1,17,18]){
  check('while/count-and-page/'+limit,()=>{
    const {model:m,record}=from({code:whilePrograms.countTo(limit)});
    const v=m.roots[0], pages=[m.page(v,0),m.page(v,1)], all=pages.flatMap(page=>page.rows);
    assert(canShow(record));
    assert.deepEqual(pages.map(page=>page.rows.length),[Math.min(18,limit+1),Math.max(0,limit-17)]);
    assert.deepEqual(all.map(row=>row.iteration),[...Array.from({length:limit},(_,i)=>i+1),null]);
    assert.equal(all.at(-1).condition,false);
  });
}
check('while/lexical-refs-and-writes',()=>{
  const {model:m}=from({code:whilePrograms.twoVariables});
  const v=m.roots[0], rows=m.page(v).rows;
  assert.deepEqual(v.columns,['main:i','main:limit','main:seen','main:held','main:t']);
  assert.equal(m.columnTime(v,'main:limit'),'判定時');
  assert.deepEqual(rows.map(row=>row.expression),['3 < 7','5 < 7','7 < 7']);
  assert.equal(m.cell(rows[0],'main:held').note,'同値を書込み');
  assert.equal(m.cell(rows[0],'main:t').note,'途中で変化');
  assert.equal(rows[0].conditionAt['main:seen'].state,'uninitialized');
  assert.equal(m.cell(rows[0],'main:seen').value.value,1);
});
check('while/cast-math-char-and-negative-zero',()=>{
  const code='#include <math.h>\n'+main('int i=0,D=17;\nwhile((double)i + cos(0.0) < \'D\'){\nbreak;\n}');
  const {model:m}=from({code});
  const v=m.roots[0];
  assert.equal(v.referencesIncomplete,false);
  assert.deepEqual(v.columns,['main:i']);
  assert.equal(m.page(v).rows[0].expression,'1 < 68');
  const negative=from('double x=-0.0;\nwhile(x){\nbreak;\n}').model;
  assert.equal(negative.page(negative.roots[0]).rows[0].expression,'x → −0');
});
check('while/constants-and-arithmetic',()=>{
  const first=from('while(0){\nreturn 0;\n}').model;
  assert.deepEqual(first.roots[0].columns,[]);
  assert.equal(first.page(first.roots[0]).rows[0].expression,'0 → 0');
  const arithmetic=from('int n=2;\nwhile(n-1){\nn--;\n}').model;
  const rows=arithmetic.page(arithmetic.roots[0]).rows;
  assert.deepEqual(rows.map(row=>row.expression),['n-1 → 1','n-1 → 0']);
  assert.equal(arithmetic.cell(rows[0],'main:n').transition.value.value,1);
});
check('while/unknown-reference-fallback',()=>{
  const {record}=from({code:whilePrograms.twoVariables});
  const m=create(record,whilePrograms.twoVariables,()=>({ok:false}));
  const v=m.roots[0];
  assert(v.referencesIncomplete);
  assert.deepEqual(v.columns,['main:seen','main:held','main:t','main:i']);
  assert.equal(m.page(v).rows[2].expression,'7 < 7');
});
check('while/column-limits-and-array-phases',()=>{
  const m=from('int i=0,a=1,b=2,c,d,e,f,g,h;\nint x[1]={1}, y[1]={2}, z[1]={3};\nwhile(i+a<b){\nc=x[i];\nd=y[i];\ne=z[i];\nf=1;\ng=2;\nh=3;\ni++;\n}').model;
  const v=m.roots[0];
  assert.deepEqual(v.columns,['main:i','main:a','main:b','main:c','main:d','main:e']);
  assert.deepEqual(v.arrayColumns,['x[i]','y[i]']);
  assert.equal(v.omitted,4);
  const arrays=from({code:whilePrograms.withArrays}).model;
  const entries=arrays.page(arrays.roots[0]).rows[0].accesses.get('a[i]');
  assert.deepEqual(entries.map(({phase,id,value,mode,order})=>[phase,id,value,mode,order]),[
    ['本体内の条件','a[0]',3,'read','evaluation'],['本体','a[0]',3,'read','evaluation'],['本体','a[0]',4,'write','evaluation']
  ]);
});
check('while/break-boundary',()=>{
  const {model:m}=from({code:whilePrograms.withBreak});
  const v=m.roots[0], rows=m.page(v).rows;
  assert.deepEqual(rows.map(row=>[row.condition,row.end]),[[true,'break']]);
  assert.equal(m.cell(rows[0],'main:i').transition.label,'break時');
  assert.equal(m.exit(v).cells['main:i'].value,1);
});
check('while/return-only-marks-last-page',()=>{
  const {model:m}=from({code:whilePrograms.withReturn});
  const v=m.roots[0], last=m.page(v,1).rows.at(-1);
  assert.equal(m.page(v).rows.length,18);
  assert(!m.page(v).rows.some(row=>row.returnObserved));
  assert(last.returnObserved);
  assert.equal(last.bodyEndSeq,null);
  assert.deepEqual([m.cell(last,'main:i').value.value,m.cell(last,'main:i').note],[19,'本体後の値なし']);
  assert.deepEqual([m.exit(v).label,m.exit(v).cells['main:i'].value],['return時',20]);
});
check('while/coverage-gates-and-real-no',()=>{
  const cut=events=>from({code:whilePrograms.sum,limits:{events}});
  const noCondition=cut(3);
  assert.equal(noCondition.model.roots.length,0);
  assert(!canShow(noCondition.record));
  const partial=cut(6).model;
  const v=partial.roots[0], rows=partial.page(v).rows;
  assert.equal(rows.length,1);
  assert.equal(rows[0].condition,true);
  assert.equal(partial.cell(rows[0],'main:sum').value.state,'not-recorded');
  assert.equal(partial.exit(v).cells,null);
  const no=cut(29).model, last=no.page(no.roots[0]).rows.at(-1);
  assert.equal(last.condition,false);
  assert.equal(last.exitReason,undefined);
  assert.match(no.exit(no.roots[0]).caption,/退出境界は未収録/);
  assert.equal(no.exit(no.roots[0]).cells['main:sum'].value,15);
});
check('while/500-and-existing-safety',()=>{
  for(const [limit,answer] of [[500,false],[501,true]]){
    const {model:m}=from({code:whilePrograms.countTo(limit)});
    const v=m.roots[0], last=m.page(v,27).rows.at(-1);
    assert.equal(v.conditions.length,501);
    assert.deepEqual([last.candidate,last.iteration,last.condition],[501,null,answer]);
    assert.equal(last.conditionAt['main:i'].value,500);
    if(answer) assert.equal(m.exit(v).label,'停止判定時');
  }
});
check('while/first-condition-error-and-body-error',()=>{
  const first=from('int i;\nwhile(i<1){\ni++;\n}');
  assert.equal(canShow(first.record),false);
  const {model:m}=from('int a[2]={3,4},i=0,x=0;\nwhile(i<1){\ni++;\nx=a[i+1];\n}');
  const v=m.roots[0], row=m.page(v).rows[0];
  assert.equal(row.condition,true);
  assert.equal(row.bodyEndSeq,null);
  assert.equal(m.cell(row,'main:i').note,'本体後の値なし');
  assert.match(m.exit(v).caption,/実行時エラー/);
});
check('function-fallback',()=>{
  const fn=program('int f(void){return 3;}','int x;\nx=f();');
  assert.equal(from({route:'function',code:fn}).model,null);
});
check('unvalidated-record-refused',()=>assert.throws(()=>create(structuredClone(sum.record)),TypeError));
check('input-wait-and-resume',()=>{
  const code='int i,x,s=0;\nscanf("%d",&x);\nfor(i=0;i<x;i++){\ns=s+i;\n}';
  const pending=from(code);
  assert.equal(pending.model.info.execution.state,'waiting-input');
  assert.equal(pending.model.roots.length,0);
  const filled=from(code,'4').model;
  assert.equal(filled.exit(filled.roots[0]).cells['main:s'].value,6);
});
check('record-cut-truth-and-end',()=>{
  const {model:m}=from('int i,s=0;\nfor(i=0;i<6;i++){\ns=s+i;\n}',undefined,{events:6});
  assert.equal(m.info.coverage.complete,false);
  assert.equal(m.exit(m.roots[0]).cells,null);
  assert.equal(m.page(m.roots[0]).rows[0].condition,true);
});
check('for-safety-limit-does-not-invent-no',()=>{
  const {model:m}=from('int i,s=0;\nfor(i=0;i>=0;i++){\ns=i;\n}');
  const v=m.roots[0], last=m.page(v,Math.ceil(v.conditions.length/m.PAGE)-1).rows.at(-1);
  assert.equal(m.info.execution.state,'safety-stop');
  assert.equal(last.condition,true);
  assert.equal(last.iteration,null);
  assert.equal(last.next,'limit');
});
check('array-distinct-values-and-writes',()=>{
  const {model:m}=from('int i,a[2]={3,1},x=0;\nfor(i=0;i<2;i++){\nx=a[i];\na[i]=a[i]+1;\nx=a[i];\n}');
  const entries=m.page(m.roots[0]).rows[0].accesses.get('a[i]');
  assert.deepEqual(entries.map(a=>[a.mode,a.value]),[['read',3],['read',3],['write',4],['read',4]]);
});
check('array-minimum',()=>{
  const {model:m}=from('int i,min,a[3]={8,4,2};\nmin=a[0];\nfor(i=1;i<3;i++){\nif(min>a[i]){\nmin=a[i];\n}\n}');
  assert.equal(m.exit(m.roots[0]).cells['main:min'].value,2);
});
check('pagination/no-loss',()=>{
  const m=from(demos.long).model,v=m.roots[0];
  const pages=[0,1,2].flatMap(index=>m.page(v,index).rows);
  assert.deepEqual(pages.map(r=>r.conditionAt['main:n'].value),Array.from({length:41},(_,i)=>i+1));
  assert.deepEqual(pages.map(r=>m.cell(r,'main:sum').value.value),
    Array.from({length:41},(_,i)=>Math.min(i+1,40)*(Math.min(i+1,40)+1)/2));
});
check('window-spanning-nested-conditions',()=>{
  const m=from('int i,j,s=0;\nfor(i=0;i<19;i++){\nfor(j=0;j<9;j++){\ns=s+1;\n}\n}').model,v=m.roots[0];
  const all=[...m.page(v,0).rows,...m.page(v,1).rows];
  assert.equal(all.length,20);
  assert.equal(all.flatMap(r=>r.children).length,19);
  assert.deepEqual(all.map(r=>m.cell(r,'main:s').value.value),Array.from({length:20},(_,i)=>Math.min(i+1,19)*9));
});
for(const [state,label] of Object.entries({uninitialized:'未初期化','not-yet-declared':'宣言前',missing:'記録に列なし',
  'out-of-range':'範囲外','not-recorded':'未収録','not-evaluated':'未実行','ended-scope':'スコープ終了'})){
  check('state/'+state,()=>assert.equal(text({state}),label));
}
check('value/negative-zero',()=>assert.equal(text({state:'value',value:{$traceNumber:'-0'}}),'−0'));
check('value/zero',()=>assert.equal(text({state:'value',value:0}),'0'));
for(const name of ['sum','nested','normal-cut']){
  check('QA2/'+name,()=>{
    const file=path.join(__dirname,'fixtures',name);
    const record=api.parseTrace(readFileSync(file+'.record.json','utf8'));
    assert(normal.isRecord(record));
    const m=create(record,readFileSync(file+'.c','utf8'));
    assert(m.roots.length>=1);
    assert.equal(m.info.coverage.complete,name!=='normal-cut');
  });
}
const identity=api.describeTrace(sum.record).identity, capture={record:sum.record,identity};
check('capture/identical',()=>assert(sameCapture(capture,{...capture})));
for(const key of Object.keys(identity)){
  check('capture/'+key,()=>assert(!sameCapture(capture,{...capture,identity:{...identity,[key]:'other'}})));
}
check('capture/equivalent-data-distinct-record',()=>assert(!sameCapture(capture,{identity,record:api.parseTrace(JSON.stringify(sum.record))})));

check('negative-control/wrong-value',()=>{
  const assertExpected=input=>assert.equal(sum.model.cell(input,'main:sum').value.value,1);
  assertExpected(projection[0]);
  assert.throws(()=>assertExpected(projection[1]),assert.AssertionError);
});
check('negative-control/wrong-parent',()=>{
  const assertParent=child=>assert.equal(child.parentIteration,1);
  assertParent(iter[0].children[0]);
  assert.throws(()=>assertParent(iter[1].children[0]),assert.AssertionError);
});
const counts=Object.fromEntries(['PASS','FAIL','SKIP'].map(status=>[status,rows.filter(row=>row.status===status).length]));
const out=process.argv[2]||path.resolve(__dirname,'../evidence/model.json');
writeFileSync(out,JSON.stringify({counts,rows},null,2)+'\n');
console.log(counts);
if(counts.FAIL){
  console.log(rows.filter(r=>r.status==='FAIL'));
  process.exitCode=1;
}
