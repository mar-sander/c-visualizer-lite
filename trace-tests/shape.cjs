'use strict';
// Compatibility adapter for TRACE0's unchanged, independently authored expectations.
function shape(core,log,columns=[]){
  const statements=core.project(log).rows.map(e=>({...e,input:e.input?
    {...e.input,rawInput:e.input.raw,inputLineIndex:e.input.lineIndex}:undefined}));
  const finalCells=new Map();
  for(const event of statements) for(const write of event.writes||[]){
    finalCells.set(write.id,{id:write.id,name:write.name,type:write.type,...write.after});
  }
  return {statements,finalCells:[...finalCells.values()],execution:log.execution,coverage:log.coverage,
    stdoutPrefix:statements.filter(e=>e.kind==='printf').map(e=>e.stdout).join(''),
    loops:statements.filter(e=>e.kind==='loop-enter'),
    iterations:core.project(log,{table:'loops',columns}).rows.map(row=>({...row,
      source:row.source.kind+':'+row.source.header,entered:row.iteration!==null}))};
}
module.exports={shape};
