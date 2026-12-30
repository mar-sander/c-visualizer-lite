// L-FUNC3 core, extended by L-FUNC5 with branch return and explicit main input.
// Function boundaries come exclusively from FunctionPreflight; arithmetic and IO
// use script.js helpers. This module never runs user C as JavaScript.
const FunctionExecutionCore = (() => {
  'use strict';
  const FUNCTION_TYPES = new Set(['int','float','double']);
  const limits = Object.freeze({sourceCharacters:60000, statements:2000, calls:100,
    steps:5000, variablesPerFrame:128, identifierCharacters:128,
    expressionCharacters:2048, expressionTokens:256, expressionDepth:32,
    outputCharacters:65536, snapshotCells:50000, outputSnapshotCharacters:2000000});
  class CoreFault extends Error {
    constructor(code, message, statement, phase = 'runtime', safety = false){
      super(message); Object.assign(this, {code, statement, phase, safety});
    }
  }

  function execute(source, options = {}, trace = null){
    return SafeMathBuiltins.withBudget(()=>executeUnchecked(source,options,trace));
  }
  function executeUnchecked(source, options = {}, trace = null){
    if(trace && typeof LiteFunctionTrace === 'undefined') trace=null;
    const main = {functionName:'main', scopeId:'main', callId:0, callLineNo:null, state:createMainExecutionState()};
    let active = main, output = '', callCount = 0, statementsExecuted = 0;
    let snapshotCells = 0, outputSnapshotCharacters = 0, catalog = null, lineStarts = [0];
    const steps = [], diagnostics = [];
    const loopTotals = new Map(); // 同じソース位置への訪問をRUN全体で計上します。
    let loop = null;
    let inputLines = [], inputIndex = 0, successfulScanfCount = 0, inputRequest = null;
    const fault = (code, message, statement, phase = 'runtime', safety = false) => {
      throw new CoreFault(code, message, statement, phase, safety);
    };
    function snapshotVariable(frame, name, value, type){
      const initialized = value !== UNINITIALIZED;
      return {name, key:frame.scopeId+':'+name, type, initialized,
        value:initialized ? value : null,
        display:initialized ? displayScalarValue(value,type) : '未初期化'};
    }
    function frameSnapshot(frame, write){
      const state = frame.state;
      const variables = state.variableOrder.map(name => write?.name === name
        ? snapshotVariable(frame,name,write.value,write.type)
        : snapshotVariable(frame,name,state.variables[name],executionScalarType(state,name)));
      if(write?.declare) variables.push(snapshotVariable(frame,write.name,write.value,write.type));
      return {functionName:frame.functionName, scopeId:frame.scopeId, callId:frame.callId, variables};
    }
    function recordCapacity(statement, frame, addedCells, outputLength){
      const cells = main.state.variableOrder.length +
        (frame === main ? 0 : frame.state.variableOrder.length) + addedCells;
      if(steps.length >= limits.steps-1 || snapshotCells+cells > limits.snapshotCells ||
        outputSnapshotCharacters+outputLength > limits.outputSnapshotCharacters){
        fault('RECORD_LIMIT','開発用STEP/snapshotの安全予算に達しました。',statement,'runtime',true);
      }
      return cells;
    }
    function record(functionEvent, statement, extra, frame, scopesAtStep, outputAtStep){
      const range = extra.range || statement?.range;
      return {step:steps.length+1, functionEvent, lineNo:statement?.lineNo || 1,
        functionName:frame.functionName, callId:frame.callId,
        scopeId:frame.scopeId, activeScopeId:frame.scopeId, callLineNo:frame.callLineNo,
        scopesAtStep, outputAtStep, ...(loop ? {loop:{...loop}} : {}), ...extra,
        range:range ? {start:{...range.start},end:{...range.end}} : null};
    }
    function emit(functionEvent, statement, extra = {}, {frame = active, write, stdout = '', nextInputIndex} = {}, traceDetails){
      // 次の状態で必要な予算を確認し、表示用スナップショットも先に組み立てる。
      // ここで失敗した場合、変数・scope・入出力・記録のいずれにも反映しない。
      const outputLength = output.length + stdout.length;
      const cells = recordCapacity(statement,frame,write?.declare ? 1 : 0,outputLength);
      const scopes = frame === main ? [frameSnapshot(main,write)] :
        [frameSnapshot(main),frameSnapshot(frame,write)];
      const nextOutput = output + stdout;
      const step = record(functionEvent,statement,extra,frame,scopes,nextOutput);

      // 確定区間は内部の表とカウンタだけを更新する。式評価・変換・表示生成は完了済み。
      if(write?.declare) declareExecutionScalar(frame.state,write.name,write.value,write.type);
      else if(write) setExecutionScalarValue(frame.state,write.name,write.value);
      active = frame;
      output = nextOutput;
      if(nextInputIndex !== undefined){
        inputIndex = nextInputIndex;
        successfulScanfCount++;
      }
      steps.push(step);
      snapshotCells += cells;
      outputSnapshotCharacters += outputLength;
      // 観測は成功STEPと全副作用を確定した後。打切り後はフックを呼ばない。
      if(trace && !LiteFunctionTrace.observe(trace,step,{write,lineIndex:inputIndex-1,inputOrdinal:successfulScanfCount,...traceDetails})){
        trace=null;
      }
    }
    function copyVariables(variables){
      return variables.map(variable => ({...variable}));
    }
    function emitTerminal(functionEvent, statement, extra){
      // 終端用の予約枠には最後の確定状態を載せる。表示生成を再実行せず、
      // 各STEPのスナップショットに対する外部変更の独立性は維持する。
      const previous = steps.at(-1);
      const scopes = previous ? previous.scopesAtStep.map(scope => ({
        ...scope, variables:copyVariables(scope.variables)
      })) : [frameSnapshot(main)];
      steps.push(record(functionEvent,statement,extra,active,scopes,output));
      snapshotCells += scopes.reduce((count,scope) => count+scope.variables.length,0);
      outputSnapshotCharacters += output.length;
    }
    function checkedName(name, statement){
      if(name.length > limits.identifierCharacters) fault('IDENTIFIER_LIMIT','識別子が開発用の長さ上限を超えています。',statement,'validation',true);
      if(C_SYNTAX_KEYWORDS.has(name) || C_SYNTAX_TYPES.has(name)) fault('RESERVED_IDENTIFIER','Cの予約語は変数名として使えません。',statement,'validation');
    }
    function checkExpression(expr, statement){
      if(expr.length > limits.expressionCharacters) fault('EXPRESSION_LIMIT','式が開発用の長さ上限を超えています。',statement,'validation',true);
      const tokenized = tokenizeExpression(expr);
      if(!tokenized.ok) fault('EXPRESSION_SYNTAX',tokenized.error,statement,'validation');
      if(tokenized.tokens.length > limits.expressionTokens) fault('EXPRESSION_LIMIT','式のトークン数が開発用上限を超えています。',statement,'validation',true);
      let depth = 0;
      for(const [index,token] of tokenized.tokens.entries()){
        if(token === '(' && ++depth > limits.expressionDepth) fault('EXPRESSION_DEPTH','式の括弧が開発用深さ上限を超えています。',statement,'validation',true);
        if(token === ')') depth--;
        const castType=isExplicitCastType(token)&&tokenized.tokens[index-1]==='('&&tokenized.tokens[index+1]===')';
        if((C_SYNTAX_KEYWORDS.has(token) || C_SYNTAX_TYPES.has(token))&&!castType) fault('UNSUPPORTED_EXPRESSION','この式はL-FUNC3の対応範囲外です。',statement,'validation');
      }
      if(!inspectConditionalExpressionSyntax(expr)) fault('EXPRESSION_SYNTAX','式の構文が不正または関数コアの対応範囲外です。',statement,'validation');
    }
    function expressionValue(expr, frame, statement, intOnly, plan, bodies){
      const result = plan ? consumerValue(frame,statement,plan,bodies) :
        evaluateExpression(expr,frame.state.variables,null,frame.state.variableTypes);
      if(!result.ok) fault('EXPRESSION_VALUE',result.error,statement);
      if(intOnly && result.type !== 'int') fault('INT_REQUIRED','この関数処理にはint型の式が必要です。',statement);
      return result;
    }
    function prepareWrite(frame, name, value, statement){
      const type = executionScalarType(frame.state,name);
      const converted = convertScalarValue(value,type);
      if(!converted.ok) fault('VALUE_RANGE',converted.error,statement);
      return {name,type,value:converted.value};
    }
    function declare(frame, statement, bodies){
      const state = frame.state;
      if(state.variableOrder.length+statement.declarators.length > limits.variablesPerFrame) fault('VARIABLE_LIMIT','フレームの変数数が開発用上限を超えています。',statement,'runtime',true);
      const staging = { ...state, variables:Object.assign(Object.create(null),state.variables), variableTypes:Object.assign(Object.create(null),state.variableTypes) };
      const pending = [];
      for(const item of statement.declarators){
        if(hasOwnSymbol(staging.variables,item.name)) fault('DUPLICATE_LOCAL','仮引数または局所変数の名前が重複しています。',statement);
        let value = UNINITIALIZED;
        let castConversions = [];
        let mathCalls = [];
        if(item.expr !== undefined){
          const result = expressionValue(item.expr,{state:staging},statement,false,item.plan,bodies);
          castConversions=result.castConversions || [];
          mathCalls=result.mathCalls || [];
          const converted = convertScalarValue(result.value,statement.type);
          if(!converted.ok) fault('VALUE_RANGE',converted.error,statement);
          value = converted.value;
        }
        staging.variables[item.name] = value; staging.variableTypes[item.name] = statement.type;
        pending.push({name:item.name,value,castConversions,mathCalls});
      }
      for(const item of pending){
        emit('declare',statement,{target:item.name,...expressionMetadata(item)},{
          write:{name:item.name,type:statement.type,value:item.value,declare:true}
        });
      }
    }
    function assign(frame, statement, event = 'assign'){
      if(!hasOwnSymbol(frame.state.variables,statement.name)) fault('UNDECLARED_TARGET','代入先がこのスコープで宣言されていません。',statement);
      const result = expressionValue(statement.expr,frame,statement,false);
      const write = prepareWrite(frame,statement.name,result.value,statement);
      emit(event,statement,{target:statement.name,...expressionMetadata(result)},{write});
    }
    function writeLoopScalar(frame, statement, event){
      if(statement.kind==='assign'){
        assign(frame,statement,event);
        return;
      }
      const {name,update}=statement, {variables,variableTypes}=frame.state;
      if(!hasOwnSymbol(variables,name)) fault('UNDECLARED_TARGET','更新先がこのスコープで宣言されていません。',statement);
      const before=variables[name], type=executionScalarType(frame.state,name);
      if(before===UNINITIALIZED) fault('UPDATE_UNINITIALIZED','更新先の変数が初期化されていません。',statement);
      const calculated=calculateScalarUpdate(update,before,type,variables,variableTypes);
      if(!calculated.ok) fault('UPDATE_VALUE',calculated.error,statement);
      const {operand,operands,computed,value}=calculated;
      const loopUpdate={source:update.source,operator:update.operator,
        operandExpression:update.operandExpression ?? '1', before, operand:operand.value,
        operandType:operand.type, left:operands.leftValue,right:operands.rightValue,
        calculationType:operands.type, computed, stored:value, targetType:type};
      emit(event,statement,{target:name,loopUpdate},{write:{name,type,value}});
    }
    let nextVisitId=0;
    function runLoop(node,frame,bodies){
      const isFor=node.kind==='for', postTest=node.kind==='do-while';
      if(isFor){
        for(const statement of [node.init,node.update]){
          const name=statement.name;
          if(!hasOwnSymbol(frame.state.variables,name)) fault('UNDECLARED_TARGET','forヘッダーの変数がこの関数で宣言されていません。',statement);
          if(executionScalarType(frame.state,name)!=='int') fault('FOR_CONTROL_TYPE','forヘッダーの代入先は宣言済みのint変数が必要です。',statement);
        }
      }
      const parent=loop,sourceId=node.start,scopeId=frame.scopeId;
      const legacy=isFor && !parent && frame!==main;
      const visit={sourceId,visitId:scopeId+':'+sourceId+(legacy?'':':'+(++nextVisitId)),
        callId:frame.callId,control:node.init?.name || node.kind,iteration:0,
        ...(legacy?{}:{kind:node.kind,parent:parent?.visitId ?? null})};
      emit('loop-enter',node,{loop:{...visit}});
      loop=visit;
      if(isFor){
        tick(node.init);
        writeLoopScalar(frame,node.init,'for-init');
      }
      const condition=node.condition;
      function check(){
        tick(condition);
        const evaluated=expressionValue(condition.expr,frame,condition,false);
        const result=evaluated.value!==0,completed=loopTotals.get(sourceId)||0;
        const next=result ? (completed>=MAX_FOR_ITERATIONS ? 'limit' : 'body') : 'exit';
        emit('loop-condition',condition,{loopDecision:{expression:condition.expr,result,next,
          evaluated:{type:evaluated.type,value:evaluated.value},comparison:evaluated.comparison ?? null},
          ...expressionMetadata(evaluated)});
        if(next==='limit') fault('FOR_ITERATION_LIMIT','同じループの本体実行がRUN全体で安全上限に達しました。',condition,'runtime',true);
        return next;
      }
      function exit(reason,statement){
        emit('loop-exit',statement,{loopReason:reason});
        loop=parent;
      }
      for(let iteration=1;;iteration++){
        loop={...visit,iteration};
        if(!postTest && check()==='exit'){
          exit('condition-false',condition);
          return null;
        }
        loopTotals.set(sourceId,(loopTotals.get(sourceId)||0)+1);
        if(!isFor) emit('body-enter',node);
        const control=runBody(node.body,frame,bodies);
        if(control?.kind==='waiting-input') return control;
        if(control){
          exit(control.kind==='break'?'break':'return',control.node);
          return control.kind==='break'?null:control;
        }
        if(!isFor) emit('body-end',condition);
        if(postTest){
          if(check()==='exit'){
            exit('condition-false',condition);
            return null;
          }
        }
        if(isFor){
          tick(node.update);
          writeLoopScalar(frame,node.update,'for-update');
        }
      }
    }
    function runBody(nodes,frame,bodies){
      for(const node of nodes){
        tick(node);
        let control;
        if(node.kind==='branch'){
          for(const branch of node.branches){
            if(branch.condition===null){
              control=runBody(branch.body,frame,bodies);
              break;
            }
            const evaluated=expressionValue(branch.condition,frame,branch,false,branch.plan,bodies),conditionMet=evaluated.value!==0;
            const simpleReturn=node.branches.length===2 && node.branches[1].condition===null &&
              node.branches.every(part=>part.body.length===1 && part.body[0].kind==='return') && frame!==main && !loop;
            emit('branch-decision',branch,{branchDecision:{condition:branch.condition,conditionMet,
              selectedBranch:conditionMet?'if':'else',comparison:evaluated.comparison ?? null,
              ...(simpleReturn ? {} : {block:true})},...expressionMetadata(evaluated)},
              undefined,{conditionType:evaluated.type,conditionValue:evaluated.value});
            if(conditionMet){
              control=runBody(branch.body,frame,bodies);
              break;
            }
          }
        }else if(node.kind==='declare') declare(frame,node,bodies);
        else if(node.kind==='assign') assign(frame,node);
        else if(node.kind==='update') writeLoopScalar(frame,node,'update');
        else if(node.kind==='for' || node.kind==='do-while' || node.kind==='while') control=runLoop(node,frame,bodies);
        else if(node.kind==='scanf') control=readInput(node,frame);
        else if(node.kind==='printf') print(node,frame,bodies);
        else if(node.kind==='call') control=call(node,bodies);
        else if(node.kind==='break' || node.kind==='return') return {kind:node.kind,node};
        if(control) return control;
      }
      return null;
    }
    function print(statement,frame,bodies){
      const args = evaluatePrintfArguments(statement.parsedFormat,statement.args,frame.state,null,statement.argPlans &&
        ((expr,index)=>statement.argPlans[index] ? consumerValue(frame,statement,statement.argPlans[index],bodies) :
          evaluateExpression(expr,frame.state.variables,null,frame.state.variableTypes)));
      if(!args.ok) fault('PRINTF_VALUE',args.error,statement);
      const formatted = formatPrintfString(statement.parsedFormat,args.values);
      if(output.length+formatted.text.length > limits.outputCharacters) fault('OUTPUT_LIMIT','共通出力が開発用の文字数上限を超えます。',statement,'runtime',true);
      const castConversions = args.results.flatMap(r=>r.castConversions||[]);
      const mathCalls = args.results.flatMap(r=>r.mathCalls||[]);
      emit('printf',statement,{...expressionMetadata({castConversions,mathCalls}),printfOutput:{text:formatted.text}},
        {stdout:formatted.text});
    }
    function readInput(statement, frame){
      const invalid = validateScanfTargets(frame.state,statement.targets);
      if(invalid) fault(invalid.code,invalid.message,statement);
      for(const target of statement.targets){
        const {name,specifier,targetType} = target;
        const consumed = consumeScanfInput(inputLines,inputIndex,target,statement.lineNo,successfulScanfCount+1);
        if(consumed.request){
          emit('input-wait',statement,{inputRequest:{...consumed.request}},{frame});
          inputRequest=consumed.request;
          return {kind:'waiting-input'};
        }
        if(consumed.error) fault(consumed.rangeError?'SCANF_VALUE':specifier==='%d'?'SCANF_INTEGER':'SCANF_VALUE',consumed.error,statement);
        emit('scanf',statement,{target:name,scanfInput:consumed.input,controlledInput:statement.controlled},
          {frame,write:{name,type:targetType,value:consumed.value},nextInputIndex:consumed.nextIndex});
      }
      return null;
    }
    // Split statements only inside the catalog's contentRange. This does not
    // discover functions or synthesize a different C source/main function.
    function parseBody(fn, masked, budget){
      const definition = fn.definitions[0], range = definition.contentRange;
      const names = new Set(fn.name === 'main' ? [] : definition.parameters.map(p => p.name));
      function position(offset){
        let lo=0,hi=lineStarts.length;
        while(lo+1<hi){const mid=(lo+hi)>>1;if(lineStarts[mid]<=offset)lo=mid;else hi=mid;}
        return {offset,line:lo+1,column:offset-lineStarts[lo]+1};
      }
      function nodeAt(offset,end){
        const begin=position(offset);
        return {lineNo:begin.line,functionName:fn.name,start:offset,end,range:{start:begin,end:position(end)}};
      }
      function balanced(open, opening, closing){
        if(masked[open]!==opening) fault('CONTROL_BOUNDARY','制御構造の括弧を確認してください。',nodeAt(open,open+1),'validation');
        let depth=0,quote=null,escaped=false;
        for(let i=open;i<range.end.offset;i++){
          const ch=masked[i];
          if(escaped){escaped=false;continue;}
          if(quote){if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
          if(ch==='"'||ch==="'"){quote=ch;continue;}
          if(ch===opening)depth++;
          if(ch===closing && --depth===0)return i;
        }
        fault('BRANCH_BOUNDARY','if/elseの括弧・本文境界を確認できません。',nodeAt(open,open+1),'validation');
      }
      const skipSpace=offset=>{while(offset<range.end.offset&&/\s/.test(masked[offset]))offset++;return offset;};
      function checkCondition(condition,marker,label='条件式'){
        if(condition.length>limits.expressionCharacters)fault('EXPRESSION_LIMIT','条件式が開発用の長さ上限を超えています。',marker,'validation',true);
        let conditionDepth=0,conditionQuote=false,conditionEscaped=false;
        for(const ch of condition){
          if(conditionEscaped){conditionEscaped=false;continue;}
          if(conditionQuote){if(ch==='\\')conditionEscaped=true;else if(ch==="'")conditionQuote=false;continue;}
          if(ch==="'"){conditionQuote=true;continue;}
          if(ch==='(' && ++conditionDepth>limits.expressionDepth)fault('EXPRESSION_DEPTH','条件式の括弧が開発用深さ上限を超えています。',marker,'validation',true);
          if(ch===')')conditionDepth--;
        }
        const normalized=stripWrappingParentheses(condition),comparison=findComparison(normalized);
        if(!comparison.ok)fault('CONDITION_SYNTAX',comparison.error,marker,'validation');
        const operands=comparison.comparison ? [normalized.slice(0,comparison.comparison.index),normalized.slice(comparison.comparison.index+comparison.comparison.operator.length)] : [normalized];
        for(const operand of operands)checkExpression(operand.trim(),marker);
        if(operands.reduce((n,expr)=>n+tokenizeExpression(expr).tokens.length,0)>limits.expressionTokens)fault('EXPRESSION_LIMIT','条件式のトークン数が開発用上限を超えています。',marker,'validation',true);
        if(!inspectConditionalExpressionSyntax(condition))fault('CONDITION_SYNTAX',label+'の構文を確認してください。',marker,'validation');
        return operands;
      }
      function parseBranch(begin, depth, inLoop){
        const branches=[];
        let cursor=begin, fallback=false;
        do{
          const marker=nodeAt(cursor,cursor+2);
          let condition=null, plan;
          if(!fallback){
            const open=skipSpace(cursor+2);
            if(masked[open]!=='(')fault('BRANCH_FORM','ifの条件を括弧で囲んでください。',marker,'validation');
            const end=balanced(open,'(',')');
            condition=masked.slice(open+1,end).trim();
            const calls=callsIn(open+1,end);
            if(calls.length){
              if(inLoop || calls.some(call=>call.consumer?.kind!=='condition')){
                fault('CALL_CONTEXT','ループ内や対応外の条件では関数を呼び出せません。',marker,'validation');
              }
              plan=expressionPlan(calls,calls[0].consumer.range,marker,'condition');
            }else checkCondition(condition,marker,'if条件');
            cursor=skipSpace(end+1);
          }
          const part=parseControlledBody(cursor,depth,inLoop);
          branches.push({...marker,condition,plan,body:part.body});
          cursor=skipSpace(part.end);
          if(fallback || !/^else\b/.test(masked.slice(cursor))) break;
          cursor=skipSpace(cursor+4);
          fallback=!/^if\b/.test(masked.slice(cursor));
        }while(true);
        return {...nodeAt(begin,cursor),kind:'branch',branches,end:cursor};
      }
      function parseFor(begin, depth){
        const open=skipSpace(begin+3), close=balanced(open,'(',')');
        const bodyOpen=skipSpace(close+1);
        const braced=masked[bodyOpen]==='{';
        const headerEnd=braced?bodyOpen+1:close+1;
        const node=nodeAt(begin,headerEnd);
        const header=parseForHeader(masked.slice(begin,headerEnd),
          {clauseRanges:true,allowIdentifierUpdate:false,separateBody:!braced});
        if(!header.ok) fault('FOR_HEADER',header.error,node,'validation');
        const parts=header.ranges.map(part=>nodeAt(begin+part.start,begin+part.end));
        const assignment=(part, name, expr)=>({...part,kind:'assign',name,expr});
        const init=assignment(parts[0],header.initialization.name,header.initialization.expression);
        const condition={...parts[1],expr:header.condition};
        const update=header.update.type==='assignment'
          ? assignment(parts[2],header.update.name,header.update.expression)
          : {...parts[2],kind:'update',name:header.update.value.name,update:header.update.value};
        function count(part){
          if(++budget.count>limits.statements) fault('STATEMENT_LIMIT','本文の文数が開発用上限を超えています。',part,'validation',true);
        }
        function checkWrite(part){
          checkedName(part.name,part);
          if(part.kind==='assign') checkExpression(part.expr,part);
          else if(part.update.operandExpression) checkExpression(part.update.operandExpression,part);
        }
        for(const part of [node,init,condition,update]) count(part);
        checkWrite(init);
        checkCondition(condition.expr,condition);
        checkWrite(update);
        const block=parseControlledBody(bodyOpen,depth,true);
        return {...nodeAt(begin,block.end),kind:'for',init,condition,update,body:block.body};
      }
      function parseControlledBody(open,depth,inLoop){
        if(depth>=12) fault('CONTROL_DEPTH','制御構造の入れ子は12階層までです。',nodeAt(open,open+1),'validation',true);
        if(masked[open]==='{'){
          const close=balanced(open,'{','}');
          return {body:parseSequence(open+1,close,depth+1,inLoop),end:close+1};
        }
        if(open>=range.end.offset || [';', '}'].includes(masked[open])){
          fault('BLOCK_FORM','本体に対応する文を書いてください。',nodeAt(open,open+1),'validation');
        }
        const statement=parseStatement(open,range.end.offset,depth+1,inLoop);
        return {body:[statement],end:statement.end};
      }
      function parseTestLoop(begin, depth, postTest){
        const kind=postTest?'do-while':'while';
        let keyword=begin, block;
        if(postTest){
          block=parseControlledBody(skipSpace(begin+2),depth,true);
          keyword=skipSpace(block.end);
          if(!/^while\b/.test(masked.slice(keyword))) fault('DO_TAIL','doの末尾にwhile(条件);が必要です。',nodeAt(keyword,keyword+1),'validation');
        }
        const open=skipSpace(keyword+5),close=balanced(open,'(',')');
        const condition={...nodeAt(keyword,close+1),expr:masked.slice(open+1,close).trim()};
        checkCondition(condition.expr,condition);
        const next=skipSpace(close+1);
        if(postTest && masked[next]!==';') fault('DO_TAIL','do-whileの末尾にセミコロンが必要です。',condition,'validation');
        if(!postTest) block=parseControlledBody(next,depth,true);
        const end=postTest?next+1:block.end;
        return {...nodeAt(begin,end),kind,condition,body:block.body};
      }
      const callsIn=(start,end)=>catalog.calls.filter(c=>c.range.start.offset>=start && c.range.end.offset<=end);
      function callSite(call,statement,index,count){
        const callee=catalog.functions.find(f=>f.name===call.callee);
        const args=call.arguments.map(arg=>masked.slice(arg.range.start.offset,arg.range.end.offset).trim());
        for(const expr of args) checkExpression(expr,statement);
        return {callee,args,index,count,range:call.range};
      }
      function expressionPlan(calls,range,statement,consumer){
        const {start,end}=range, expr=masked.slice(start.offset,end.offset);
        const plan={ok:true,tokens:[],callSites:new Map(),expr,consumer};
        if(consumer) plan.ends=new Map(); // Syntax inspection provides the short-circuit jumps.
        let cursor=start.offset;
        function appendUntil(offset){
          const part=tokenizeExpression(masked.slice(cursor,offset),!!consumer);
          if(!part.ok) fault('EXPRESSION_SYNTAX',part.error,statement,'validation');
          plan.tokens.push(...part.tokens);
        }
        for(const [i,call] of calls.entries()){
          const site=callSite(call,statement,i+1,calls.length);
          if(site.range.start.offset<cursor || site.range.end.offset>end.offset){
            fault('CALL_CONTEXT','呼出の入れ子は使えません。',statement,'validation');
          }
          appendUntil(site.range.start.offset);
          plan.callSites.set(plan.tokens.length,site);
          plan.tokens.push(site.callee.name);
          cursor=site.range.end.offset;
        }
        appendUntil(end.offset);
        if(!inspectExpressionParts(expr,false,false,plan)){
          fault('EXPRESSION_SYNTAX','呼出を含む式を確認してください。',statement,'validation');
        }
        return plan;
      }
      function parse(begin,end,depth,inLoop){
        const node=nodeAt(begin,end), calls=callsIn(begin,end);
        const context=calls[0]?.consumer?.kind;
        const sourceText=masked.slice(begin,end).trim();
        // Catalog offsets use the original source. Normalize whitespace only for
        // the existing statement matchers when a new context spans lines.
        const text=context ? sourceText.replace(/[\r\n]/g,' ') : sourceText;
        if(calls.length && context===undefined){
          const {assignmentTarget,expressionRange}=calls[0];
          if(fn.name!=='main' || depth || !(expressionRange || calls.length===1 && calls[0].directMainAssignment)){
            fault('CALL_CONTEXT','関数呼出は対応するmainの式に置いてください。',node,'validation');
          }
          node.kind='call';node.target=assignmentTarget;
          if(expressionRange){
            node.plan=expressionPlan(calls,expressionRange,node);
            node.expr=node.plan.expr;
          }else node.direct=callSite(calls[0],node,1,1);
          return node;
        }
        if(context && (inLoop || calls.some(call=>call.consumer?.kind!==context))){
          fault('CALL_CONTEXT','ループ内や対応しない文脈では関数を呼び出せません。',node,'validation');
        }
        const multiple = parseMultipleScalarDeclaration(text), single = matchScalarDeclaration(text);
        if(multiple.matched || single){
          if(depth) fault('LOCAL_BLOCK_DECLARATION','制御構造内の局所宣言は対応範囲外です。',node,'validation');
          if(multiple.matched && !multiple.ok) fault('DECLARATION_SYNTAX',multiple.message,node,'validation');
          node.kind='declare';node.type=multiple.matched ? multiple.type : single[1];
          node.declarators=multiple.matched ? multiple.declarators : [{name:single[2],expr:single[3]}];
          if(fn.name !== 'main' && !FUNCTION_TYPES.has(node.type)) fault('LOCAL_TYPE','サブ関数の局所宣言はint/float/doubleだけです。',node,'validation');
          if(context==='declare'){
            if(node.declarators.length!==1 || !single?.[3]) fault('CALL_CONTEXT','呼出を含む初期化は変数1つずつ宣言してください。',node,'validation');
            node.declarators[0].plan=expressionPlan(calls,calls[0].consumer.range,node,'declare');
          }
          for(const item of node.declarators){
            checkedName(item.name,node);
            if(names.has(item.name)) fault('DUPLICATE_LOCAL','仮引数または局所変数の名前が重複しています。',node,'validation');
            names.add(item.name);
            if(item.expr!==undefined && !item.plan) checkExpression(item.expr,node);
          }
        }else if(/^return\b/.test(text)){
          const match=text.match(/^return\s+([\s\S]+);$/);
          if(!match) fault('RETURN_SYNTAX','returnには整数式とセミコロンが必要です。',node,'validation');
          node.kind='return';node.expr=match[1].trim();checkExpression(node.expr,node);
          if(fn.name === 'main' && !/^0$/.test(node.expr)) fault('MAIN_RETURN','mainは従来のreturn 0;だけを扱います。',node,'validation');
        }else if(isScanfStatementCandidate(codeOutsideStringAndLineComment(text))){
          const targets = parseScanfStatement(text);
          if(!targets) fault('SCANF_FORMAT',SCANF_FORMAT_HINT,node,'validation');
          for(const target of targets) checkedName(target.name,node);
          Object.assign(node,{kind:'scanf',targets,controlled:depth>0});
        }else if(/^break\s*;$/.test(text)){
          if(!inLoop) fault('BREAK_CONTEXT','breakはループの本体内で使ってください。',node,'validation');
          node.kind='break';
        }else if(inLoop && parseVariableUpdate(text,true)){
          const update=parseVariableUpdate(text,true);
          Object.assign(node,{kind:'update',name:update.name,update});
          checkedName(node.name,node);
        }else if((fn.name === 'main' || depth===0) && matchSimplePrintfStatement(text)){
          const match=matchSimplePrintfStatement(text);node.kind='printf';
          if(match[1].includes('%%')) fault('PRINTF_FORMAT','printfの%%は現在未対応です。',node,'validation');
          node.parsedFormat=parsePrintfFormat(match[1]);if(!node.parsedFormat.ok) fault('PRINTF_FORMAT',node.parsedFormat.error,node,'validation');
          node.args=match[2] ? splitArgs(match[2]) : [];
          if(fn.name!=='main' && node.args.length!==node.parsedFormat.specifiers.length)
            fault('PRINTF_FORMAT','printfの書式指定子と引数の数が一致しません。',node,'validation');
          if(context==='printf'){
            if(node.args.length!==node.parsedFormat.specifiers.length) fault('PRINTF_FORMAT','printfの書式指定子と引数の数が一致しません。',node,'validation');
            node.argPlans=node.args.map((_,i)=>{
              const group=calls.filter(call=>call.consumer.arg===i);
              return group.length ? expressionPlan(group,group[0].consumer.range,node,'printf') : null;
            });
          }
          for(const [i,expr] of node.args.entries()) if(!node.argPlans?.[i]) checkExpression(expr,node);
        }else{
          const match=text.match(/^([A-Za-z_]\w*)\s*=\s*([\s\S]+);$/);
          if(!match) fault('UNSUPPORTED_STATEMENT','この本文はL-FUNC3の直線的な宣言・代入・return対応範囲外です。',node,'validation');
          node.kind='assign';node.name=match[1];node.expr=match[2];checkedName(node.name,node);checkExpression(node.expr,node);
        }
        if(context && context!==node.kind) fault('CALL_CONTEXT','呼出を置ける式を確認してください。',node,'validation');
        return node;
      }
      function parseStatement(cursor,end,depth,inLoop){
        const rest=masked.slice(cursor,end);
        let node;
        if(/^do\b/.test(rest)) node=parseTestLoop(cursor,depth,true);
        else if(/^while\b/.test(rest)) node=parseTestLoop(cursor,depth,false);
        else if(/^for\b/.test(rest)) node=parseFor(cursor,depth);
        else if(/^if\b/.test(rest)) node=parseBranch(cursor,depth,inLoop);
        else{
          const token=/'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|[;{}]/g;
          let finish;
          for(const match of rest.matchAll(token)){
            if(match[0]===';'){finish=cursor+match.index+1;break;}
            if(match[0]==='{' || match[0]==='}') break;
          }
          if(finish===undefined) fault('STATEMENT_SYNTAX','文末のセミコロンまたは対応する本文がありません。',nodeAt(cursor,end),'validation');
          node=parse(cursor,finish,depth,inLoop);
        }
        if(++budget.count>limits.statements) fault('STATEMENT_LIMIT','本文の文数が開発用上限を超えています。',node,'validation',true);
        return node;
      }
      function parseSequence(begin,end,depth,inLoop){
        const statements=[];
        for(let cursor=skipSpace(begin);cursor<end;cursor=skipSpace(statements.at(-1).end)){
          statements.push(parseStatement(cursor,end,depth,inLoop));
        }
        return statements;
      }
      const nodes=parseSequence(range.start.offset,range.end.offset,0,false);
      function canReturn(list){
        return list.some(node=>node.kind==='return' ||
          node.kind==='branch' && node.branches.at(-1).condition===null && node.branches.every(part=>canReturn(part.body)) ||
          node.kind==='do-while' && canReturn(node.body));
      }
      if(fn.name!=='main' && !canReturn(nodes))fault('MISSING_RETURN','サブ関数にreturnがありません。',nodeAt(range.start.offset,range.end.offset),'validation');
      return nodes;
    }
    function tick(statement){
      if(++statementsExecuted > limits.steps) fault('EXECUTION_LIMIT','実行文数が開発用上限を超えています。',statement,'runtime',true);
    }
    function invoke(statement, bodies, site){
      const target=statement.target,fn=site.callee;
      if(!statement.consumer && (!hasOwnSymbol(main.state.variables,target)||!FUNCTION_TYPES.has(executionScalarType(main.state,target)))) fault('CALL_TARGET','戻り値の代入先は宣言済みint/float/doubleスカラーが必要です。',statement);
      const signature=fn.descriptor,parameters=fn.definitions[0].parameters;
      if(!signature || !FUNCTION_TYPES.has(signature.returnType) || !Array.isArray(signature.parameterTypes) ||
        signature.parameterTypes.length>4 || signature.parameterTypes.length!==parameters.length ||
        signature.parameterTypes.some((type,i)=>!FUNCTION_TYPES.has(type)||type!==parameters[i].type)) fault('FUNCTION_SIGNATURE','関数署名descriptorの整合を確認できません。',statement,'validation');
      if(site.args.length!==signature.parameterTypes.length) fault('ARGUMENT_COUNT','実引数の個数が関数署名と一致しません。',statement);
      const bindings=site.args.map((expr,i) => {
        if(!containsExplicitCastCandidate(expr) && !/^[A-Za-z_]\w*$/.test(expr)&&!/^(?:[+-]\s*)?(?:\d+\.\d*|\.\d+|\d+)$/.test(expr)) fault('ARGUMENT_FORM','実引数にはスカラー名、10進数リテラル、対応するキャスト式を使えます。',statement);
        const result=expressionValue(expr,main,statement,false);
        if(!FUNCTION_TYPES.has(result.type)) fault('ARGUMENT_TYPE','実引数はint/float/double型だけです。',statement);
        const type=signature.parameterTypes[i],converted=convertScalarValue(result.value,type);
        if(!converted.ok)fault('ARGUMENT_VALUE',converted.error,statement);
        return {expression:expr,sourceType:result.type,sourceValue:result.value,sourceDisplay:displayScalarValue(result.value,result.type),parameterName:parameters[i].name,parameterType:type,value:converted.value,display:displayScalarValue(converted.value,type),...expressionMetadata(result)};
      });
      if(callCount>=limits.calls) fault('CALL_LIMIT','関数呼出数が開発用上限に達しました。',statement,'runtime',true);
      const callId=++callCount;
      emit('call',statement,{callId,calleeName:fn.name,
        ...(site.count>1 && !statement.consumer ? {operand:{index:site.index,count:site.count}} : {}),
        argumentBindings:bindings.map(b=>({...b})),
        ...expressionMetadata({castConversions:bindings.flatMap(b=>b.castConversions||[]),mathCalls:bindings.flatMap(b=>b.mathCalls||[])})},
        undefined,trace?{target,returnType:signature.returnType,expression:statement.expr,consumer:statement.consumer}:undefined);
      const callee = {functionName:fn.name,scopeId:fn.name+'#'+callId,callId,callLineNo:statement.lineNo,state:createMainExecutionState()};
      parameters.forEach((param,i)=>declareExecutionScalar(callee.state,param.name,bindings[i].value,param.type));
      emit('arguments',statement,{lineNo:fn.definitions[0].headerRange.start.line,range:fn.definitions[0].headerRange,
        argumentBindings:bindings.map(b=>({...b}))},{frame:callee});
      const outcome=runBody(bodies.get(fn.name),callee,bodies);
      if(outcome?.kind==='waiting-input') return outcome;
      if(outcome?.kind!=='return') fault('MISSING_RETURN','戻り値が確定しませんでした。',statement);
      const node=outcome.node;
      const result=expressionValue(node.expr,callee,node,false),converted=convertScalarValue(result.value,signature.returnType);
      if(!converted.ok) fault('RETURN_VALUE',converted.error,node);
      const control={value:converted.value,type:signature.returnType};
      emit('return',node,{returnValue:control.value,returnType:control.type,
        returnDisplay:displayScalarValue(control.value,control.type),
        returnExpression:{expression:node.expr,type:result.type,value:result.value,display:displayScalarValue(result.value,result.type)},
        ...expressionMetadata(result)});
      return {ok:true,...control,callId,calleeName:fn.name,readable:fn.name};
    }
    function resumeExpression(statement,returned){
      emit('return-resume',statement,{callId:returned.callId,calleeName:returned.calleeName,
        returnType:returned.type,returnValue:returned.value,
        returnDisplay:displayScalarValue(returned.value,returned.type)},{frame:main});
    }
    function consumerValue(frame,statement,plan,bodies){
      const invocation={...statement,expr:plan.expr,consumer:plan.consumer};
      return evaluateArithmeticExpression(plan.expr,frame.state.variables,null,frame.state.variableTypes,{
        ...plan,resolveCall(site){
          const returned=invoke(invocation,bodies,site);
          if(!returned.ok) fault('CALL_CONTEXT','式中では入力待ちを伴う呼出は使えません。',invocation);
          resumeExpression(invocation,returned);
          return returned;
        }
      });
    }
    function call(statement,bodies){
      const target=statement.target;
      let returned;
      function resolveCall(site){
        returned=invoke(statement,bodies,site);
        if(returned.ok && site.index<site.count){
          resumeExpression(statement,returned);
        }
        return returned;
      }
      const rhs=statement.plan
        ? evaluateArithmeticExpression(statement.expr,main.state.variables,null,main.state.variableTypes,
            {...statement.plan,resolveCall})
        : resolveCall(statement.direct);
      if(returned?.kind==='waiting-input') return returned;
      if(!rhs.ok) fault('EXPRESSION_VALUE',rhs.error,statement);
      const {callId}=returned;
      // 既存の診断優先順を維持し、呼出元の予算を格納先変換より先に確認する。
      recordCapacity(statement,main,0,output.length);
      const write = prepareWrite(main,target,rhs.value,statement);
      emit('return-assign',statement,{callId,calleeName:returned.calleeName,target,
        returnValue:returned.value,returnType:returned.type,returnDisplay:displayScalarValue(returned.value,returned.type),
        ...(statement.plan ? {rhs:{expression:statement.expr,type:rhs.type,value:rhs.value,
          display:displayScalarValue(rhs.value,rhs.type)},...expressionMetadata(rhs)} : {}),
        targetType:write.type,storedValue:write.value,storedDisplay:displayScalarValue(write.value,write.type)
      },{frame:main,write});
    }
    let status='completed';
    try{
      if(typeof source!=='string')fault('SOURCE_TYPE','Cソースは文字列で渡してください。',null,'validation');
      if(source.length>limits.sourceCharacters)fault('SOURCE_LIMIT','ソースが開発用文字数上限を超えています。',null,'validation',true);
      if(!options||typeof options!=='object'||(options.input!==undefined&&typeof options.input!=='string'))fault('INPUT_TYPE','入力は文字列で明示してください。',null,'validation');
      const input=options.input===undefined?'':options.input;
      if(input.length>limits.sourceCharacters)fault('INPUT_LIMIT','入力が開発用文字数上限を超えています。',null,'validation',true);
      inputLines=input.replace(/\r\n/g,'\n').split('\n');
      for(let i=0;i<source.length;i++)if(source[i]==='\n')lineStarts.push(i+1);
      catalog=FunctionPreflight.inspectFunctionStructure(source);
      const blocked=catalog.diagnostics.filter(d=>d.severity!=='info');
      if(blocked.length || !['DEFINITE','DECLARATION_ONLY','NONE'].includes(catalog.classification)){
        const d=blocked[0],contains=range=>d?.range&&range.start.offset<=d.range.start.offset&&range.end.offset>=d.range.end.offset;
        const owner=catalog.functions.find(f=>[...f.definitions,...f.declarations].some(item=>contains(item.range)));
        const callSite=catalog.calls.find(c=>contains(c.range));
        fault(d?.code||'PREFLIGHT_REJECTED',d?.message||'構造検査で安全な実行範囲を確認できません。',{lineNo:d?.line||1,range:d?.range||null,functionName:owner?.name||'main',callLineNo:callSite?.line||null},'preflight');
      }
      const masked=codeWithoutComments(source),bodies=new Map(),budget={count:0};
      for(const fn of catalog.functions){
        checkedName(fn.name,{lineNo:fn.definitions[0]?.headerRange.start.line||1,functionName:fn.name});
        if(!fn.definitions.length)continue;
        for(const param of fn.definitions[0].parameters)checkedName(param.name,{lineNo:param.range.start.line,functionName:fn.name});
        bodies.set(fn.name,parseBody(fn,masked,budget));
      }
      if(!bodies.has('main'))fault('MISSING_MAIN','実行可能なmainの本文がありません。',null,'validation');
      const outcome=runBody(bodies.get('main'),main,bodies);
      if(outcome?.kind==='waiting-input') status='waiting-input';
      else if(outcome?.kind==='return') emit('program-end',outcome.node);
    }catch(error){
      status=error.safety?'safety-stop':'error';
      const s=error.statement;
      const callSite=active.callLineNo||s?.callLineNo||(s?.kind==='call'?s.lineNo:null)||catalog?.calls.find(c=>c.callee===s?.functionName)?.line||null;
      diagnostics.push({code:error.code||'CORE_INTERNAL_ERROR',message:String(error.message),phase:error.phase||'runtime',lineNo:s?.lineNo||1,range:s?.range||null,callLineNo:callSite,functionName:s?.functionName||active.functionName});
      emitTerminal(status==='safety-stop'?'safety-stop':'error',s,{callLineNo:callSite,diagnosticCode:diagnostics[0].code});
    }
    return {schemaVersion:1,developmentOnly:true,ok:status==='completed',status,output,
      ...(status==='waiting-input'?{inputRequired:true,inputRequest:{...inputRequest}}:{}),
      variables:copyVariables(steps.at(-1)?.scopesAtStep[0].variables || []),steps,diagnostics,
      metrics:{calls:callCount,statementsExecuted,steps:steps.length,snapshotCells,outputSnapshotCharacters},limits:{...limits}};
  }
  return Object.freeze({execute,limits});
})();
if(typeof module==='object'&&module.exports)module.exports=FunctionExecutionCore;
