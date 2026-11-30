'use strict';
const fs=require('node:fs');
const {TextDecoder}=require('node:util');
const trace=require('../trace-core.js');
const [filename,table='statements',...columns]=process.argv.slice(2);
if(!filename) throw Error('Usage: node trace-tests/project-file.cjs TRACE.json statements|loops [main:i ...]');
const fd=fs.openSync(filename,'r');
try{
  const stat=fs.fstatSync(fd);
  if(!stat.isFile() || stat.size>trace.MAX_DOCUMENT_BYTES) throw Error('TRACE input file limit');
  const input=Buffer.alloc(stat.size+1);
  let read=0;
  while(read<input.length){
    const size=fs.readSync(fd,input,read,input.length-read,null);
    if(size===0) break;
    read+=size;
  }
  if(read!==stat.size) throw Error('TRACE input size changed');
  const json=new TextDecoder('utf-8',{fatal:true}).decode(input.subarray(0,read));
  console.log(JSON.stringify(trace.project(trace.parse(json),{table,columns}),null,2));
}finally{
  fs.closeSync(fd);
}
