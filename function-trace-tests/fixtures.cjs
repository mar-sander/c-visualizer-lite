'use strict';
const {program}=require('./engine.cjs');
const SEED=0x739f24c1;
const profiles=[
  {id:'zero-int',arity:0},{id:'zero-double',arity:0,returns:'double',store:'double'},
  {id:'one-int',arity:1},{id:'one-double-to-int',arity:1,doubles:true},
  {id:'two-explicit',arity:2,literals:true},{id:'two-mixed',arity:2,doubles:true,returns:'double',store:'double'},
  {id:'three-literals',arity:3,doubles:true,literals:true},{id:'three-args',arity:3,returns:'double'},
  {id:'four-int',arity:4},{id:'four-mixed',arity:4,doubles:true,literals:true,returns:'double',store:'double'},
  {id:'repeated',arity:2,repeat:'same'},{id:'distinct',arity:3,repeat:'distinct',doubles:true},
  {id:'same-name',arity:1,shadow:true,repeat:'same'}, {id:'double-branch',arity:2,doubles:true,branch:true,returns:'double',store:'double'},
  {id:'int-branch',arity:4,branch:true},{id:'cast-math',arity:1,math:true,returns:'double',store:'double'},
  {id:'negative-zero',arity:1,zero:true,returns:'double',store:'double'},
  {id:'io-complete',arity:2,io:'complete',doubles:true},
  {id:'io-wait',arity:3,io:'wait',repeat:'same'},
  {id:'io-error',arity:1,io:'error',returns:'double'}
];
const n0=value=>value||0;
const as=(value,type)=>type==='int'?n0(Math.trunc(value)):value;
const literal=(value,type)=>type==='int'?String(value):Object.is(value,-0)?'-0.0':Number.isInteger(value)?value+'.0':String(value);
const fmt=(value,type)=>type==='int'?String(value):Object.is(value,-0)?'-0.000':value.toFixed(3);
function sample(profile,a,b,c){
  const signature=profile.returns||'int',storage=profile.store||'int';
  const sourceVals=[a+(profile.doubles?.75:0),b,c+.5,a-b];
  const sourceTypes=sourceVals.map(n=>Number.isInteger(n)?'int':'double');
  const paramNames=['p','q','r','s'].slice(0,profile.arity);
  const paramTypes=paramNames.map((_,i)=>profile.doubles&&i%2===1?'double':'int');
  const parameters=paramNames.map((p,i)=>paramTypes[i]+' '+p).join(',')||'void';
  const mainNames=['p','q','r','s'];
  const values=paramNames.map((_,i)=>as(sourceVals[i],paramTypes[i]));
  const expression=paramNames.length?paramNames.join('+')+'+('+b+')':literal(a+c,signature);
  const base=(values.reduce((sum,v)=>sum+v,0)+(paramNames.length?b:a+c));
  const localType=profile.zero||profile.math||paramTypes.includes('double')||signature==='double'?'double':'int';
  const bodyExpression=profile.zero?'-0.0':profile.math?'(double)('+expression+')+cos(0.0)':expression;
  const localValue=profile.zero?-0:as(base+(profile.math?1:0),localType);
  const localName=profile.shadow?'dst':'z';
  const window=profile.branch?-(c%15):null;
  const trueBranch=localValue>window;
  const retExpression=profile.branch?(trueBranch?localName+'+2':localName+'-3'):localName;
  const returned=as(profile.branch?(trueBranch?localValue+2:localValue-3):localValue,signature);
  const callee=name=>signature+' '+name+'('+parameters+'){\n'+
    localType+' '+localName+';\n'+localName+'='+bodyExpression+';\n'+localName+'='+localName+';\n'+
    (profile.branch?'if('+localName+'>'+window+'){return '+localName+'+2;}else{return '+localName+'-3;}':'return '+localName+';')+'\n}';
  const definitions=callee('f')+(profile.repeat==='distinct'?'\n'+callee('g'):'');
  const declarations=sourceVals.map((v,i)=>sourceTypes[i]+' '+mainNames[i]+'='+literal(v,sourceTypes[i])+';');
  const args=paramNames.map((_,i)=>profile.literals?literal(sourceVals[i],sourceTypes[i]):mainNames[i]).join(',');
  const io=profile.io;
  const inputs=io?({complete:'\n  +'+(Math.abs(a)+1)+' \n\n -'+(Math.abs(b)+1)+' ', wait:' \t'+a+' ', error:a+'\n bad '})[io]:undefined;
  const beforeIO=io?['int in1,in2;','printf("  A\\t\\n");','scanf("%d",&in1);']:[];
  const afterIO=io?['printf("B ");','scanf("%d",&in2);']:[];
  const target2=profile.repeat?'\n'+storage+' second=0;\nsecond='+(profile.repeat==='distinct'?'g':'f')+'('+args+');':'';
  const targetValue=as(returned,storage);
  const format=storage==='int'?'%d':'%.3f';
  const body=[...declarations,storage+' dst=777;',...beforeIO,
    'dst=f('+args+');',...afterIO,target2,'printf("'+format+(target2?'|'+format:'')+'",dst'+(target2?',second':'')+');'].join('\n');
  const stdout=(io?'  A\t\nB ':'')+(io==='wait'||io==='error'?'':fmt(targetValue,storage)+(target2?'|'+fmt(targetValue,storage):''));
  const calls=1+(profile.repeat&&io!=='wait'&&io!=='error'?1:0);
  return {code:(profile.math?'#include <math.h>\n':'')+program(definitions,body),input:inputs,
    expected:{status:io==='wait'?'waiting-input':io==='error'?'error':'completed',output:stdout,calls,returnValue:returned,
      returnSource:profile.branch?as(trueBranch?localValue+2:localValue-3,localType):localValue,
      localName,localValue,bindings:values,targetValue,storage,retExpression,branch:profile.branch?trueBranch:null},
    native:!io&&!profile.zero};
}
function generate(){
  let state=SEED;
  function next(){state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0;}
  const known=new Set(),cases=[];
  for(const profile of profiles){
    for(let index=0;index<100;){
      const test=sample(profile,(next()%301)-150,(next()%397)-198,1+next()%25);
      const key=JSON.stringify([test.code,test.input]);
      if(known.has(key))continue;
      known.add(key);
      cases.push({id:profile.id+'/'+index++,family:profile.id,...test});
    }
  }
  return cases;
}
module.exports={SEED,generate};
