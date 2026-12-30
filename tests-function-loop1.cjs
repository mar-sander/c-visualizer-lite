'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createEngine: makeEngine}=require('./function-trace-tests/engine.cjs');
const {createEngine: makeRouter}=require('./trace-tests/engine.cjs');
const {api,functions}=require('./unified-trace-tests/support.cjs');
const {bytes}=require('./trace-core.js');
const engine=makeEngine(__dirname), routing=makeRouter(__dirname);
const p100=String.raw`#include <stdio.h>

int total(int sta, int stp);

int main(void)
{
    int gokei;

    gokei = total(1, 10);
    printf("奇数の和=%d\n", gokei);
    gokei = total(2, 10);
    printf("偶数の和=%d\n", gokei);

    return 0;
}

int total(int sta, int stp)
{
    int cnt, wa;

    wa = 0;
    for (cnt = sta; cnt <= stp; cnt += 2) {
        wa += cnt;
    }

    return wa;
}`;
const p101=JSON.parse(/const EXAM05=("(?:\\.|[^"\\])*");/.exec(fs.readFileSync(path.join(__dirname,'tests-typed-functions.cjs'),'utf8'))[1]);
const rows=[];
const test=(name,fn)=>{
  try{rows.push({name,pass:true,...fn()});}
  catch(error){rows.push({name,pass:false,error:error.stack});}
};
const run=(code,limits,custom=engine,input='')=>{
  const {product,record}=custom.function({code,input},limits);
  assert(record,'TRACE record was rejected');
  return {product,record:api.parseTrace(JSON.stringify(record))};
};
const value=(product,name)=>product.variables.find(v=>v.name===name)?.value;
const program=(body,args=[1],declaration='int answer=77;',after='')=>`#include <stdio.h>
int visit(int n);
int main(void){
${declaration}
${args.map(n=>`answer=visit(${n}); printf("%d\\n",answer);`).join('\n')}
${after}
return 0;
}
int visit(int n){
${body}
}`;
const countLoop=(update='i++',condition='i<n',body='sum++;')=>`int i, sum=0; for(i=0;${condition};${update}){${body}} return sum;`;
function expectStatus(product,state,code){
  assert.equal(product.status,state,JSON.stringify(product.diagnostics));
  if(code) assert.equal(product.diagnostics[0]?.code,code);
}
const scoped=(step,name)=>step.scopesAtStep.find(s=>s.scopeId===step.scopeId)?.variables.find(v=>v.name===name)?.value;
test('callee output, return and caller stdout stay in order',()=>{
  const code=program('while(n>2){n--;} if(n==1){return n;} printf("[%2d]",n); return n;',[4,1,0]);
  const {product,record}=run(code);
  expectStatus(product,'completed');
  assert.equal(product.output,'[ 2]2\n1\n[ 0]0\n');
  assert.deepEqual(record.events.filter(e=>e.kind==='printf').map(e=>[e.scopeId,e.stdout]),
    [['visit#1','[ 2]'],['main','2\n'],['main','1\n'],['visit#3','[ 0]'],['main','0\n']]);
});
test('callee input replay preserves a single output prefix',()=>{
  const code=program('printf("%d:",n); scanf("%d",&n); printf("%d=",n); return n;');
  for(const input of ['','7']){
    const {product,record}=run(code,undefined,engine,input);
    expectStatus(product,input?'completed':'waiting-input');
    assert.equal(product.output,input?'1:7=7\n':'1:');
    assert.equal(record.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),product.output);
  }
});
test('callee formats are checked before execution, types before emission',()=>{
  for(const [spec,reason] of [['%q','PRINTF_FORMAT'],['%f','PRINTF_VALUE'],['%d%d','PRINTF_FORMAT']]){
    const {product,record}=run(program('printf("start"); printf("'+spec+'",n); return n;'));
    expectStatus(product,'error',reason);
    assert.equal(product.output,reason==='PRINTF_VALUE'?'start':'');
    if(reason==='PRINTF_FORMAT')assert.equal(record.events.length,0);
    assert(!record.events.some(e=>e.kind==='return-assign'));
  }
});
test('callee shares output budget with caller and never commits a partial print',()=>{
  const code=program('double t=1.25; printf("%5.2f",t); return n;',[1],'int answer=77; printf("X");');
  for(const [limit,out] of [[5,'X'],[6,'X 1.25'],[8,'X 1.251\n']]){
    const {product,record}=run(code,undefined,makeEngine(__dirname,{engineLimits:{outputCharacters:limit}}));
    expectStatus(product,limit===8?'completed':'safety-stop',limit===8?null:'OUTPUT_LIMIT');
    assert.equal(product.output,out);
    assert.equal(record.events.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),out);
  }
});
test('P100原文 / 2フレームと全反復',()=>{
  assert.equal(routing.classify(p100).route,'CONFIRM');
  const {product,record}=run(p100);
  expectStatus(product,'completed');
  assert.equal(product.output,'奇数の和=25\n偶数の和=30\n');
  assert.equal(value(product,'gokei'),30);
  assert.equal(record.schema,functions.LOOP_SCHEMA);
  assert.deepEqual(api.describeTrace(record).tables,['statements','calls','loops']);
  assert.deepEqual(product,engine.disabled({code:p100}));
  const visits=record.events.filter(e=>e.kind==='loop-enter');
  assert.equal(visits.length,2);
  assert.equal(visits[0].loop.sourceId,visits[1].loop.sourceId);
  assert.notEqual(visits[0].loop.visitId,visits[1].loop.visitId);
  const trace=visits.map((enter,index)=>{
    const scopeId='total#'+(index+1);
    const events=record.events.filter(e=>e.loop?.visitId===enter.loop.visitId);
    const stepOf=e=>product.steps[e.seq-1];
    const args=product.steps.find(s=>s.scopeId===scopeId&&s.functionEvent==='arguments');
    const decisions=events.filter(e=>e.kind==='loop-condition');
    const writes=events.filter(e=>e.kind==='update');
    const updates=events.filter(e=>e.kind==='for-update');
    const exit=events.at(-1);
    const ret=product.steps.find(s=>s.scopeId===scopeId&&s.functionEvent==='return');
    const restore=product.steps.find(s=>s.functionEvent==='return-assign'&&s.callId===index+1);
    const sums=index?[2,6,12,20,30]:[1,4,9,16,25];
    const entered=index?[2,4,6,8,10]:[1,3,5,7,9];
    const conditions=[true,true,true,true,true,false];
    assert.equal(enter.scopeId,scopeId);
    assert.deepEqual([scoped(args,'sta'),scoped(args,'stp')],[index+1,10]);
    assert.equal(scoped(stepOf(enter),'wa'),0);
    assert.deepEqual(decisions.map(e=>e.decision.result),conditions);
    assert.deepEqual(decisions.map(e=>e.loop.iteration),[1,2,3,4,5,6]);
    assert.deepEqual(writes.map(e=>scoped(stepOf(e),'cnt')),entered);
    assert.deepEqual(writes.map(e=>e.writes[0].before.value),[0,...sums.slice(0,-1)]);
    assert.deepEqual(writes.map(e=>e.writes[0].after.value),sums);
    assert.deepEqual(updates.map(e=>e.writes[0].after.value),[...entered.slice(1),11+index]);
    assert.deepEqual(events.map(e=>e.kind),['loop-enter','for-init',
      ...Array.from({length:5},()=>['loop-condition','update','for-update']).flat(),'loop-condition','loop-exit']);
    assert.equal(exit.reason,'condition-false');
    assert.equal(scoped(stepOf(exit),'cnt'),11+index);
    assert.equal(ret.returnValue,sums.at(-1));
    assert.equal(restore.storedValue,sums.at(-1));
    assert.deepEqual(restore.scopesAtStep.map(s=>s.scopeId),['main']);
    for(const event of events){
      assert.equal(stepOf(event).step,event.seq);
      assert.deepEqual(stepOf(event).range,event.range);
      assert.equal(event.line,event.range.start.line);
      assert(event.range.end.offset<=p100.length);
    }
    assert.equal(p100.slice(writes[0].range.start.offset,writes[0].range.end.offset),'wa += cnt;');
    return {scopeId,visitId:enter.loop.visitId,args:[index+1,10],entered,sums,conditions,exitCounter:11+index,return:ret.returnValue};
  });
  assert.deepEqual(api.projectTrace(record,{table:'calls',columns:['total#1:wa','total#2:wa']}).data.rows.map(row=>row.status),['resumed','resumed']);
  const original=product.steps.find(s=>s.functionEvent==='for-init');
  const later=product.steps.find(s=>s.functionEvent==='for-update');
  later.scopesAtStep[1].variables.find(v=>v.name==='cnt').value=999;
  assert.equal(scoped(original,'cnt'),1);
  assert.equal(record.events.find(e=>e.kind==='for-update').writes[0].after.value,3);
  return {stdout:product.output,gokei:value(product,'gokei'),trace,record};
});
test('改名と初期値・引数の変更',()=>{
  const code=p100.replace(/\b(total|sta|stp|cnt|wa|gokei)\b/g,name=>({total:'sumRange',sta:'start',stp:'end',cnt:'counter',wa:'acc',gokei:'result'})[name])
    .replace('sumRange(1, 10)','sumRange(3, 8)').replace('sumRange(2, 10)','sumRange(4, 8)').replace('acc = 0;','acc = 6;');
  const {product}=run(code);
  assert.equal(product.output,'奇数の和=21\n偶数の和=24\n');
  assert.equal(value(product,'result'),24);
  return {stdout:product.output};
});
for(const [name,body,args,expected,count=args.length] of [
  ['0/1/複数反復',countLoop(),[0,1,4],[0,1,4]],
  ['前置増分と加算代入',countLoop('++i','i<n','sum+=2;'),[3],[6]],
  ['前置減分と識別子減算','int i,sum=0; for(i=n;i>0;--i){sum-=i;} return sum;',[4],[-10]],
  ['後置減分と通常代入','int i,sum=0; for(i=n;i>0;i--){sum=sum+i;} return sum;',[4],[10]],
  ['数値による減少更新','int i,sum=0; for(i=n;i>0;i-=2){sum+=i;} return sum;',[5],[9]],
  ['ヘッダーを通常代入で更新',countLoop('i=i+2'),[5],[3]],
  ['本文で前置・後置増減',countLoop('i++','i<n','--sum; ++sum; sum--; sum++; sum+=2;'),[2],[4]],
  ['空本体・改行・コメント','int i;\nfor ( /* start */ i=0;\n i<n;\n i++ )\n { /* 空 */ } return i;',[3],[3]],
  ['同じ関数の複数の非入れ子for','int i,s=0; for(i=0;i<n;i++){s++;} for(i=0;i<n;i++){s+=2;} return s;',[3],[9],2],
  ['同名mainと局所を分離',countLoop(),[3],[3]],
  ['局所doubleへ識別子加算','int i; double sum=0.5; for(i=0;i<n;i++){sum+=i;} return sum;',[3],[3]],
  ['文字定数のセミコロン',"int i,sum=0; for(i=0;i<n;i++){sum=';';} return sum;",[1],[59]]
]){
  test(name,()=>{
    const {product,record}=run(program(body,args,'int i=88, sum=99, answer=77;'));
    expectStatus(product,'completed');
    assert.equal(product.output,expected.map(n=>n+'\n').join(''));
    assert.equal(value(product,'i'),88);
    assert.equal(value(product,'sum'),99);
    assert.equal(record.events.filter(e=>e.kind==='loop-exit').length,count);
    return {stdout:product.output};
  });
}
test('異なる関数の順次呼び出し',()=>{
  const code=program(countLoop(),[2],'int answer=77;','answer=other(3); printf("%d\\n",answer);')
    .replace('int visit(int n);','int visit(int n); int other(int n);')+
    '\nint other(int n){'+countLoop('i++','i<n','sum+=2;')+'}';
  const {product,record}=run(code);
  assert.equal(product.output,'2\n6\n');
  assert.deepEqual(record.events.filter(e=>e.kind==='loop-enter').map(e=>e.scopeId),['visit#1','other#2']);
});
for(const [name,body,code] of [
  ['未宣言制御変数','for(i=0;i<n;i++){} return 0;','UNDECLARED_TARGET'],
  ['double制御変数','double i; for(i=0;i<n;i++){} return 0;','FOR_CONTROL_TYPE'],
  ['初期化の右辺が未初期化','int i,j; for(i=j;i<n;i++){} return 0;','EXPRESSION_VALUE'],
  ['未初期化の更新先','int i,s; for(i=0;i<n;i++){s+=i;} return s;','UPDATE_UNINITIALIZED'],
  ['未初期化の更新右辺','int i,t,s=4; for(i=0;i<n;i++){s+=t;} return s;','UPDATE_VALUE'],
  ['未宣言の更新右辺','int i,s=4; for(i=0;i<n;i++){s+=missing;} return s;','UPDATE_VALUE'],
  ['条件の未宣言変数','int i; for(i=0;i<missing;i++){} return 0;','EXPRESSION_VALUE'],
  ['0除算で直前値保持','int i,sum=0; for(i=0;i<n;i++){sum=8; sum=9/(i-i); sum++;} return sum;','EXPRESSION_VALUE'],
  ['安全整数範囲超過','int i,s=9007199254740991; for(i=0;i<n;i++){s++;} return s;','UPDATE_VALUE']
]){
  test(name,()=>{
    const {product,record}=run(program(body,[2]));
    expectStatus(product,'error',code);
    assert.equal(value(product,'answer'),77);
    assert.equal(product.output,'');
    assert.equal(record.events.some(e=>e.kind==='loop-exit'||e.kind==='return-assign'),false);
    if(name.startsWith('0除算'))assert.equal(scoped(product.steps.at(-1),'sum'),8);
    return {status:product.status,code,terminal:product.steps.at(-1).loop??null};
  });
}
for(const [name,body] of [
  ['入れ子for',countLoop('i++','i<n','for(i=0;i<n;i++){}')],
  ['本体break',countLoop('i++','i<n','break;')],
  ['本体continue',countLoop('i++','i<n','continue;')],
  ['本体return',countLoop('i++','i<n','return n;')],
  ['本体if',countLoop('i++','i<n','if(n){sum++;}')],
  ['ヘッダー内宣言','for(int i=0;i<n;i++){} return n;'],
  ['本体宣言',countLoop('i++','i<n','int a=0;')],
  ['配列',countLoop('i++','i<n','a[0]=1;')],
  ['printf',countLoop('i++','i<n','printf("%d",i);')],
  ['別関数呼出',countLoop('i++','i<n','sum=missing(i);')],
  ['再帰',countLoop('i++','i<n','sum=visit(i);')],
  ['不正更新',countLoop('i*=2')],
  ['識別子のヘッダー加減算更新',countLoop('i+=n')],
  ['本体の任意式複合代入',countLoop('i++','i<n','sum+=n+1;')],
  ['不正条件',countLoop('i++','i<')],
  ['未呼出の未対応for','int i; for(i=0;i<n;i++){break;} return n;']
]){
  test('拒否 '+name,()=>{
    const code=program(body,name.includes('未呼出')?[]:[2]);
    assert.equal(routing.classify(code).route,'DIAGNOSTIC');
    const {product,record}=run(code);
    expectStatus(product,'error');
    assert(product.diagnostics.some(d=>d.phase==='preflight'));
    assert.equal(record.events.length,0);
    return {status:product.status,code:product.diagnostics[0].code};
  });
}
for(const [name,body,braced,stdout,kind] of [
  ['while','while(n)n--; return n;','while(n){n--;} return n;','0\n','while'],
  ['for','int i,sum=0; for(i=0;i<n;i++)sum++; return sum;',
    'int i,sum=0; for(i=0;i<n;i++){sum++;} return sum;','2\n','for']
]){
  test('単一文本体 '+name,()=>{
    const code=program(body,[2]), reference=program(braced,[2]);
    assert.equal(routing.classify(code).route,'CONFIRM');
    const {product,record}=run(code);
    expectStatus(product,'completed');
    assert.equal(product.output,stdout);
    assert.equal(product.output,run(reference).product.output);
    const line=code.split('\n').findIndex(text=>text.includes(body))+1;
    const conditions=record.events.filter(event=>event.kind==='loop-condition');
    assert.deepEqual(conditions.map(event=>event.decision.result),[true,true,false]);
    assert(conditions.every(event=>event.line===line));
    assert(record.events.some(event=>event.kind==='loop-exit' && (event.loop.kind??'for')===kind));
  });
}
for(const [name,args,condition,count,completed] of [
  ['反復499',[499],'i<n',499,true],
  ['反復500',[500],'i<n',500,true],
  ['反復501',[501],'i<n',500,false],
  ['累積499',[250,249],'i<n',499,true],
  ['累積500',[250,250],'i<n',500,true],
  ['累積501',[250,251],'i<n',500,false],
  ['無限ループ',[1],'1',500,false]
]){
  test(name,()=>{
    const {product,record}=run(program(countLoop('i++',condition),args));
    expectStatus(product,completed?'completed':'safety-stop',completed?null:'FOR_ITERATION_LIMIT');
    const updates=product.steps.filter(s=>s.functionEvent==='for-update');
    assert.equal(updates.length,count);
    if(!completed){
      assert.equal(product.steps.at(-2).loopDecision.next,'limit');
      assert.equal(scoped(product.steps.at(-1),'i'),args.length===1?500:250);
      assert.equal(value(product,'answer'),args.length===1?77:250);
      assert.equal(record.execution.status,'safety-stop');
    }
    return {status:product.status,iterations:updates.length,coverage:record.coverage};
  });
}
test('while updates private parameters, repeated calls and final NO',()=>{
  const code=[
    'int reduce(int x,int y);','int main(void){','int x=42,y=56,r=77;',
    'r=reduce(x,y);','printf("%d %d %d ",x,y,r);',
    'r=reduce(y,y);','printf("%d %d %d",x,y,r);','return 0;','}',
    'int reduce(int x,int y){','while(x!=y){','if(x>y){','x-=y;','}else{','y=y-x;','}','}','return x;','}'
  ].join('\n');
  assert.equal(routing.classify(code).route,'CONFIRM');
  const {product,record}=run(code);
  expectStatus(product,'completed');
  assert.equal(product.output,'42 56 14 42 56 56');
  assert.deepEqual(product,engine.disabled({code}));
  for(const step of product.steps.filter(s=>s.loop)){
    const caller=step.scopesAtStep[0];
    assert.equal(caller.scopeId,'main');
    assert.deepEqual(caller.variables.slice(0,2).map(v=>v.value),[42,56]);
  }
  const visits=record.events.filter(e=>e.kind==='loop-enter');
  assert.equal(visits.length,2);
  assert.notEqual(visits[0].loop.visitId,visits[1].loop.visitId);
  const conditions=record.events.filter(e=>e.kind==='loop-condition');
  assert.deepEqual(conditions.map(e=>e.decision.result),[true,true,true,false,false]);
  assert.deepEqual(conditions.map(e=>e.scopeId),['reduce#1','reduce#1','reduce#1','reduce#1','reduce#2']);
  const mutations=record.events.filter(e=>e.kind==='assign'||e.kind==='update');
  assert.deepEqual(mutations.map(e=>e.writes[0].id),['reduce#1:y','reduce#1:x','reduce#1:x']);
  assert.deepEqual(mutations.map(e=>e.writes[0].after.value),[14,28,14]);
  assert.deepEqual(record.events.filter(e=>e.kind==='return-assign').map(e=>e.writes[0].after.value),[14,56]);
  assert.deepEqual(api.projectTrace(record,{table:'calls',columns:[]}).data.rows.map(row=>row.status),['resumed','resumed']);
  return {stdout:product.output};
});
test('while early return exits before next condition and needs a zero-trip fallback',()=>{
  const body='while(n>0){n--; if(n==2){return n+10;}} return n;';
  const {product,record}=run(program(body,[4,0]));
  expectStatus(product,'completed');
  assert.equal(product.output,'12\n0\n');
  assert.deepEqual(record.events.filter(e=>e.kind==='loop-exit').map(e=>e.reason),['return','condition-false']);
  const rows=api.projectTrace(record,{table:'loops',columns:['visit#1:n']}).data.rows;
  assert.deepEqual(rows.map(row=>row.end),['body-end','return','condition-false']);
  assert.equal(rows[1].bodyAfter['visit#1:n'].value,2);
  const missing=run(program('while(n){return n;}'));
  expectStatus(missing.product,'error','MISSING_RETURN');
  assert(!missing.record.events.length);
});
test('while keeps caller target unchanged on a reached expression error',()=>{
  const {product,record}=run(program('while(n>0){n--; n=8/n;} return n;'));
  expectStatus(product,'error','EXPRESSION_VALUE');
  assert.equal(value(product,'answer'),77);
  assert.equal(scoped(product.steps.at(-1),'n'),0);
  assert(!record.events.some(e=>['loop-exit','return','return-assign'].includes(e.kind)));
});
test('while limits are cumulative across calls, cutoff never commits an extra write',()=>{
  for(const last of [250,251]){
    const {product,record}=run(program('while(n>0){n--;} return n;',[250,last]));
    expectStatus(product,last===250?'completed':'safety-stop',last===250?null:'FOR_ITERATION_LIMIT');
    assert.equal(product.steps.filter(s=>s.functionEvent==='update').length,500);
    assert.equal(record.execution.status,product.status);
    assert.equal(product.output,last===250?'0\n0\n':'0\n');
  }
  const code=program('while(n>0){n--;} return n;',[2]);
  const full=run(code);
  const first=full.product.steps.find(s=>s.functionEvent==='update').step;
  const limited=run(code,undefined,makeEngine(__dirname,{engineLimits:{steps:first}}));
  expectStatus(limited.product,'safety-stop','RECORD_LIMIT');
  assert.equal(scoped(limited.product.steps.at(-1),'n'),2);
  assert.equal(value(limited.product,'answer'),77);
  assert(!limited.record.events.some(e=>e.kind==='update'));
  const cut=run(code,{events:first-1});
  assert.equal(cut.record.coverage.reason,'event-cap');
  assert.deepEqual(cut.product,full.product);
});
test('RUN動的tick上限を越える前に停止',()=>{
  const {product,record}=run(program(countLoop(),[10]),undefined,makeEngine(__dirname,{tickLimit:11}));
  expectStatus(product,'safety-stop','EXECUTION_LIMIT');
  assert.equal(record.execution.status,'safety-stop');
  assert.equal(value(product,'answer'),77);
});
for(const [field,collect] of [
  ['steps',product=>product.steps.length+1],
  ['snapshotCells',product=>product.metrics.snapshotCells]
]){
  const code=program(countLoop(),[3]);
  const base=collect(engine.disabled({code}));
  for(const delta of [-1,0,1])test(field+' 予算 '+delta,()=>{
    const {product,record}=run(code,undefined,makeEngine(__dirname,{engineLimits:{[field]:base+delta}}));
    expectStatus(product,delta===-1?'safety-stop':'completed',delta===-1?'RECORD_LIMIT':null);
    if(delta<0)assert.equal(record.execution.terminalStep,product.steps.length);
    return {status:product.status,limit:base+delta};
  });
}
test('更新確定前のSTEP不足で書込みを破棄',()=>{
  const code=program(countLoop(),[3]);
  const firstBody=engine.disabled({code}).steps.find(s=>s.functionEvent==='update').step;
  const {product,record}=run(code,undefined,makeEngine(__dirname,{engineLimits:{steps:firstBody}}));
  expectStatus(product,'safety-stop','RECORD_LIMIT');
  assert.equal(scoped(product.steps.at(-1),'sum'),0);
  assert.equal(record.events.some(e=>e.kind==='update'),false);
});
test('標準呼出99/100/101境界をfor付きで維持',()=>{
  for(const n of [99,100,101]){
    const {product}=run(program(countLoop(),Array(n).fill(0)));
    expectStatus(product,n===101?'safety-stop':'completed',n===101?'CALL_LIMIT':null);
    assert.equal(product.metrics.calls,Math.min(100,n));
  }
});
test('出力量の上限直前・到達・超過',()=>{
  const code=program(countLoop(),[1,1]);
  for(const limit of [3,4,5]){
    const {product}=run(code,undefined,makeEngine(__dirname,{engineLimits:{outputCharacters:limit}}));
    expectStatus(product,limit===3?'safety-stop':'completed',limit===3?'OUTPUT_LIMIT':null);
    assert.equal(product.output,limit===3?'1\n':'1\n1\n');
  }
});
test('TRACEイベント上限の前・一致・後、製品結果は同一',()=>{
  const full=run(p100), count=full.record.events.length;
  for(const events of [count-1,count,count+1]){
    const out=run(p100,{events});
    assert.deepEqual(out.product,full.product);
    assert.equal(out.record.coverage.complete,events>=count);
    assert.equal(out.record.coverage.reason,events<count?'event-cap':null);
  }
});
test('NOの直後でTRACEを打ち切り、終了と扱わない',()=>{
  const full=run(p100), no=full.record.events.find(e=>e.kind==='loop-condition'&&e.decision.next==='exit');
  const partial=run(p100,{events:no.seq});
  assert.deepEqual(partial.product,full.product);
  assert.equal(partial.record.events.at(-1).decision.next,'exit');
  assert.equal(partial.record.events.some(e=>e.kind==='loop-exit'),false);
  assert.equal(partial.record.coverage.reason,'event-cap');
});
test('TRACEセル・バイト予算の前・一致・後',()=>{
  const full=run(p100);
  for(const field of ['cells','bytes']){
    const bound=full.record.budget[field];
    for(const delta of [-1,0,1]){
      const out=run(p100,{[field]:bound+delta});
      assert.deepEqual(out.product,full.product);
      assert.equal(out.record.coverage.reason,delta<0?(field==='cells'?'cell-cap':'byte-cap'):null);
    }
  }
});
test('新TRACE検証器が識別や完了の偽装を拒否',()=>{
  const {record}=run(p100);
  for(const bad of [
    doc=>{doc.schema=functions.SCHEMA;},
    doc=>{doc.events.find(e=>e.kind==='for-init').loop.visitId='foreign';},
    doc=>{doc.events.find(e=>e.kind==='loop-condition').loop.iteration=2;},
    doc=>{doc.events.find(e=>e.kind==='loop-condition').decision.next='exit';},
    doc=>{doc.events.find(e=>e.kind==='loop-exit').reason='normal';},
    doc=>{doc.events.find(e=>e.kind==='update').writes[0].before.value=99;},
    doc=>{doc.events.find(e=>e.kind==='loop-enter').range.start.offset++;}
  ]){
    const tampered=structuredClone(record);
    bad(tampered);
    tampered.budget.bytes=tampered.events.reduce((n,e)=>n+bytes(JSON.stringify(e)),0);
    assert.throws(()=>functions.parse(JSON.stringify(tampered)),/Invalid Function TRACE/);
  }
});
test('P101既存stdoutと旧TRACE書式、STEP順を維持',()=>{
  const {product,record}=run(p101);
  assert.equal(product.output,'面積=25.000000\n');
  assert.equal(record.schema,functions.SCHEMA);
  assert.deepEqual(record.events.map(e=>e.kind),['declare','declare','call','arguments','declare','assign','return','return-assign','printf','program-end']);
});
test('FA段階入力からループへ復帰',()=>{
  const code=program(countLoop(),[],'int answer=77,n;\nscanf("%d",&n);','answer=visit(n); printf("%d",answer);');
  const wait=run(code);
  expectStatus(wait.product,'waiting-input');
  assert.equal(wait.product.inputRequest.ordinal,1);
  assert.equal(wait.record.events.some(e=>e.loop),false);
  const resumed=run(code,undefined,engine,'4');
  expectStatus(resumed.product,'completed');
  assert.equal(resumed.product.output,'4');
});
const result={total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,rows};
const out=process.argv[4];
if(out)fs.writeFileSync(path.join(out,'function-loop1.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({total:result.total,passed:result.passed,failed:result.failed,failures:rows.filter(r=>!r.pass)},null,2));
if(result.failed)process.exitCode=1;
