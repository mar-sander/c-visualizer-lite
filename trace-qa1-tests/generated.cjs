'use strict';
const {main,fnMain}=require('../trace-tests/engine.cjs');
const SEED=0x711ace25;
const assign=(id,...values)=>({id:'main:'+id,values});
const printed=(format,args)=>'printf("'+format+'",'+args+');';
const forLoop=(header,body)=>'for('+header+'){\n'+body+'\n}';
const whileLoop=(test,body)=>'while('+test+'){\n'+body+'\n}';
const branch=(test,yes,no)=>'if('+test+'){\n'+yes+'\n}else{\n'+no+'\n}';
const intCell=(name,value)=>({name,type:'int',value});
const normal=(body,output,values,rest={})=>({code:main(body),output,values,...rest});
const sub=(definition,body,output,values,rest={})=>({route:'function',code:fnMain(definition,body),output,values,...rest});
const list=n=>Array.from({length:n},(_,i)=>i);
const progression=(a,n,change)=>list(n).reduce(values=>[...values,change(values.at(-1),values.length-1)],[a]);

const families={
  scalar(a,b,n) {
    const x=a-b,y=x*n;
    return normal('int x='+a+',y;\nx=x-('+b+');\ny=x*'+n+';\nx=x;\n'+printed('%d:%d','x,y'),x+':'+y,{x,y},
      {writes:[assign('x',a,x,x)],native:[intCell('x',x),intCell('y',y)]});
  },
  signedArithmetic(a,b,n) {
    const x=Math.trunc(a/n)||0,y=a%n||0;
    return normal('int q='+a+',d='+n+',r;\nr=q%d;\nq=q/d;\nr=r+('+b+');\n'+printed('%d,%d','q,r'),
      x+','+(y+b),{q:x,r:y+b},{writes:[assign('q',a,x),assign('r',null,y,y+b)]});
  },
  ascending(a,b,n) {
    const sums=progression(a,n,(v,i)=>v+b+i),s=sums.at(-1);
    return normal('int i,s='+a+';\n'+forLoop('i=0;i<'+n+';i++','s=s+i+('+b+');')+'\n'+printed('%d','s'),String(s),{i:n,s},
      {writes:[assign('s',...sums)],loops:sums.map((v,i)=>({at:v,after:sums[i+1],update:sums[i+1]})),loopColumn:'s',
        native:[intCell('s',s),intCell('i',n)]});
  },
  descending(a,b,n) {
    const sums=progression(a,n,(v,i)=>v+b+n-i),s=sums.at(-1);
    return normal('int i='+n+',s='+a+';\n'+whileLoop('i>0','s=s+i+('+b+');\ni--;')+'\n'+printed('%d','s'),String(s),{i:0,s},
      {writes:[assign('s',...sums)],loops:sums.map((v,i)=>({at:v,after:sums[i+1]})),loopColumn:'s'});
  },
  nested(a,b,n) {
    const outer=n%5,inner=Math.abs(b)%6;
    const sums=progression(a,outer*inner,(v,k)=>v+Math.trunc(k/inner)-k%inner);
    const s=sums.at(-1);
    return normal('int i,j=0,s='+a+';\n'+forLoop('i=0;i<'+outer+';i++',forLoop('j=0;j<'+inner+';j++','s=s+i-j;'))+
      '\n'+printed('%d','s'),String(s),{s,i:outer,j:outer ? inner : 0},{writes:[assign('s',...sums)],loopCount:outer+1+outer*(inner+1)});
  },
  loopBreak(a,b,n) {
    const stop=n%7,increment=b||1;
    const sums=progression(a,stop,v=>v+increment);
    const s=sums.at(-1);
    return normal('int i,s='+a+';\n'+forLoop('i=0;i<10;i++','if(i=='+stop+'){\nbreak;\n}\ns=s+('+increment+');')+
      '\n'+printed('%d','s'),String(s),{s,i:stop},{writes:[assign('s',...sums)],loopCount:stop+1,exit:'break'});
  },
  arrayPair(a,b,n) {
    const x=a+b,y=x*b;
    return normal('int a[3]={'+a+','+b+'};\nint b[2]={'+n+',2};\nint i=0,j=1,x;\na[i]=a[i]+a[j];\nx=a[i]*a[j];\na[2]=x;\n'+
      printed('%d,%d','a[i],b[i]'),x+','+n,{'a[0]':x,'a[1]':b,'a[2]':y,'b[0]':n,x:y},
      {writes:[assign('a[0]',a,x),assign('a[2]',0,y)],access:['a:0:read','a:1:read','a:0:write']});
  },
  arrayPartial(a,b,n) {
    return normal('int a[3];\nint x='+a+',j=1;\na[j]='+b+';\nx=a[j]+('+n+');\n'+printed('%d','x'),String(b+n),
      {'a[0]':null,'a[1]':b,'a[2]':null,x:b+n},{writes:[assign('a[1]',null,b)]});
  },
  indexExpression(a,b,n) {
    return normal('int a[4]={'+a+','+b+','+n+',0};\nint i=1,x;\na[i+2]=a[i-1]+a[i+1];\nx=a[i+2];\n'+printed('%d','x'),
      String(a+n),{'a[3]':a+n,x:a+n},{access:['a:0:read','a:2:read','a:3:write']});
  },
  branchEither(a,b,n) {
    const x=a<b ? a+n : b-n;
    return normal('int x='+a+',y='+b+';\n'+branch('x<y','x=x+'+n+';','x=y-'+n+';')+'\n'+printed('%d','x'),
      String(x),{x,y:b},{decisions:[a<b],writes:[assign('x',a,x)]});
  },
  branchChain(a,b,n) {
    const x=a<-40 ? b : a>40 ? n : -n;
    return normal('int a='+a+',x;\nif(a<-40){\nx='+b+';\n}else if(a>40){\nx='+n+';\n}else{\nx=-'+n+';\n}\n'+printed('%d','x'),
      String(x),{a,x},{decisions:a<-40?[true]:[false,a>40]});
  },
  mixedTypes(a,b,n) {
    const code=(Math.abs(a)%26)+65;
    const f=Math.fround(b/8),d=f+a/4;
    return normal('int x='+a+';\nchar c='+code+';\nfloat f=('+b+')/8.0f;\ndouble d=f+x/4.0;\n'+printed('%c:%.3f','c,d'),
      String.fromCharCode(code)+':'+d.toFixed(3),{c:code,f,d,x:a},{native:[{name:'c',type:'char',value:code},{name:'d',type:'double',value:d}]});
  },
  castMath(a,b,n) {
    const f=b/4,y=Math.trunc(f)||0,x=a+y+n;
    return normal('double f=('+b+')/4.0;\nint x='+a+',y;\ny=(int)f;\nx=(int)(cos(0.0)*x)+y+'+n+';\n'+printed('%d','x'),
      String(x),{x,y,f},{requiresMath:true});
  },
  integerInput(a,b,n) {
    const raw=' '+(a>=0?'+':'')+a+' \t',raw2=' '+b+' ';
    return normal('int x,y,z='+n+';\nprintf("A: ");\nscanf("%d",&x);\nprintf("B:\\t");\nscanf("%d",&y);\nz=x+y+z;\n'+
      printed('%d','z'), 'A: B:\t'+(a+b+n),{x:a,y:b,z:a+b+n},{input:'\n'+raw+'\n\n'+raw2,
        reads:[[raw,1,1],[raw2,3,2]]});
  },
  typedInput(a,b,n) {
    const ch=['\t',' ','X','Z'][n%4],vf=b/4,vd=a/8;
    return normal('float f;\ndouble d;\nchar c;\nscanf("%c",&c);\nscanf("%f",&f);\nscanf("%lf",&d);\n'+printed('%.3f:%.3f','f,d'),
      vf.toFixed(3)+':'+vd.toFixed(3),{c:ch.charCodeAt(0),f:vf,d:vd},{input:ch+'\n'+vf+'\n\n'+vd,
        reads:[[ch,0,1],[String(vf),1,2],[String(vd),3,3]]});
  },
  inputWaitError(a,b,n) {
    const valid=n%2===0,code='int x='+a+',y;\nprintf("PRE ");\nscanf("%d",&x);\nprintf("%d",x);\nscanf("%d",&y);\nprintf("BAD");';
    return normal(code,'PRE '+b,{x:b,y:null},{input:String(b)+'\n'+(valid?'':'bad'),execution:valid?'waiting-input':'error',
      reads:[[String(b),0,1]]});
  },
  functionReturn(a,b,n) {
    const x=a-b+n;
    return sub('int f(int a,int b,int n){int q=a-b;return q+n;}','int x;\nx=f('+a+','+b+','+n+');\n'+printed('%d','x'),
      String(x),{x},{native:[intCell('x',x)]});
  },
  functionLearnBranch(a,b,n) {
    const x=a>b ? a*n : b-n;
    return sub('int f(int a,int b,int n){if(a>b){return a*n;}else{return b-n;}}',
      'int x;\nx=f('+a+','+b+','+n+');\n'+printed('%d','x'),String(x),{x});
  },
  functionChain(a,b,n) {
    const x=a+b,y=x+n,z=y+b;
    return sub('int f(int a,int b){int x=a+b;return x;}',
      'int x=0,y=0,z=0;\nx=f('+a+','+b+');\ny=f(x,'+n+');\nz=f(y,'+b+');\n'+printed('%d:%d:%d','x,y,z'),
      [x,y,z].join(':'),{x,y,z});
  },
  functionInput(a,b,n) {
    return sub('int f(int a,int b){return a-b;}','int x='+a+',y,z='+n+';\nscanf("%d",&x);\nscanf("%d",&y);\nz=f(x,y);\nprintf("BAD");','',
      {x:b,y:null,z:n},{input:String(b),execution:'waiting-input'});
  }
};
function generate() {
  let state=SEED;
  const draw=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0;};
  const tests=[];
  const unique=new Set();
  for(const [family,maker] of Object.entries(families)){
    let count=0;
    while(count<100){
      const test=maker((draw()%401)-200,(draw()%397)-198,1+draw()%12);
      const key=JSON.stringify([test.code,test.input]);
      if(unique.has(key)) continue;
      unique.add(key);
      tests.push({id:family+'/'+count++,family,...test});
    }
  }
  return tests;
}
module.exports={SEED,generate,normal,sub,assign,printed,forLoop,whileLoop,branch};
