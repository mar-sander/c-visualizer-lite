'use strict';
const strict=require('node:assert/strict');
function countedChecks() {
  let assertions=0;
  const counted=call=>function(...args){assertions++;return Reflect.apply(call,undefined,args);};
  const assert=counted(strict);
  for(const key of ['equal','deepEqual','throws']) assert[key]=counted(strict[key]);
  return {assert,count:()=>assertions};
}
module.exports={countedChecks};
