'use strict';
// Patch only a newly created research copy. SHA and isolated destination are mandatory.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const sha = 'f51a86d5fcd8319547c5fd991b10d5c5e27ab370';
if (process.argv.length !== 4) throw Error('usage: node prepare.cjs BASELINE NEW_DIRECTORY');
const base = fs.realpathSync(process.argv[2]);
const dest = path.resolve(process.argv[3]);
if (fs.existsSync(dest) || fs.realpathSync(path.dirname(dest)).startsWith(base + path.sep) ||
    fs.realpathSync(path.dirname(dest)) === base) throw Error('Research destination must be new and outside baseline');
const git = (...args) => execFileSync('git', ['-C', base, ...args], {encoding: 'utf8'});
if (git('rev-parse','HEAD').trim() !== sha || git('status','--porcelain').trim()) throw Error('Need clean frozen baseline');
const files = git('ls-files','-z').split('\0').filter(Boolean);
for (const name of files) {
  const target = path.join(dest,name);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.join(base,name),target);
}
function instrument(name, transform) {
  const target = path.join(dest,name);
  const raw = fs.readFileSync(target,'utf8');
  let code = raw.replace(/\r\n/g,'\n');
  function replace(before, after, count = 1) {
    if (code.split(before).length - 1 !== count) throw Error(name + ': unexpected anchor: ' + before);
    code = code.replaceAll(before, () => after);
  }
  transform(replace);
  fs.writeFileSync(target,raw.includes('\r\n') ? code.replaceAll('\n','\r\n') : code);
}
instrument('script.js', put => {
  put('function visualizeCodeUnchecked(){','function visualizeCodeUnchecked(){\n  const trace = globalThis.__traceResearch?.create("normal");');
  put("'codePreview','hintResult']) document.getElementById(id).textContent = '';\n    return;",
      "'codePreview','hintResult']) document.getElementById(id).textContent = '';\n    trace?.finish(window.cVisualizerLiteResult);\n    return;");
  put('declareExecutionScalar(mainState, name, value, type);',
      'declareExecutionScalar(mainState, name, value, type);\n    trace?.touch(name, "declare");');
  put('setExecutionScalarValue(mainState, name, value);',
      'setExecutionScalarValue(mainState, name, value);\n    trace?.touch(name, "assign");');
  put('mainState.arrays[name] = arrayState;',
      'mainState.arrays[name] = arrayState;\n    trace?.touch(name, "array-declare");');
  put('location.array.values[location.access.resolvedIndex] = result.value;',
      'location.array.values[location.access.resolvedIndex] = result.value;\n        trace?.touch(access.name, "array-write", location.access.resolvedIndex);');
  put('tentativeUndo.length = 0;\n    if(markAsExecuted)',
      'tentativeUndo.length = 0;\n    trace?.normalStep(step, mainState, UNINITIALIZED, inputRequest);\n    if(markAsExecuted)');
  put('const before = variables[name];\n    setScalarValue(name, converted.value);',
      'const before = variables[name];\n    setScalarValue(name, converted.value);\n    trace?.assignment(contextLabel, result, expr);');
  put('    addStep(lineNo, `\x24{stepPrefix}\x24{name} の中身を',
      '    trace?.update(contextLabel);\n    addStep(lineNo, `\x24{stepPrefix}\x24{name} の中身を');
  put("      addStep(lineNo, 'プログラムを終了します。');",
      "      trace?.tag('program-end');\n      addStep(lineNo, 'プログラムを終了します。');");
  put('        const resolutionExplanation = describeVariableIndexResolution(writeAccess);',
      '        if(trace) trace.recordAccess([...(result.arrayAccesses || []), writeAccess], UNINITIALIZED);\n        const resolutionExplanation = describeVariableIndexResolution(writeAccess);');
  put('        addStepWithExtra({printfOutput:{text:formatted.text}},',
      '        if(trace) trace.recordAccess(results.flatMap(result => result.arrayAccesses || []), UNINITIALIZED);\n        addStepWithExtra({printfOutput:{text:formatted.text}},');
  put('  function executeWhile(node){', `  function executeWhile(node){
    return trace ? trace.loop('while', node, () => executeWhileObserved(node)) : executeWhileObserved(node);
  }

  function executeWhileObserved(node){`);
  put('  function executeFor(node, parentLocation = []){', `  function executeFor(node, parentLocation = []){
    return trace ? trace.loop('for', node, () => executeForObserved(node, parentLocation)) : executeForObserved(node, parentLocation);
  }

  function executeForObserved(node, parentLocation = []){`);
  put('      enteredBodyCount++;','      enteredBodyCount++;\n      trace?.body("body-enter", enteredBodyCount, lineNo);');
  put('      forEnteredIterationTotals.set(node.startIndex, enteredIterationTotal + 1);',
      '      forEnteredIterationTotals.set(node.startIndex, enteredIterationTotal + 1);\n      trace?.body("body-enter", iterationCount, lineNo);');
  put("      addAnalysis(analysis, node.endIndex + 1, 'while文の本体が終わったため、再び条件判定へ戻ります。');",
      "      trace?.body('body-end', enteredBodyCount, node.endIndex + 1);\n      addAnalysis(analysis, node.endIndex + 1, 'while文の本体が終わったため、再び条件判定へ戻ります。');");
  put('      let updateResult;', "      trace?.body('body-end', iterationCount, node.endIndex + 1);\n      let updateResult;");
  put('    item.step = index + 1;','    if(item.stepKind !== "safety-stop") trace?.flow(item.step, index + 1, item.omittedRange);\n    item.step = index + 1;');
  put('\n}\n\ninitializeCodeEditor();','\n  trace?.finish(window.cVisualizerLiteResult);\n}\n\ninitializeCodeEditor();');
});
instrument('function-execution-core.js', put => {
  put('  function executeUnchecked(source, options = {}){',
      '  function executeUnchecked(source, options = {}){\n    const trace = globalThis.__traceResearch?.create("function");');
  put('range:range ? {start:{...range.start},end:{...range.end}} : null});',
      'range:range ? {start:{...range.start},end:{...range.end}} : null});\n      if(!terminal) trace?.coreStep(steps[steps.length-1], inputIndex);');
  put('    return {schemaVersion:1,developmentOnly:true,ok:status', '    const result = {schemaVersion:1,developmentOnly:true,ok:status');
  put('outputSnapshotCharacters},limits:{...limits}};',
      'outputSnapshotCharacters},limits:{...limits}};\n    trace?.finish(result);\n    return result;');
});
