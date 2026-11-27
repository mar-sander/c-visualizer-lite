'use strict';
// L-TRACE1 function-parity sources, with identical strings and corrected assertions.
const {fnMain}=require('./engine.cjs');
const vars=Array.from({length:128},(_,i)=>'v'+i+'='+i).join(',');
const assignments=Array.from({length:340},(_,i)=>'v0='+(i+1)+';').join('\n');
const prints=Array(64).fill('printf("'+('%64d'.repeat(16))+'",'+Array(16).fill(0).join(',')+');').join('\n');
const originals=[
  {id:'call-limit',code:fnMain('int f(int x){return x+1;}','int x=0;\n'+Array(101).fill('x=f(x);').join('\n'))},
  {id:'snapshot-terminal-uncommitted-value',code:fnMain('int f(int x){return x;}','int '+vars+';\n'+assignments+'\nv0=f(v0);')},
  {id:'output-terminal-uncommitted-value',code:fnMain('int f(void){return 1;}','int x;\nx=f();\n'+prints)},
  {id:'input-wait-function-route',code:fnMain('int f(int x){return x;}','int x,y;\nscanf("%d",&x);\ny=f(x);')}
];
module.exports={originals};
