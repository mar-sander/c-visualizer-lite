'use strict';
const {fnMain}=require('./engine.cjs');
const SEED=0x64fa2026;
function generate(){
  let seed=SEED;
  const rand=(lo,hi)=>{
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return lo+(seed>>>0)%(hi-lo+1);
  };
  const typed=(fn,body,answer,final,extra={})=>({code:fnMain(fn,body),answer,final,status:'completed',input:'',...extra});
  const integer=(fn,body,value,extra={})=>typed(fn,body+'\nprintf("%d",y);',String(value),{y:value},extra);
  const variable=(name,value,type='int')=>type+' '+name+'='+value+';\n';
  const factories={
    sum(){
      const a=rand(-250,250),b=rand(-250,250);
      return integer('int f(int p,int q){return p+q;}',variable('x',a)+'int y;\ny=f(x,'+b+');',a+b);
    },
    branch(){
      const a=rand(-250,250),b=rand(-250,250),bias=rand(0,20),answer=Math.abs(a-b)+bias;
      return integer('int f(int a,int b){if(a>b){return a-b+'+bias+';}else{return b-a+'+bias+';}}',
        variable('x',a)+'int y;\ny=f(x,'+b+');',answer,{branch:a>b});
    },
    successive(){
      const a=rand(-250,250),b=rand(1,9),d=rand(0,30),answer=(a*b+d)*b+d;
      return integer('int f(int x){int t=x*'+b+',u=t+'+d+';\nreturn u;}',
        variable('x',a)+'int mid,y;\nmid=f(x);\ny=f(mid);',answer,{calls:2});
    },
    typed(){
      const a=rand(-200,200),b=rand(-200,200),real=a<0?a-0.75:a+0.75;
      return integer('double f(int x,double z){return x+z+0.25;}',
        variable('x',real.toFixed(2),'double')+'int y;\ny=f(x,'+b+'.5);',
        Math.trunc(a+Number(b+'.5')+0.25));
    },
    double(){
      const a=rand(-800,800),b=rand(-800,800),x=a/4,z=b/4;
      const value=x+z+0.25;
      return typed('double f(double x,double z){return x+z+0.25;}',
        variable('x',x.toFixed(2),'double')+'double y;\ny=f(x,'+z.toFixed(2)+');\nprintf("%.2f",y);',value.toFixed(2),{y:value});
    },
    math(){
      const a=rand(-250,250),b=rand(-250,250);
      const t=integer('int f(int x,int y){return (int)cos(0.0)+x+y;}',
        variable('x',a)+'int y;\ny=f(x,'+b+');',a+b+1);
      return {...t,code:'#include <math.h>\n'+t.code};
    },
    input(){
      const a=rand(-1000,1000),b=rand(-1000,1000);
      return typed('int f(int x,int z){return x-z;}',
        'int x,z,y;\nprintf("a  ");\nscanf("%d",&x);\nscanf("%d",&z);\ny=f(x,z);\nprintf("%d",y);',
        'a  '+(a-b),{x:a||0,z:b||0,y:a-b},{input:'\r\n '+a+' \r\n\r\n'+b, consumed:2});
    },
    waitFirst(){
      const a=rand(-40000,40000),bias=rand(1,5);
      return typed('int f(int x){return x+'+bias+';}',
        variable('tag',a)+'int x;\nprintf("tag=%d:",tag);\nscanf("%d",&x);\nx=f(x);',
        'tag='+a+':',{tag:a,x:null},{status:'waiting-input',wait:1,consumed:0,input:'\n \n'});
    },
    waitSecond(){
      const a=rand(-1000,1000),b=rand(-25,25),bias=rand(1,8);
      return typed('int f(int x,int z){return x-z+'+bias+';}',
        variable('y',b)+'int x,z;\nscanf("%d",&x);\nprintf("%d / %d ",x,y);\nscanf("%d",&z);\ny=f(x,z);',
        a+' / '+b+' ',{y:b,x:a,z:null},{status:'waiting-input',wait:2,consumed:1,input:'\r\n'+a+'\r\n '});
    },
    error(){
      const a=rand(-250,250),b=rand(-250,250),start=a+b;
      return typed('int f(int p,int q){int v=p+q;\nv=v/0;\nreturn v;}',
        variable('x',a)+'int y=9;\nprintf("x=%d",x);\ny=f(x,'+b+');\nprintf("WRONG");',
        'x='+a,{x:a,y:9},{status:'error',diagnostic:'EXPRESSION_VALUE',local:start});
    },
    capFrame(){
      const a=rand(-250,250),b=rand(-250,250),shift=rand(0,40),bias=rand(1,10);
      return typed('int f(int p,int q){int a=p+q,b=a+'+bias+';\nb=b+'+shift+';\nreturn b;}',
        variable('x',a)+'int y=7;\nprintf("Σ:%d:",x);\ny=f(x,'+b+');\nprintf("after=%d",y);',
        'Σ:'+a+':after='+(a+b+bias+shift),{x:a,y:a+b+bias+shift},{cap:true});
    },
    capOutput(){
      const a=rand(-200,200),b=rand(-200,200),width=rand(2,15);
      const field=String(a+b).padStart(width,' ');
      return typed('int f(int x,int z){return x+z;}',
        variable('x',a)+'int y=7;\nprintf("x=%d\\n",x);\ny=f(x,'+b+');\nprintf("v=%'+width+'d\\t😀",y);\nprintf(" END");',
        'x='+a+'\nv='+field+'\t😀 END',{x:a,y:a+b},{cap:true});
    }
  };
  const seen=new Set(), corpus=[];
  for(const [family,maker] of Object.entries(factories)){
    let count=0;
    while(count<100){
      const candidate=maker(),key=JSON.stringify([candidate.code,candidate.input]);
      if(seen.has(key)) continue;
      seen.add(key);
      const index=count++;
      corpus.push({id:family+'/'+String(index).padStart(3,'0'),family,index,
        native:['sum','branch','successive','typed','double','math'].includes(family) && index%2===0,
        ...candidate});
    }
  }
  return corpus;
}
module.exports={SEED,generate};
