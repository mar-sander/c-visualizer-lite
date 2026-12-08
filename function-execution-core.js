// L-FUNC3 core, extended by L-FUNC5 with branch return and explicit main input.
// Function boundaries come exclusively from FunctionPreflight; arithmetic and IO
// use script.js helpers. This module never runs user C as JavaScript.
const FunctionExecutionCore = (() => {
  'use strict';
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
        const castType=['int','double'].includes(token)&&tokenized.tokens[index-1]==='('&&tokenized.tokens[index+1]===')';
        if((C_SYNTAX_KEYWORDS.has(token) || C_SYNTAX_TYPES.has(token))&&!castType) fault('UNSUPPORTED_EXPRESSION','この式はL-FUNC3の対応範囲外です。',statement,'validation');
      }
      if(!inspectConditionalExpressionSyntax(expr)) fault('EXPRESSION_SYNTAX','式の構文が不正または関数コアの対応範囲外です。',statement,'validation');
    }
    function expressionValue(expr, frame, statement, intOnly){
      const result = evaluateExpression(expr,frame.state.variables,null,frame.state.variableTypes);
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
    function declare(frame, statement){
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
          const result = expressionValue(item.expr,{state:staging},statement,false);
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
    function runFor(node, frame){
      const requireControl = statement => {
        const name=statement.name;
        if(!hasOwnSymbol(frame.state.variables,name)) fault('UNDECLARED_TARGET','forヘッダーの変数がこの関数で宣言されていません。',statement);
        if(executionScalarType(frame.state,name)!=='int') fault('FOR_CONTROL_TYPE','forヘッダーの代入先は宣言済みのint変数が必要です。',statement);
      };
      requireControl(node.init);
      requireControl(node.update);
      const scopeId=frame.scopeId, sourceId=node.start;
      const visit={sourceId,visitId:scopeId+':'+sourceId,callId:frame.callId,control:node.init.name,iteration:0};
      emit('loop-enter',node,{loop:{...visit}});
      loop=visit;
      tick(node.init);
      writeLoopScalar(frame,node.init,'for-init');
      for(let iteration=1;;iteration++){
        const condition=node.condition;
        tick(condition);
        loop={...visit,iteration};
        const evaluated=expressionValue(condition.expr,frame,condition,false);
        const result=evaluated.value!==0, completed=loopTotals.get(sourceId) || 0;
        const next=result ? (completed>=MAX_FOR_ITERATIONS ? 'limit' : 'body') : 'exit';
        emit('loop-condition',condition,{loopDecision:{expression:condition.expr,result,next,
          evaluated:{type:evaluated.type,value:evaluated.value},comparison:evaluated.comparison ?? null},
          ...expressionMetadata(evaluated)});
        if(next==='exit'){
          emit('loop-exit',condition,{loopReason:'condition-false'});
          loop=null;
          return;
        }
        if(next==='limit') fault('FOR_ITERATION_LIMIT','同じfor文の本体実行がRUN全体で安全上限に達しました。',condition,'runtime',true);
        loopTotals.set(sourceId,completed+1);
        for(const statement of node.body){
          tick(statement);
          writeLoopScalar(frame,statement,statement.kind==='update'?'update':'assign');
        }
        tick(node.update);
        writeLoopScalar(frame,node.update,'for-update');
      }
    }
    function print(statement){
      const args = evaluatePrintfArguments(statement.parsedFormat,statement.args,main.state);
      if(!args.ok) fault('PRINTF_VALUE',args.error,statement);
      const formatted = formatPrintfString(statement.parsedFormat,args.values);
      if(output.length+formatted.text.length > limits.outputCharacters) fault('OUTPUT_LIMIT','共通出力が開発用の文字数上限を超えます。',statement,'runtime',true);
      const castConversions = args.results.flatMap(r=>r.castConversions||[]);
      const mathCalls = args.results.flatMap(r=>r.mathCalls||[]);
      emit('printf',statement,{...expressionMetadata({castConversions,mathCalls}),printfOutput:{text:formatted.text}},
        {stdout:formatted.text});
    }
    function readInput(statement){
      const name=statement.name;
      if(!hasOwnSymbol(main.state.variables,name)) fault('SCANF_TARGET','scanfの変数が宣言されていません。',statement);
      if(executionScalarType(main.state,name)!=='int') fault('SCANF_TYPE','%d で入力できるのはint型の変数だけです。',statement);
      let next = inputIndex;
      while(next<inputLines.length && inputLines[next].trim()==='')next++;
      if(next>=inputLines.length){
        const request={kind:'scanf',lineNo:statement.lineNo,specifier:'%d',target:name,expectedType:'int',ordinal:successfulScanfCount+1};
        emit('input-wait',statement,{inputRequest:{...request}});
        inputRequest = request;
        return false;
      }
      const rawInput=inputLines[next],inputText=rawInput.trim();
      if(!/^[-+]?\d+$/.test(inputText))fault('SCANF_INTEGER','scanfで整数として読み取れない入力値です。1行に1つ、整数を入力してください。',statement);
      const converted=convertScalarValue(Number(inputText),'int');
      if(!converted.ok)fault('SCANF_VALUE',converted.error,statement);
      emit('scanf',statement,{target:name,scanfInput:{
        specifier:'%d',target:name,targetType:'int',rawInput,inputDisplay:inputText,
        storedDisplay:displayScalarValue(converted.value,'int')
      }},{write:{name,type:'int',value:converted.value},nextInputIndex:next+1});
      return true;
    }
    // Split statements only inside the catalog's contentRange. This does not
    // discover functions or synthesize a different C source/main function.
    function parseBody(fn, masked, budget){
      const definition = fn.definitions[0], range = definition.contentRange;
      const nodes = [], names = new Set(fn.name === 'main' ? [] : definition.parameters.map(p => p.name));
      let start = range.start.offset, quote = null, escaped = false, parentheses = 0;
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
      function branchReturn(open){
        if(masked[open]!=='{')fault('BRANCH_FORM','if/elseは波かっこ付きのreturn本文だけに対応しています。',nodeAt(open,open+1),'validation');
        const close=balanced(open,'{','}'),begin=skipSpace(open+1),text=masked.slice(begin,close).trim(),node=nodeAt(begin,close);
        const match=/^return\s+([\s\S]+);$/.exec(text);
        if(!match)fault('BRANCH_RETURN','分岐の各本文にはreturn 整数式;が必要です。入れ子・複合本文は現在の対応範囲外です。',node,'validation');
        node.kind='return';node.expr=match[1].trim();
        checkExpression(node.expr,node);
        if(!inspectConditionalExpressionSyntax(node.expr))fault('RETURN_SYNTAX','return式の構文を確認してください。',node,'validation');
        if(++budget.count>limits.statements)fault('STATEMENT_LIMIT','本文の文数が開発用上限を超えています。',node,'validation',true);
        // range excludes whitespace after the return statement.
        node.end=begin+text.length;node.range.end=position(node.end);
        return {node,close};
      }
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
      function parseBranch(begin){
        const marker=nodeAt(begin,begin+2);
        if(fn.name==='main')fault('BRANCH_CONTEXT','FUNCTIONの分岐returnはサブ関数直下だけに対応しています。',marker,'validation');
        const open=skipSpace(begin+2);
        if(masked[open]!=='(')fault('BRANCH_FORM','ifの条件を括弧で囲んでください。',marker,'validation');
        const conditionEnd=balanced(open,'(',')'),condition=masked.slice(open+1,conditionEnd).trim();
        const operands=checkCondition(condition,marker,'if条件');
        const yes=branchReturn(skipSpace(conditionEnd+1));
        const elseStart=skipSpace(yes.close+1);
        if(!/^else\b/.test(masked.slice(elseStart)))fault('BRANCH_ELSE','このStageの分岐returnはif/elseの両側が必要です。',nodeAt(elseStart,elseStart+1),'validation');
        const no=branchReturn(skipSpace(elseStart+4)),node=nodeAt(begin,no.close+1);
        if(++budget.count>limits.statements)fault('STATEMENT_LIMIT','本文の文数が開発用上限を超えています。',node,'validation',true);
        node.kind='branch';node.condition=condition;node.operands=operands;node.ifReturn=yes.node;node.elseReturn=no.node;
        nodes.push(node);start=no.close+1;
        return no.close;
      }
      function parseFor(structure){
        const begin=structure.keywordRange.start.offset, end=structure.range.end.offset;
        const node=nodeAt(begin,end);
        if(fn.name==='main' || !structure.bodyRange) fault('FOR_CONTEXT','サブ関数直下の波かっこ付きforだけに対応しています。',node,'validation');
        const bodyOpen=structure.bodyRange.start.offset, bodyEnd=structure.bodyRange.end.offset-1;
        const header=parseForHeader(masked.slice(begin,bodyOpen+1),{clauseRanges:true,allowIdentifierUpdate:false});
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
        const body=[];
        let first=skipSpace(bodyOpen+1);
        // 事前検査済みの単文列を元ソース座標に結び付けます。文字定数内のセミコロンは区切りません。
        const tokens=masked.slice(bodyOpen+1,bodyEnd).matchAll(/'(?:\\[\s\S]|[^'\\])*'|;/g);
        for(const token of tokens){
          if(token[0]!==';') continue;
          const end=bodyOpen+2+token.index, part=nodeAt(first,end);
          const statement=parseFunctionForStatement(masked.slice(first,end));
          if(!statement) fault('FOR_BODY','for本体には対応するスカラー代入・更新だけを記述してください。',part,'validation');
          const write={...part,...statement};
          count(write);
          checkWrite(write);
          body.push(write);
          first=skipSpace(end);
        }
        if(first!==bodyEnd) fault('FOR_BODY','for本体の文末を確認してください。',node,'validation');
        nodes.push({...node,kind:'for',init,condition,update,body});
        start=end;
        return end-1;
      }
      const forAt=new Map(fn.structures.filter(item=>fn.name!=='main' && item.kind==='for').map(item=>[item.keywordRange.start.offset,item]));
      function parse(end){
        const raw = masked.slice(start,end), leading = raw.search(/\S/);
        if(leading < 0){start=end;return;}
        const node = nodeAt(start+leading,end), text = raw.trim();start=end;
        if(++budget.count > limits.statements) fault('STATEMENT_LIMIT','本文の文数が開発用上限を超えています。',node,'validation',true);
        const calls = catalog.calls.filter(c => c.range.start.offset >= node.start && c.range.end.offset <= node.end);
        if(calls.length){
          const call = calls[0];
          if(fn.name !== 'main' || calls.length !== 1 || !call.directMainAssignment) fault('CALL_CONTEXT','main直下のint/double変数への単純な呼出代入だけを扱います。',node,'validation');
          const callee = catalog.functions.find(f => f.name === call.callee);
          node.kind='call';node.call=call;node.callee=callee;
          node.arguments=call.arguments.map(arg => masked.slice(arg.range.start.offset,arg.range.end.offset).trim());
          for(const expr of node.arguments) checkExpression(expr,node);
          nodes.push(node);return;
        }
        const multiple = parseMultipleScalarDeclaration(text), single = matchScalarDeclaration(text);
        if(multiple.matched || single){
          if(multiple.matched && !multiple.ok) fault('DECLARATION_SYNTAX',multiple.message,node,'validation');
          node.kind='declare';node.type=multiple.matched ? multiple.type : single[1];
          node.declarators=multiple.matched ? multiple.declarators : [{name:single[2],expr:single[3]}];
          if(fn.name !== 'main' && !['int','double'].includes(node.type)) fault('LOCAL_TYPE','サブ関数の局所宣言はint/doubleだけです。',node,'validation');
          for(const item of node.declarators){checkedName(item.name,node);if(names.has(item.name)) fault('DUPLICATE_LOCAL','仮引数または局所変数の名前が重複しています。',node,'validation');names.add(item.name);if(item.expr !== undefined) checkExpression(item.expr,node);}
        }else if(/^return\b/.test(text)){
          const match=text.match(/^return\s+([\s\S]+);$/);
          if(!match) fault('RETURN_SYNTAX','returnには整数式とセミコロンが必要です。',node,'validation');
          node.kind='return';node.expr=match[1].trim();checkExpression(node.expr,node);
          if(fn.name === 'main' && !/^0$/.test(node.expr)) fault('MAIN_RETURN','mainは従来のreturn 0;だけを扱います。',node,'validation');
        }else if(fn.name === 'main' && /^scanf\b/.test(text)){
          const match=/^scanf\s*\(\s*"%d"\s*,\s*&\s*([A-Za-z_]\w*)\s*\)\s*;$/.exec(text);
          if(!match)fault('SCANF_FORMAT','FUNCTIONではmain直下のscanf("%d", &int変数);だけに対応しています。',node,'validation');
          node.kind='scanf';node.name=match[1];checkedName(node.name,node);
        }else if(fn.name === 'main' && matchSimplePrintfStatement(text)){
          const match=matchSimplePrintfStatement(text);node.kind='printf';
          if(match[1].includes('%%')) fault('PRINTF_FORMAT','printfの%%は現在未対応です。',node,'validation');
          node.parsedFormat=parsePrintfFormat(match[1]);if(!node.parsedFormat.ok) fault('PRINTF_FORMAT',node.parsedFormat.error,node,'validation');
          node.args=match[2] ? splitArgs(match[2]) : [];for(const expr of node.args) checkExpression(expr,node);
        }else{
          const match=text.match(/^([A-Za-z_]\w*)\s*=\s*([\s\S]+);$/);
          if(!match) fault('UNSUPPORTED_STATEMENT','この本文はL-FUNC3の直線的な宣言・代入・return対応範囲外です。',node,'validation');
          node.kind='assign';node.name=match[1];node.expr=match[2];checkedName(node.name,node);checkExpression(node.expr,node);
        }
        nodes.push(node);
      }
      for(let i=start;i<range.end.offset;i++){
        const ch=masked[i];
        if(escaped){escaped=false;continue;}
        if(quote){if(ch==='\\')escaped=true;else if(ch===quote)quote=null;continue;}
        if(ch==='"'||ch==="'"){quote=ch;continue;}
        if(parentheses===0 && forAt.has(i) && !masked.slice(start,i).trim()){
          i=parseFor(forAt.get(i));continue;
        }
        if(parentheses===0 && /^if\b/.test(masked.slice(i)) && !masked.slice(start,i).trim()){
          i=parseBranch(i);continue;
        }
        if(ch==='{'||ch==='}') fault('NESTED_BODY','関数コアでは入れ子の本文や分岐を実行しません。',nodeAt(i,i+1),'validation');
        if(ch==='(')parentheses++;if(ch===')')parentheses--;
        if(ch===';'&&parentheses===0)parse(i+1);
      }
      if(masked.slice(start,range.end.offset).trim()) fault('STATEMENT_SYNTAX','文末のセミコロンまたは対応する本文がありません。',nodeAt(start,range.end.offset),'validation');
      if(fn.name !== 'main' && !nodes.some(n => n.kind==='return'||n.kind==='branch')) fault('MISSING_RETURN','サブ関数にreturnがありません。',nodeAt(range.start.offset,range.end.offset),'validation');
      return nodes;
    }
    function tick(statement){
      if(++statementsExecuted > limits.steps) fault('EXECUTION_LIMIT','実行文数が開発用上限を超えています。',statement,'runtime',true);
    }
    function call(statement, bodies){
      const target=statement.call.assignmentTarget,fn=statement.callee;
      if(!hasOwnSymbol(main.state.variables,target)||!['int','double'].includes(executionScalarType(main.state,target))) fault('CALL_TARGET','戻り値の代入先は宣言済みint/doubleスカラーが必要です。',statement);
      const signature=fn.descriptor,parameters=fn.definitions[0].parameters;
      if(!signature || !['int','double'].includes(signature.returnType) || !Array.isArray(signature.parameterTypes) ||
        signature.parameterTypes.length>4 || signature.parameterTypes.length!==parameters.length ||
        signature.parameterTypes.some((type,i)=>!['int','double'].includes(type)||type!==parameters[i].type)) fault('FUNCTION_SIGNATURE','関数署名descriptorの整合を確認できません。',statement,'validation');
      if(statement.arguments.length!==signature.parameterTypes.length) fault('ARGUMENT_COUNT','実引数の個数が関数署名と一致しません。',statement);
      const bindings=statement.arguments.map((expr,i) => {
        if(!/^[A-Za-z_]\w*$/.test(expr)&&!/^(?:[+-]\s*)?(?:\d+\.\d*|\.\d+|\d+)$/.test(expr)) fault('ARGUMENT_FORM','実引数はint/doubleスカラーまたは10進整数/小数リテラルだけです。',statement);
        const result=expressionValue(expr,main,statement,false);
        if(!['int','double'].includes(result.type)) fault('ARGUMENT_TYPE','実引数はint/double型だけです。',statement);
        const type=signature.parameterTypes[i],converted=convertScalarValue(result.value,type);
        if(!converted.ok)fault('ARGUMENT_VALUE',converted.error,statement);
        return {expression:expr,sourceType:result.type,sourceValue:result.value,sourceDisplay:displayScalarValue(result.value,result.type),parameterName:parameters[i].name,parameterType:type,value:converted.value,display:displayScalarValue(converted.value,type)};
      });
      if(callCount>=limits.calls) fault('CALL_LIMIT','関数呼出数が開発用上限に達しました。',statement,'runtime',true);
      const callId=++callCount;
      emit('call',statement,{callId,calleeName:fn.name,argumentBindings:bindings.map(b=>({...b}))},
        undefined,trace?{target,returnType:signature.returnType}:undefined);
      const callee = {functionName:fn.name,scopeId:fn.name+'#'+callId,callId,callLineNo:statement.lineNo,state:createMainExecutionState()};
      parameters.forEach((param,i)=>declareExecutionScalar(callee.state,param.name,bindings[i].value,param.type));
      emit('arguments',statement,{lineNo:fn.definitions[0].headerRange.start.line,range:fn.definitions[0].headerRange,
        argumentBindings:bindings.map(b=>({...b}))},{frame:callee});
      let control={kind:'normal'};
      for(let node of bodies.get(fn.name)){
        tick(node);
        if(node.kind==='branch'){
          if(!containsMathFunctionCandidate(node.condition))for(const operand of node.operands)expressionValue(operand,active,node,false);
          const evaluated=expressionValue(node.condition,active,node,false),conditionMet=evaluated.value!==0;
          emit('branch-decision',node,{branchDecision:{condition:node.condition,conditionMet,selectedBranch:conditionMet?'if':'else',comparison:evaluated.comparison ? {...evaluated.comparison} : null},...expressionMetadata(evaluated)},
            undefined,trace?{conditionType:evaluated.type,conditionValue:evaluated.value}:undefined);
          node=conditionMet?node.ifReturn:node.elseReturn;tick(node);
        }
        if(node.kind==='declare')declare(active,node);
        else if(node.kind==='assign')assign(active,node);
        else if(node.kind==='for')runFor(node,active);
        else if(node.kind==='return'){
          const result=expressionValue(node.expr,active,node,false),converted=convertScalarValue(result.value,signature.returnType);
          if(!converted.ok)fault('RETURN_VALUE',converted.error,node);
          emit('return',node,{returnValue:converted.value,returnType:signature.returnType,
            returnDisplay:displayScalarValue(converted.value,signature.returnType),
            returnExpression:{expression:node.expr,type:result.type,value:result.value,display:displayScalarValue(result.value,result.type)},
            ...expressionMetadata(result)});
          control={kind:'return',value:converted.value,type:signature.returnType};
          break;
        }
      }
      if(control.kind!=='return')fault('MISSING_RETURN','戻り値が確定しませんでした。',statement);
      // 既存の診断優先順を維持し、呼出元の予算を格納先変換より先に確認する。
      recordCapacity(statement,main,0,output.length);
      const write = prepareWrite(main,target,control.value,statement);
      emit('return-assign',statement,{callId,calleeName:fn.name,target,
        returnValue:control.value,returnType:control.type,returnDisplay:displayScalarValue(control.value,control.type),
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
      for(const node of bodies.get('main')){
        tick(node);
        if(node.kind==='declare')declare(main,node);
        else if(node.kind==='assign')assign(main,node);
        else if(node.kind==='call')call(node,bodies);
        else if(node.kind==='printf')print(node);
        else if(node.kind==='scanf'){if(!readInput(node)){status='waiting-input';break;}}
        else if(node.kind==='return'){emit('program-end',node);break;}
      }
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
