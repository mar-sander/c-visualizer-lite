const FunctionExecutionCoreTests = (() => {
  'use strict';
  const main = body => '#include <stdio.h>\nint kasan(int a,int b);\nint main(void){\n'+body+'\nreturn 0;\n}\n';
  const definition = body => 'int kasan(int a,int b){\n'+body+'\n}\n';
  const program = (body='int wa;\nwa=a+b;\nreturn wa;',args='2,5',before='',after='printf("s = %d\\n",s);') => main(before+'\nint s=99;\ns=kasan('+args+');\n'+after)+definition(body);
  const textbook = '#include <stdio.h>\nint kasan(int a, int b);\n\nint main(void){\n    int s;\n    s = kasan(2, 5);\n    printf("s = %d\\n", s);\n    return 0;\n}\n\nint kasan(int a, int b){\n    int wa;\n    wa = a + b;\n    return wa;\n}\n';
  const difference = '#include <stdio.h>\nint genzan(int a,int b);\nint main(void){\nint s;\ns=genzan(2,5);\nreturn 0;\n}\nint genzan(int a,int b){\nif(a<b){\nreturn b-a;\n}else{\nreturn a-b;\n}\n}';
  const cases = [];
  const yes=(name,code,output,values={s:7})=>cases.push({name,code,output,values,ok:true});
  const no=(name,code,extra={})=>cases.push({name,code,ok:false,...extra});
  yes('教材06(1)想定補完・s=7',textbook,'s = 7\n');
  for(const [args,value] of [['0,0',0],['-2,5',3],['+2,-5',-3],['-2,-5',-7],['9007199254740991,0',9007199254740991],['-9007199254740991,0',-9007199254740991]])yes('引数 '+args,program(undefined,args),`s = ${value}\n`,{s:value});
  yes('main整数変数を値渡し',program(undefined,'a,b','int a=2,b=5;'),'s = 7\n',{a:2,b:5,s:7});
  yes('mainと同名a/b/waの分離',program('int wa;\na=a+10;\nb=b+20;\nwa=a+b;\nreturn wa;','a,b','int a=2,b=5,wa=123;'),'s = 37\n',{a:2,b:5,wa:123,s:37});
  yes('2回呼出・フレーム再初期化',main('int s,t;\ns=kasan(2,5);\nt=kasan(-2,5);\nprintf("%d %d",s,t);')+definition('int wa;\nwa=a+b;\nreturn wa;'),'7 3',{s:7,t:3});
  yes('直接return式',program('return a+b;'),'s = 7\n');
  yes('callee return 0でmain継続',program('return 0;'),'s = 0\n',{s:0});
  yes('return後の値依存エラーは実行しない',program('return a+b;\na=1/0;'),'s = 7\n');
  yes('main return後を実行しない',textbook.replace('    return 0;','    return 0;\n    printf("WRONG");'),'s = 7\n');
  yes('先行定義・プロトタイプなし',definition('return a+b;')+main('int s;\ns=kasan(2,5);\nprintf("%d",s);').replace('int kasan(int a,int b);\n',''),'7');
  yes('宣言と定義の仮引数名が異なる',textbook.replace('int kasan(int a, int b);','int kasan(int x, int y);'),'s = 7\n');
  yes('局所複数宣言の左から評価',program('int x=a,y=x+b;\nreturn y;'),'s = 7\n');
  yes('局所int初期化の既存型変換',program('int x=1.9;\nreturn x;'),'s = 1\n',{s:1});
  yes('局所int代入の既存型変換',program('int x;\nx=2.9;\nreturn x;'),'s = 2\n',{s:2});
  yes('C文字定数は既存評価器でint',program("return 'A';"),'s = 65\n',{s:65});
  yes('未呼出定義は評価しない',main('int s=7;\nprintf("%d",s);')+definition('return 1/0;'),'7');
  yes('コメント・擬似関数・括弧',program('/* } int fake(int x,int y){ */\nint wa;\nwa=a/* ) ; */+b; // return 999;\nreturn wa;'),'s = 7\n');
  yes('CRLF位置',textbook.replace(/\n/g,'\r\n'),'s = 7\n');
  yes('Unicodeコメントと元位置','/* 日本語\nコメント */\n'+textbook,'s = 7\n');
  yes('文字列の擬似関数とセミコロン',program('return a+b;','2,5','','printf("f(int a,int b){return 8;} = %d\\n",s);'),'f(int a,int b){return 8;} = 7\n');
  yes('文字定数の括弧',program("int x='(';\nreturn a+b;"),'s = 7\n');
  yes('main既存printfの複数型',program('return a+b;','2,5',"float f=1.5f;\ndouble d=2.25;\nchar c='A';",'printf("%d %.1f %.2lf %c",s,f,d,c);'),'7 1.5 2.25 A',{s:7,f:1.5,d:2.25,c:65});
  yes('別の2関数・main直下呼出',main('int s,t;\ns=kasan(2,5);\nt=other(9,2);\nprintf("%d %d",s,t);').replace('int main','int other(int x,int y);\nint main')+definition('return a+b;')+'int other(int x,int y){\nreturn x-y;\n}','7 7',{s:7,t:7});
  for(const name of ['constructor','__proto__','toString','hasOwnProperty']){
    yes('局所・mainの特殊識別子 '+name,program('int '+name+'=a+b;\nreturn '+name+';','2,5','int '+name+'=42;'),'s = 7\n',{[name]:42,s:7});
    yes('関数名の特殊識別子 '+name,textbook.replace(/kasan/g,name),'s = 7\n');
  }
  for(let i=-8;i<=8;i++){
    yes('優先順位 '+i,program('return a+b*3; ',i+',5'),`s = ${i+15}\n`,{s:i+15});
    yes('括弧 '+i,program('return (a+b)*3; ',i+',5'),`s = ${(i+5)*3}\n`,{s:(i+5)*3});
    yes('整数除算 '+i,program('return a/b;',i+',3'),`s = ${Math.trunc(i/3)}\n`,{s:Math.trunc(i/3)});
    yes('剰余 '+i,program('return a%b;',i+',3'),`s = ${i%3}\n`,{s:i%3});
  }
  no('未初期化引数',program(undefined,'a,5','int a;'),{unchanged:99,callCount:0});
  yes('float実引数をint仮引数へ変換',program(undefined,'a,5','float a=2.0f;'),'s = 7\n',{a:2,s:7});
  no('char引数・暗黙変換禁止',program(undefined,'a,5',"char a='A';"),{unchanged:99,callCount:0});
  for(const expr of ['1/0','a/0','a%0','9007199254740991+1','9007199254740991*2','wa','mainOnly','a+'])no('returnエラー '+expr,program((expr==='wa'?'int wa;\n':'')+'return '+expr+';','2,5','int mainOnly=42;'),expr==='a+'?{callCount:0}:{unchanged:99});
  yes('int戻り型へ小数を切捨て',program('return 1.5;'),'s = 1\n',{s:1});
  no('局所代入の0除算',program('int wa=4;\nwa=a/0;\nreturn wa;'),{unchanged:99});
  no('局所宣言の未初期化',program('int wa;\nint x=wa;\nreturn x;'),{unchanged:99});
  no('局所未宣言代入',program('wa=a+b;\nreturn wa;'),{unchanged:99});
  no('returnなし',program('int wa=a+b;'));
  no('return空式',program('return;'));
  no('return不正式',program('return a+b'));
  no('引数名と局所名の衝突',program('int a=3;\nreturn a;'));
  no('局所再宣言',program('int x;\nint x;\nreturn 1;'));
  for(const args of ['', '2', '2,5,8', 'a+1,5', 'kasan(2,5),5', 'a++,5', 'a[0],5','&a,5','0x2,5','9007199254740992,0'])no('不正実引数 '+args,program(undefined,args,'int a=2;'));
  yes('double実引数をint仮引数へ変換',program(undefined,'2.5,5'),'s = 7\n',{s:7});
  no('未宣言代入先',textbook.replace('    int s;\n',''));
  no('非int代入先',textbook.replace('    int s;','    float s;'));
  no('非int戻り型',textbook.replace('int kasan','float kasan'));
  yes('float仮引数とint仮引数',textbook.replace(/int a, int b/g,'float a, int b'),'s = 7\n');
  no('署名不一致',textbook.replace('int kasan(int a, int b);','int kasan(int a);'));
  no('未定義',textbook.slice(0,textbook.indexOf('\nint kasan(int a, int b){')));
  no('先行宣言なし',textbook.replace('int kasan(int a, int b);\n',''));
  no('main重複',textbook+'\nint main(void){return 0;}');
  no('定義重複',textbook+definition('return a+b;'));
  no('未閉鎖コメント',textbook+'/*');
  no('未完成コード','int main(void){\nint kasan(int a,');
  yes('教材06(2)分岐return',difference,'',{s:3});
  yes('サブ関数直下のfor',program('for(a=0;a<2;a++){b=b+1;}\nreturn b;'),'s = 7\n');
  yes('サブ関数の条件付きreturn',program('if(a<b){return b-a;}\nreturn a;', '2,5'),'s = 3\n',{s:3});
  yes('サブ関数直下のwhileと引数の分離',program('while(a<b){a=a+1;}\nreturn a;','a,b','int a=2,b=5;'),'s = 5\n',{a:2,b:5,s:5});
  const singleWhileName = 'サブ関数の単一文whileと波括弧付きwhileの等価実行';
  yes(singleWhileName,program('while(a<2)a=a+1;\nreturn a;'),'s = 2\n',{s:2});
  for(const body of ['int x[2]={1,2};\nreturn a;', 'scanf("%d",a);\nreturn a;', 'if(a){printf("x");}\nreturn a;', 'return kasan(a,b);', 'return other(a,b);', 'return a;\nprintf("%q",a);','{int x;}\nreturn a;', 'static int x=1;\nreturn x;', 'return sizeof(a);'])no('サブ関数未対応 '+body,program(body));
  yes('右辺式で1回呼出',main('int s;\ns=1+kasan(2,5);')+definition('return a+b;'),'',{s:8});
  yes('初期化式の呼出',main('int s=kasan(2,5);')+definition('return a+b;'),'');
  yes('printf引数の呼出',main('int s=7;\nprintf("%d",kasan(2,5));')+definition('return a+b;'),'7');
  for(const statement of ['if(1){\ns=kasan(2,5);\n}','for(s=0;s<1;s++){\ns=kasan(2,5);\n}'])no('対応外main呼出形 '+statement,main('int s;\n'+statement)+definition('return a+b;'));
  no('グローバル変数','int g=4;\n'+textbook);
  no('マクロ','#define X 2\n'+textbook);
  no('mainのscanf未接続',program(undefined,'2,5','int a;\nscanf("%d",&a);'));
  no('main配列・関数コア範囲外',program(undefined,'2,5','int a[2]={1,2};'));
  no('printf型不一致',program('return a+b;','2,5','','printf("%f",s);'));
  no('printf引数不足',program('return a+b;','2,5','','printf("%d %d",s);'));
  no('printf%%維持',program('return a+b;','2,5','','printf("100%%");'));
  no('main一般return禁止',textbook.replace('    return 0;','    return 7;'));
  no('長過ぎるソース',' '.repeat(60001),{status:'safety-stop'});
  no('式深さ保護',program('return '+'('.repeat(33)+'a'+')'.repeat(33)+';'),{status:'safety-stop'});
  no('式長さ保護',program('return '+'1+'.repeat(1100)+'1;'),{status:'safety-stop'});
  no('式トークン数保護',program('return '+'a+'.repeat(130)+'a;'),{status:'safety-stop'});
  no('静的文数保護',program('return a+b;','2,5','int x;\n'+'x=1;\n'.repeat(2001)),{status:'safety-stop'});
  no('識別子長さ保護',program('int '+'x'.repeat(129)+';\nreturn a;'),{status:'safety-stop'});
  no('フレーム変数数保護',program(Array.from({length:127},(_,i)=>'int x'+i+';').join('\n')+'\nreturn a;'),{status:'safety-stop',unchanged:99});
  const calls=n=>main('int s;\n'+Array.from({length:n},()=> 's=kasan(2,5);').join('\n')+'\nprintf("%d",s);')+definition('return a+b;');
  yes('100呼出の上限内',calls(100),'7');
  no('101呼出の停止',calls(101),{status:'safety-stop',callCount:100});
  no('snapshot予算停止',main('int s;\n'+Array.from({length:100},()=> 's=kasan(2,5);').join('\n'))+definition(Array.from({length:100},(_,i)=>'int v'+i+'=1;').join('\n')+'\nreturn a+b;'),{status:'safety-stop'});
  no('STEP予算停止',main('int s=99;\n'+Array.from({length:100},(_,i)=> 's=kasan('+i+',0);').join('\n'))+definition('int x=0;\n'+Array.from({length:60},()=> 'x=x+1;').join('\n')+'\nreturn a+b;'),{status:'safety-stop'});
  const bigPrint='printf("'+Array(1000).fill('%.20lf').join('')+'",'+Array(1000).fill('d').join(',')+');';
  no('出力文字数保護',main('double d=1.5;\n'+Array(3).fill(bigPrint).join('\n'))+definition('return a+b;'),{status:'safety-stop'});
  no('出力snapshot予算保護',main('double d=1.5;\nint s=0;\n'+bigPrint+'\n'+'s=s+1;\n'.repeat(120))+definition('return a+b;'),{status:'safety-stop'});
  const run=core=>{
    const rows=[],record=(name,fn)=>{try{const detail=fn();if(detail===false)throw Error('condition false');rows.push({name,pass:true});}catch(e){rows.push({name,pass:false,error:String(e.stack||e)});}};
    const ensure=(ok,message)=>{if(!ok)throw Error(message);};
    const value=(r,name)=>r.variables.find(v=>v.name===name)?.value;
    for(const t of cases)record(t.name,()=>{
      const r=core.execute(t.code);ensure(r.ok===t.ok,JSON.stringify({expected:t.ok,status:r.status,diagnostics:r.diagnostics}));
      ensure(!r.diagnostics.some(d=>d.code==='CORE_INTERNAL_ERROR'),'unexpected implementation exception');
      ensure(r.steps.every((s,i)=>s.step===i+1&&s.lineNo>=1&&s.lineNo<=t.code.split('\n').length),'sequence or original line');
      if(t.ok){ensure(r.output===t.output,'output '+JSON.stringify(r.output));for(const [name,expected]of Object.entries(t.values))ensure(value(r,name)===expected,'main '+name);ensure(!r.diagnostics.length,'success diagnostics');}
      if(t.name===singleWhileName){
        const braced=core.execute(program('while(a<2){a=a+1;}\nreturn a;'));
        ensure(braced.status==='completed'&&r.status===braced.status,'while completion');
        ensure(r.output===braced.output&&value(r,'s')===value(braced,'s'),'while equivalence');
        const conditionLine=t.code.split('\n').indexOf('while(a<2)a=a+1;')+1;
        for(const observed of [r,braced]){
          const conditions=observed.steps.filter(step=>step.functionEvent==='loop-condition');
          const returned=observed.steps.find(step=>step.functionEvent==='return');
          ensure(conditions.length===1&&conditions[0].lineNo===conditionLine&&conditions[0].loopDecision.next==='exit','while condition and source line');
          ensure(!observed.steps.some(step=>step.functionEvent==='assign'&&step.lineNo===conditionLine),'false while body executed');
          ensure(returned?.lineNo===conditionLine+1&&returned.returnValue===2,'callee return value and source line');
        }
      }
      if(t.unchanged!==undefined)ensure(value(r,'s')===t.unchanged,'failed callee overwrote target');
      if(t.status)ensure(r.status===t.status,'status '+r.status);
      if(t.callCount!==undefined)ensure(r.metrics.calls===t.callCount,'call count');
      ensure(r.steps.every(s=>new Set(s.scopesAtStep.flatMap(f=>f.variables.map(v=>v.key))).size===s.scopesAtStep.reduce((n,f)=>n+f.variables.length,0)),'scope+name collisions');
    });
    record('時系列・呼出/値渡し/return/復帰/printf',()=>{
      const r=core.execute(textbook),events=r.steps.map(s=>s.functionEvent);
      ensure(events.join(',')==='declare,call,arguments,declare,assign,return,return-assign,printf,program-end',events.join(','));
      const callee=r.steps.find(s=>s.functionEvent==='arguments').scopesAtStep[1];ensure(callee.variables.map(v=>v.value).join(',')==='2,5','argument values');
      ensure(r.steps.find(s=>s.functionEvent==='declare'&&s.functionName==='kasan').scopesAtStep[1].variables.find(v=>v.name==='wa').initialized===false,'local uninitialized');
      ensure(r.steps.find(s=>s.functionEvent==='return').returnValue===7,'return value');
      ensure(r.variables.length===1&&r.variables[0].name==='s','local leaked to main');
    });
    record('元行・元range・callLineNo',()=>{
      const r=core.execute(textbook),returnStep=r.steps.find(s=>s.functionEvent==='return');
      ensure(returnStep.lineNo===14&&returnStep.callLineNo===6,'original line numbers');
      ensure(textbook.slice(returnStep.range.start.offset,returnStep.range.end.offset).trim()==='return wa;','source range');
      ensure(returnStep.range.start.column===5,'UTF-16 column');
    });
    record('2回呼出ID・初期化・過去snapshot',()=>{
      const r=core.execute(cases.find(t=>t.name.startsWith('2回呼出')).code),entries=r.steps.filter(s=>s.functionEvent==='arguments'),locals=r.steps.filter(s=>s.functionEvent==='declare'&&s.functionName==='kasan');
      ensure(entries.length===2&&entries[0].callId!==entries[1].callId&&entries[0].scopeId!==entries[1].scopeId,'call identity');
      ensure(locals.every(s=>s.scopesAtStep[1].variables.find(v=>v.name==='wa').initialized===false),'local reset');
      const returns=r.steps.filter(s=>s.functionEvent==='return');ensure(returns[0].returnValue===7&&returns[1].returnValue===3,'independent return');
      const old=JSON.stringify(r.steps[entries.indexOf(entries[0])]);returns[1].scopesAtStep[1].variables[0].value=999;
      ensure(returns[0].scopesAtStep[1].variables[0].value===2,'snapshot value sharing');ensure(JSON.stringify(r.steps[0])===old,'unrelated past mutation');
    });
    record('出力snapshotの因果順と往復',()=>{
      const r=core.execute(textbook);ensure(r.steps.slice(0,-2).every(s=>s.outputAtStep===''),'future printf leaked');ensure(r.steps.at(-2).outputAtStep==='s = 7\n','printf step');
      const forward=r.steps.map(s=>JSON.stringify(s));ensure(forward.join('|')===[...r.steps].reverse().map(s=>JSON.stringify(s)).reverse().join('|'),'past traversal');
    });
    record('返却データの外部変更が次の実行を汚染しない',()=>{const a=core.execute(textbook);a.variables[0].value=999;a.steps[0].scopesAtStep[0].variables[0].value=111;const b=core.execute(textbook);ensure(value(b,'s')===7&&b.steps[0].scopesAtStep[0].variables[0].initialized===false,'run data sharing');});
    record('失敗の呼出元と原因行',()=>{const code=program('return a/0;'),r=core.execute(code);ensure(r.diagnostics[0].lineNo===code.split('\n').findIndex(x=>x==='return a/0;')+1,'cause line');ensure(r.diagnostics[0].callLineNo===code.split('\n').findIndex(x=>x.startsWith('s=kasan'))+1,'call site');ensure(r.steps.at(-1).functionName==='kasan'&&value(r,'s')===99,'failure frame');});
    record('事前拒否でも署名・呼出位置を追跡',()=>{for(const name of ['署名不一致','未定義','サブ関数未対応 scanf("%d",a);\nreturn a;']){const t=cases.find(t=>t.name===name),r=core.execute(t.code),callLine=t.code.split('\n').findIndex(x=>/s\s*=\s*kasan/.test(x))+1;ensure(r.diagnostics[0].callLineNo===callLine,name+' call origin');ensure(r.steps.length===1&&r.metrics.calls===0,'prevalidation executed code');}});
    record('非文字列は明示停止',()=>{for(const x of [null,42,{},undefined])ensure(!core.execute(x).ok,'source type');});
    record('決定性とJSON互換',()=>ensure(JSON.stringify(core.execute(textbook))===JSON.stringify(core.execute(textbook)),'nondeterministic report'));
    record('位置metadataの非共有',()=>{const r=core.execute(cases.find(t=>t.name.startsWith('2回呼出')).code),s=r.steps.filter(s=>s.functionEvent==='return');const line=s[1].range.start.line;s[0].range.start.line=999;ensure(s[1].range.start.line===line,'range shared');});
    record('暫定安全予算の上限内で停止記録を残す',()=>{for(const t of cases.filter(t=>t.status==='safety-stop')){const r=core.execute(t.code);ensure(r.steps.at(-1).functionEvent==='safety-stop'&&r.steps.length<=core.limits.steps,'unbounded terminal record');ensure(r.metrics.snapshotCells<=core.limits.snapshotCells+core.limits.variablesPerFrame*2,'snapshot reserve');ensure(r.metrics.outputSnapshotCharacters<=core.limits.outputSnapshotCharacters+core.limits.outputCharacters,'output reserve');}});
    record('安全停止で未復帰の呼出結果を代入しない',()=>{const r=core.execute(cases.find(t=>t.name==='STEP予算停止').code),returned=r.steps.filter(s=>s.functionEvent==='return-assign');ensure(value(r,'s')===returned.at(-1).returnValue,'uncommitted return value');ensure(returned.length<r.metrics.calls,'current call unexpectedly committed');});
    return {total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length,rows};
  };
  return {run,cases,examples:{textbook,difference,twice:cases.find(t=>t.name.startsWith('2回呼出')).code,error:program('return a/0;')}};
})();
if(typeof module==='object'&&module.exports)module.exports=FunctionExecutionCoreTests;
