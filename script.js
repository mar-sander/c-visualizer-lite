const samples = {
  basic: `#include <stdio.h>\n\nint main(void){\n    int a = 3;\n    int b = 5;\n    int c = a + b;\n    printf("%d\\n", c);\n    return 0;\n}`,
  assign: `#include <stdio.h>\n\nint main(void){\n    int score = 60;\n    score = score + 15;\n    printf("%d\\n", score);\n    return 0;\n}`,
  ifSimple: `#include <stdio.h>\n\nint main(void){\n    int score = 78;\n    if(score >= 60){\n        printf("合格です\\n");\n    }\n    return 0;\n}`,
  ifElse: `#include <stdio.h>\n\nint main(void){\n    int score = 45;\n    if(score >= 60){\n        printf("合格です\\n");\n    }else{\n        printf("もう一度挑戦\\n");\n    }\n    return 0;\n}`,
  nestedIf: `#include <stdio.h>\n\nint main(void){\n    int score = 75;\n\n    if(score >= 60){\n        if(score >= 80){\n            printf("高得点です\\n");\n        }else{\n            printf("合格です\\n");\n        }\n    }\n\n    return 0;\n}`,
  forBasic: `#include <stdio.h>\n\nint main(void){\n    int i;\n\n    for(i = 0; i < 5; i++){\n        printf("%d\\n", i);\n    }\n\n    return 0;\n}`,
  arrayFor: `#include <stdio.h>\n\nint main(void){\n    int a[5] = {10, 20, 30, 40, 50};\n    int i;\n\n    for(i = 0; i < 5; i++){\n        printf("%d\\n", a[i]);\n    }\n\n    return 0;\n}`,
  forIf: `#include <stdio.h>\n\nint main(void){\n    int i;\n\n    for(i = 0; i < 10; i++){\n        if(i % 2 == 0){\n            printf("%d\\n", i);\n        }\n    }\n\n    return 0;\n}`,
  nestedFor: `#include <stdio.h>\n\nint main(void){\n    int i;\n    int j;\n\n    for(i = 1; i <= 3; i++){\n        for(j = 1; j <= i; j++){\n            printf("*");\n        }\n        printf("\\n");\n    }\n\n    return 0;\n}`,
  whileBasic: `#include <stdio.h>\n\nint main(void){\n    int i = 1;\n\n    while(i <= 5){\n        printf("%d\\n", i);\n        i++;\n    }\n\n    return 0;\n}`,
  scanfInput: `#include <stdio.h>\n\nint main(void){\n    int score;\n\n    scanf("%d", &score);\n\n    if(score >= 60){\n        printf("合格です\\n");\n    }else{\n        printf("不合格です\\n");\n    }\n\n    return 0;\n}`,
  unsupported: `#include <stdio.h>\n\nint main(void){\n    int number = 2;\n\n    switch(number){\n        case 1:\n            printf("one\\n");\n            break;\n        default:\n            printf("other\\n");\n            break;\n    }\n\n    return 0;\n}`
};

// scanfを使うサンプルだけ、コードと一緒に専用入力欄の値も準備します。
const sampleScanfInputs = {
  scanfInput: '75'
};

// 数値の 0 と区別して、まだ値が入っていない状態を表します。
const UNINITIALIZED = Symbol('uninitialized');

// 学習用途とブラウザ上の表示負荷を考慮し、1次元配列の要素数を制限します。
const MAX_ARRAY_LENGTH = 100;

// ブラウザ停止を防ぐため、ソース上の各for文で本体へ入れる累計回数を制限します。
const MAX_FOR_ITERATIONS = 500;

// main直下の各while文は、それぞれ独立して本体へ入れる回数を制限します。
const MAX_WHILE_ITERATIONS = 500;

// for文は直接入れ子にする形だけ、最大3階層まで扱います。
const MAX_FOR_NESTING_DEPTH = 3;
const FOR_NESTING_LABELS = [null, '外側for', '内側for', '最奥for'];

// for文の説明は6反復まで全件を表示し、それ以上は先頭3反復と最終反復へ圧縮します。
const MAX_FULL_FOR_EXPLANATION_ITERATIONS = 6;
const LEADING_FOR_EXPLANATION_ITERATIONS = 3;

// while文の説明も6反復までは全件を表示し、7反復以上は先頭3反復と最終反復へ圧縮します。
const MAX_FULL_WHILE_EXPLANATION_ITERATIONS = 6;
const LEADING_WHILE_EXPLANATION_ITERATIONS = 3;

// Stage 1Aで扱う配列宣言らしい行かを、scalar宣言より先に見分けます。
function looksLikeArrayDeclaration(text){
  return /^(?:int|char|float|double)\s+[A-Za-z_]\w*\s*\[/.test(String(text).trim());
}

// 配列要素らしい記述を、文字列やコメントを除いたコードから見つけます。
function containsArrayElementSyntax(text){
  return /\b[A-Za-z_]\w*\s*\[/.test(String(text));
}

// L-EXAM1: side effectのない整数添字。通常の式parserと同じ優先順位を使います。
const ARRAY_INDEX_LIMITS = Object.freeze({characters:2048, tokens:256, depth:32});
function inspectArrayIndexExpression(expression){
  const source = String(expression).trim();
  if(!source || source.length > ARRAY_INDEX_LIMITS.characters) return false;
  const tokenized = tokenizeExpression(source);
  if(!tokenized.ok || tokenized.tokens.length > ARRAY_INDEX_LIMITS.tokens || /\+\+|--/.test(source)) return false;
  if(tokenized.tokens.some((token,index) => isExplicitCastType(token) &&
      tokenized.tokens[index-1] === '(' && tokenized.tokens[index+1] === ')')){
    // Casts may take real operands, but the resulting index still has to be int.
    if(tokenized.tokens.some((token,index) => SafeMathBuiltins.isName(token) && tokenized.tokens[index+1] === '(')) return false;
    return inspectConditionalExpressionSyntax(source,false,true) &&
      !findComparison(stripWrappingParentheses(source)).comparison;
  }
  let parentheses = 0, unaryCount = 0, expectsOperand = true;
  for(const token of tokenized.tokens){
    if(!/^(?:[A-Za-z_]\w*|\d+|[()+\-*/%])$/.test(token) || C_SYNTAX_TYPES.has(token) || C_SYNTAX_KEYWORDS.has(token)) return false;
    if(token === '(') parentheses++;
    if(token === ')') parentheses--;
    if(expectsOperand && (token === '+' || token === '-')) unaryCount++;
    if(parentheses < 0 || parentheses + unaryCount > ARRAY_INDEX_LIMITS.depth) return false;
    expectsOperand = token !== ')' && !/^(?:[A-Za-z_]\w*|\d+)$/.test(token);
  }
  return parentheses === 0 && inspectConditionalExpressionSyntax(source);
}

function parseSupportedArrayAccess(text){
  const match = String(text).trim().match(
    /^([A-Za-z_]\w*)\s*\[\s*([^\[\]]+?)\s*\]$/
  );
  if(!match) return null;
  const sourceIndex = match[2].trim();
  if(!inspectArrayIndexExpression(sourceIndex)) return null;
  const isFixedIndex = /^[+-]?\d+$/.test(sourceIndex);
  const isVariableIndex = /^[A-Za-z_]\w*$/.test(sourceIndex);
  return {
    source:match[0],
    name:match[1],
    sourceIndex,
    indexKind:isFixedIndex ? 'fixed' : isVariableIndex ? 'variable' : 'expression',
    indexVariable:isVariableIndex ? sourceIndex : null,
    resolvedIndex:isFixedIndex ? normalizeIntegerZero(Number(sourceIndex)) : null
  };
}

// main直下の1次元配列宣言を読み取ります。
function parseArrayDeclaration(text){
  const trimmed = String(text).trim();
  if(!looksLikeArrayDeclaration(trimmed)) return { matched:false };

  const typeMatch = trimmed.match(/^(int|char|float|double)\b/);
  const type = typeMatch?.[1];
  if(type !== 'int' && type !== 'float'){
    return {
      matched:true,
      ok:false,
      title:'この型の配列は未対応',
      message:'現在のVisualizerでは、基本的な1次元int・float配列だけに対応しています。'
    };
  }

  if(/\]\s*\[/.test(trimmed)){
    return {
      matched:true,
      ok:false,
      title:'2次元以上の配列は未対応',
      message:'現在のVisualizerでは、角かっこを1組だけ使う基本的な1次元int・float配列に対応しています。'
    };
  }

  const match = trimmed.match(
    /^(?:int|float)\s+([A-Za-z_]\w*)\s*\[\s*([^\]]*)\s*\]\s*(?:=\s*\{([^{}]*)\})?\s*;$/
  );
  if(!match){
    return {
      matched:true,
      ok:false,
      title:'配列宣言の書き方を確認',
      message:'配列は <code>int a[5];</code> または <code>int a[5] = {10, 2};</code> のように、1行で宣言してください。'
    };
  }

  const name = match[1];
  const sizeText = match[2].trim();
  const initializerText = match[3];
  if(sizeText === '0'){
    return {
      matched:true,
      ok:false,
      title:'配列の要素数が範囲外',
      message:`現在のVisualizerで扱える配列の要素数は1～${MAX_ARRAY_LENGTH}です。これはC言語自体の制限ではありません。`
    };
  }

  if(!/^[1-9][0-9]*$/.test(sizeText)){
    return {
      matched:true,
      ok:false,
      title:'配列の要素数を確認',
      message:`配列の要素数には、1～${MAX_ARRAY_LENGTH}の10進正整数を直接書いてください。変数や計算式は現在未対応です。`
    };
  }

  const length = Number(sizeText);
  if(length > MAX_ARRAY_LENGTH){
    return {
      matched:true,
      ok:false,
      title:'配列の要素数が範囲外',
      message:`現在のVisualizerで扱える配列の要素数は1～${MAX_ARRAY_LENGTH}です。これはC言語自体の制限ではありません。`
    };
  }

  if(initializerText === undefined){
    return {
      matched:true,
      ok:true,
      name,
      type,
      length,
      values:Array(length).fill(UNINITIALIZED),
      initializerCount:0,
      hasInitializer:false
    };
  }

  const rawItems = initializerText.split(',');
  const items = rawItems.map(item => item.trim());
  if(items.length === 0 || items.some(item => item === '')){
    return {
      matched:true,
      ok:false,
      title:'initializerの値を確認',
      message:'initializerには' + (type === 'int' ? '整数' : '数値') + 'を1つ以上書き、末尾にはカンマを付けないでください。'
    };
  }
  if(items.some(item => /^[+-]?0\d+$/.test(item))){
    return { matched:true, ok:false, title:'8進整数表記は未対応',
      message:'先頭0が付く複数桁の整数は未対応です。整数は10進表記で書いてください。' };
  }
  if(type === 'int' && items.some(item => !isSimpleIntegerLiteral(item))){
    return {
      matched:true,
      ok:false,
      title:'initializerは整数だけに対応',
      message:'現在のinitializerでは、変数や計算式ではなく、単純な符号付き整数を使用してください。'
    };
  }
  if(items.length > length){
    return {
      matched:true,
      ok:false,
      title:'initializerの値が多すぎます',
      message:`配列 <code>${name}</code> の要素数は${length}ですが、initializerには${items.length}個の値があります。配列は作らず、ここで停止します。`
    };
  }

  const values = [];
  for(const item of items){
    if(type === 'int'){
      values.push(normalizeIntegerZero(Number(item)));
      continue;
    }
    if(!isSimpleIntegerLiteral(item) && !/^[+-]?(?:\d+\.\d*|\.\d+)[fF]?$/.test(item)){
      return { matched:true, ok:false, title:'float配列の初期値を確認',
        message:'符号付きの10進整数か、小数点を含む数値を並べてください。小数にはfまたはFを付けられます。' };
    }
    const literal = evaluateArithmeticExpression(item, Object.create(null));
    const stored = literal.ok ? convertScalarValue(literal.value, type) : literal;
    if(!stored.ok) return { matched:true, ok:false, title:'float配列の初期値を確認', message:stored.error };
    values.push(stored.value);
  }
  while(values.length < length) values.push(0);

  return {
    matched:true,
    ok:true,
    name,
    type,
    length,
    values,
    initializerCount:items.length,
    hasInitializer:true
  };
}

function escapeHtml(str){
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 色だけでコードの役割を見分けやすくするための、軽量なC言語用ハイライトです。
// 解析機能とは独立しており、入力された文字列そのものは変更しません。
const C_SYNTAX_KEYWORDS = new Set([
  'break', 'case', 'const', 'continue', 'default', 'do', 'else', 'enum',
  'extern', 'for', 'goto', 'if', 'register', 'return', 'sizeof', 'static',
  'struct', 'switch', 'typedef', 'union', 'volatile', 'while'
]);

const C_SYNTAX_TYPES = new Set([
  'char', 'double', 'float', 'int', 'long', 'short', 'signed', 'unsigned', 'void'
]);

function syntaxSpan(className, text){
  return `<span class="${className}">${escapeHtml(text)}</span>`;
}

function isPreprocessorStart(code, index){
  const lineStart = code.lastIndexOf('\n', index - 1) + 1;
  return /^\s*$/.test(code.slice(lineStart, index));
}

function isIncludeHeaderStart(code, index){
  const lineStart = code.lastIndexOf('\n', index - 1) + 1;
  return /^\s*#\s*include\s*$/.test(code.slice(lineStart, index));
}

function highlightCCode(code){
  const source = String(code);
  let html = '';
  let index = 0;
  let inBlockComment = false;

  while(index < source.length){
    if(inBlockComment){
      const commentEnd = source.indexOf('*/', index);
      const end = commentEnd === -1 ? source.length : commentEnd + 2;
      html += syntaxSpan('syntax-comment', source.slice(index, end));
      index = end;
      inBlockComment = commentEnd === -1;
      continue;
    }

    if(source.startsWith('//', index)){
      const lineEnd = source.indexOf('\n', index);
      const end = lineEnd === -1 ? source.length : lineEnd;
      html += syntaxSpan('syntax-comment', source.slice(index, end));
      index = end;
      continue;
    }

    if(source.startsWith('/*', index)){
      const commentEnd = source.indexOf('*/', index + 2);
      const end = commentEnd === -1 ? source.length : commentEnd + 2;
      html += syntaxSpan('syntax-comment', source.slice(index, end));
      index = end;
      inBlockComment = commentEnd === -1;
      continue;
    }

    const character = source[index];

    if(character === '"' || character === "'"){
      const quote = character;
      let end = index + 1;
      let escaped = false;

      while(end < source.length){
        const current = source[end];
        end++;

        if(escaped){
          escaped = false;
          continue;
        }
        if(current === '\\'){
          escaped = true;
          continue;
        }
        if(current === quote) break;
      }

      html += syntaxSpan('syntax-string', source.slice(index, end));
      index = end;
      continue;
    }

    if(character === '#' && isPreprocessorStart(source, index)){
      const directiveMatch = source.slice(index).match(/^#\s*[A-Za-z_][A-Za-z0-9_]*/);
      const directive = directiveMatch ? directiveMatch[0] : '#';
      html += syntaxSpan('syntax-preprocessor', directive);
      index += directive.length;
      continue;
    }

    if(character === '<' && isIncludeHeaderStart(source, index)){
      const headerEnd = source.indexOf('>', index + 1);
      if(headerEnd !== -1){
        html += syntaxSpan('syntax-header', source.slice(index, headerEnd + 1));
        index = headerEnd + 1;
        continue;
      }
    }

    const identifierMatch = source.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if(identifierMatch){
      const identifier = identifierMatch[0];
      let className = '';

      if(C_SYNTAX_TYPES.has(identifier)){
        className = 'syntax-type';
      }else if(C_SYNTAX_KEYWORDS.has(identifier)){
        className = 'syntax-keyword';
      }else{
        const afterIdentifier = source.slice(index + identifier.length);
        if(/^\s*\(/.test(afterIdentifier)) className = 'syntax-function';
      }

      html += className ? syntaxSpan(className, identifier) : escapeHtml(identifier);
      index += identifier.length;
      continue;
    }

    const numberMatch = source.slice(index).match(/^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)(?:[uUlLfF]+)?/);
    if(numberMatch){
      html += syntaxSpan('syntax-number', numberMatch[0]);
      index += numberMatch[0].length;
      continue;
    }

    if(/[+\-*\/%=<>!&|^~?:]/.test(character)){
      html += syntaxSpan('syntax-operator', character);
      index++;
      continue;
    }

    html += escapeHtml(character);
    index++;
  }

  return html;
}

function syncCodeEditorScroll(){
  const input = document.getElementById('codeInput');
  const highlight = document.getElementById('codeHighlight');
  const lineNumbers = document.getElementById('codeLineNumbers');
  if(!input || !highlight || !lineNumbers) return;

  highlight.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  lineNumbers.style.transform = `translateY(${-input.scrollTop}px)`;
}

// 入力内容に合わせて親エディタを伸縮し、行番号・色分け表示も同じ高さへ追従させます。
function resizeCodeEditor(){
  const editor = document.getElementById('codeEditor');
  const input = document.getElementById('codeInput');
  if(!editor || !input) return;

  const scrollLeft = input.scrollLeft;
  editor.style.height = '';

  const baseHeight = editor.offsetHeight;
  const editorFrameHeight = Math.max(0, editor.offsetHeight - input.offsetHeight);
  const horizontalScrollbarHeight = Math.max(0, input.offsetHeight - input.clientHeight);
  const contentHeight = input.scrollHeight + editorFrameHeight + horizontalScrollbarHeight;

  editor.style.height = `${Math.ceil(Math.max(baseHeight, contentHeight))}px`;
  input.scrollTop = 0;
  input.scrollLeft = scrollLeft;
}

function resizeScanfInput(){
  const input = document.getElementById('scanfInput');
  if(!input) return;

  input.style.height = 'auto';
  const styles = window.getComputedStyle(input);
  const minHeight = Number.parseFloat(styles.minHeight) || 0;
  const borderHeight = input.offsetHeight - input.clientHeight;
  input.style.height = `${Math.ceil(Math.max(minHeight, input.scrollHeight + borderHeight))}px`;
}

function updateCodeEditor(){
  const input = document.getElementById('codeInput');
  const highlight = document.getElementById('codeHighlight');
  const lineNumbers = document.getElementById('codeLineNumbers');
  if(!input || !highlight || !lineNumbers) return;

  const code = input.value.replace(/\r\n/g, '\n');
  const lineCount = code.split('\n').length;
  highlight.innerHTML = highlightCCode(code);
  lineNumbers.textContent = Array.from({ length:lineCount }, (_, index) => index + 1).join('\n');
  resizeCodeEditor();
  syncCodeEditorScroll();
}

function initializeCodeEditor(){
  const input = document.getElementById('codeInput');
  const highlight = document.getElementById('codeHighlight');
  const lineNumbers = document.getElementById('codeLineNumbers');
  if(!input || !highlight || !lineNumbers) return;

  input.addEventListener('input', updateCodeEditor);
  input.addEventListener('scroll', syncCodeEditorScroll);
  updateCodeEditor();
}

function initializeScanfInput(){
  const input = document.getElementById('scanfInput');
  if(!input) return;

  input.addEventListener('input', resizeScanfInput);
  resizeScanfInput();
}

function setScopeAccordionExpanded(accordion, expanded){
  const toggle = accordion?.querySelector('.scope-toggle');
  const summary = accordion?.querySelector('.scope-summary');
  const details = accordion?.querySelector('.scope-details');
  const label = toggle?.querySelector('.scope-toggle-label');
  const icon = toggle?.querySelector('.scope-toggle-icon');
  if(!toggle || !summary || !details || !label || !icon) return;

  accordion.classList.toggle('is-expanded', expanded);
  toggle.setAttribute('aria-expanded', String(expanded));
  summary.setAttribute('aria-hidden', String(expanded));
  details.setAttribute('aria-hidden', String(!expanded));
  label.textContent = expanded ? '閉じる' : '詳しく見る';
  icon.textContent = expanded ? '▲' : '▼';
}

function initializeScopeAccordion(){
  const accordion = document.getElementById('scopeAccordion');
  const toggle = document.getElementById('scopeToggle');
  if(!accordion || !toggle) return;

  setScopeAccordionExpanded(accordion, false);
  toggle.addEventListener('click', () => {
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    setScopeAccordionExpanded(accordion, !expanded);
  });
}

function initializeBackToTop(){
  const button = document.getElementById('backToTop');
  if(!button) return;

  const updateVisibility = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const visible = scrollTop > 480;
    button.classList.toggle('is-visible', visible);
    button.setAttribute('aria-hidden', String(!visible));
    button.tabIndex = visible ? 0 : -1;
  };

  window.addEventListener('scroll', updateVisibility, { passive:true });
  button.addEventListener('click', () => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    window.scrollTo({ top:0, behavior:reduceMotion ? 'auto' : 'smooth' });
  });
  updateVisibility();
}

function initializeResponsiveAutoGrow(){
  const resizeInputs = () => {
    resizeCodeEditor();
    resizeScanfInput();
  };

  window.addEventListener('resize', resizeInputs);
  window.addEventListener('load', resizeInputs);
}

function resetCode(){
  const codeInput = document.getElementById('codeInput');
  const scanfInput = document.getElementById('scanfInput');
  codeInput.value = '';
  codeInput.scrollTop = 0;
  codeInput.scrollLeft = 0;
  if(scanfInput){
    scanfInput.value = '';
    resizeScanfInput();
  }
  document.getElementById('outputResult').textContent = '';
  document.getElementById('variableState').innerHTML = '';
  document.getElementById('stepResult').innerHTML = '';
  document.getElementById('codePreview').innerHTML = '';
  document.getElementById('hintResult').innerHTML = '';
  updateCodeEditor();
}

function loadSample(type){
  const codeInput = document.getElementById('codeInput');
  const scanfInput = document.getElementById('scanfInput');
  codeInput.value = samples[type] || '';
  codeInput.scrollTop = 0;
  codeInput.scrollLeft = 0;
  if(scanfInput){
    scanfInput.value = sampleScanfInputs[type] || '';
    resizeScanfInput();
  }
  visualizeCode();
}

function addAnalysis(map, lineNo, text){
  if(!map[lineNo]) map[lineNo] = [];
  map[lineNo].push(text);
}

function addHint(list, lineNo, title, text){
  const prefix = lineNo ? `${lineNo}行目：` : '';
  list.push(`<div class="warning-line"><strong>${prefix}${title}</strong><br>${text}</div>`);
  // Keep source locations separate from localized display text.
  (list.diagnostics ??= []).push({ lineNo:lineNo ?? null, title, message:text });
}

function shouldProbablyEndWithSemicolon(trimmed){
  if(trimmed === '') return false;
  if(trimmed.endsWith(';')) return false;
  if(trimmed.endsWith('{') || trimmed.endsWith('}')) return false;
  if(/^#/.test(trimmed)) return false;
  if(/^if\s*\(/.test(trimmed)) return false;
  if(/^else\b/.test(trimmed)) return false;
  if(/^for\s*\(/.test(trimmed)) return false;
  if(/^while\s*\(/.test(trimmed)) return false;
  return /(=|printf\s*\(|return\b|(?:int|float|double|char)\s+)/.test(trimmed);
}


function countSemicolonsOutsideString(text){
  let count = 0;
  let quote = null;
  let escape = false;
  for(const ch of text){
    if(escape){
      escape = false;
      continue;
    }
    if(ch === '\\' && quote){
      escape = true;
      continue;
    }
    if(ch === quote){
      quote = null;
      continue;
    }
    if(!quote && (ch === '"' || ch === "'")){
      quote = ch;
      continue;
    }
    if(ch === ';' && !quote) count++;
  }
  return count;
}

function hasMultipleStatementsOnOneLine(trimmed){
  if(/^for\s*\(/.test(trimmed)) return false;
  return countSemicolonsOutsideString(trimmed) >= 2;
}

// symbol tableでは、Object.prototypeではなく実際に宣言した名前だけを確認します。
function hasOwnSymbol(symbolTable, name){
  return Object.prototype.hasOwnProperty.call(symbolTable, name);
}

function splitScalarDeclarators(text){
  const parts = [];
  const stack = [];
  let quote = null;
  let escaped = false;
  let start = 0;
  const closing = { ')':'(', ']':'[', '}':'{' };
  for(let index = 0; index < text.length; index++){
    const ch = text[index];
    if(escaped){ escaped = false; continue; }
    if(quote){
      if(ch === '\\') escaped = true;
      else if(ch === quote) quote = null;
      continue;
    }
    if(ch === '"' || ch === "'"){ quote = ch; continue; }
    if('([{'.includes(ch)) stack.push(ch);
    else if(hasOwnSymbol(closing, ch)){
      if(stack.pop() !== closing[ch]) return null;
    }else if(ch === ',' && stack.length === 0){
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  if(stack.length || quote) return null;
  parts.push(text.slice(start).trim());
  return parts;
}

// 単一宣言の従来経路は維持し、複数宣言だけを専用経路へ渡します。
function parseMultipleScalarDeclaration(text){
  const match = String(text).trim().match(/^(int|float|double|char)\s+([\s\S]*);$/);
  if(!match) return { matched:false };
  const type = match[1];
  const parts = splitScalarDeclarators(match[2]);
  if(parts?.length === 1) return { matched:false };
  if(!parts || parts.some(part => part === '')){
    return { matched:true, ok:false, message:'宣言する変数をカンマの前後に1つずつ書いてください。' };
  }
  const declarators = [];
  for(const part of parts){
    if(/^[A-Za-z_]\w*\s*\[/.test(part)){
      return { matched:true, ok:false, message:'通常の変数と配列を同じ宣言文に混ぜる形は現在未対応です。' };
    }
    const declarator = part.match(/^([A-Za-z_]\w*)\s*(?:=\s*(.+))?$/);
    if(!declarator){
      return { matched:true, ok:false, message:`${type}変数の宣言の書き方を確認してください。` };
    }
    declarators.push({ name:declarator[1], expr:declarator[2] });
  }
  return { matched:true, ok:true, type, declarators };
}

// Standalone only. Never used as a value, an index or a for update clause.
function parseArrayPostfix(text){
  const match = /^([A-Za-z_]\w*\s*\[[^\[\]]+\])\s*(\+\+|--)\s*;$/.exec(text);
  if(!match) return null;
  const access = parseSupportedArrayAccess(match[1]);
  return access ? {access, operator:match[2], amount:match[2] === '++' ? 1 : -1} : null;
}

// ++ / -- / += / -= を、for専用ではない共通の変数更新として読み取ります。
function parseVariableUpdate(text, requiresSemicolon, allowIdentifierOperand = true){
  const trimmed = String(text).trim();
  const hasSemicolon = trimmed.endsWith(';');
  if(requiresSemicolon !== hasSemicolon) return null;

  const code = hasSemicolon ? trimmed.slice(0, -1).trim() : trimmed;
  let match = code.match(/^([A-Za-z_]\w*)\s*(\+\+|--)$/);
  if(match){
    return {
      name:match[1],
      operator:match[2],
      amount:match[2] === '++' ? 1 : -1,
      source:code
    };
  }

  match = code.match(/^(\+\+|--)\s*([A-Za-z_]\w*)$/);
  if(match){
    return {
      name:match[2],
      operator:match[1],
      amount:match[1] === '++' ? 1 : -1,
      source:code
    };
  }

  match = code.match(/^([A-Za-z_]\w*)\s*(\+=|-=)\s*([-+]?(?:(?:\d+\.\d*|\.\d+)[fF]?|\d+))$/);
  if(!match && allowIdentifierOperand){
    match = code.match(/^([A-Za-z_]\w*)\s*(\+=|-=)\s*([A-Za-z_]\w*)$/);
  }
  if(match){
    const operand = match[3];
    const amount = /^[A-Za-z_]\w*$/.test(operand) ? NaN : Number(operand.replace(/[fF]$/, ''));
    return {
      name:match[1],
      operator:match[2],
      amount:match[2] === '+=' ? amount : -amount,
      operand:amount,
      operandExpression:operand,
      source:code
    };
  }

  return null;
}

// 文字定数内の括弧とエスケープを除外し、構文上の閉じ括弧を探します。
function findClosingParenOutsideCharacter(code, openIndex){
  let depth = 0;
  let inCharacter = false;
  let escaped = false;
  for(let index = openIndex; index < code.length; index++){
    const ch = code[index];
    if(escaped){ escaped = false; continue; }
    if(inCharacter){
      if(ch === '\\') escaped = true;
      else if(ch === "'") inCharacter = false;
      continue;
    }
    if(ch === "'"){ inCharacter = true; continue; }
    if(ch === '(') depth++;
    if(ch === ')'){
      depth--;
      if(depth === 0) return index;
      if(depth < 0) return -1;
    }
  }
  return -1;
}

// forヘッダを、初期化・条件・更新の3要素へ分けて構造として保持します。
function parseForHeader(structuralCode, {clauseRanges = false, allowIdentifierUpdate = true, separateBody = false} = {}){
  const code = String(structuralCode).trim();
  const forMatch = code.match(/^for\b/);
  if(!forMatch){
    return { ok:false, error:'for文の開始位置を読み取れません。' };
  }

  let openIndex = forMatch[0].length;
  while(/\s/.test(code[openIndex] || '')) openIndex++;
  if(code[openIndex] !== '('){
    return { ok:false, error:'forの直後に、初期化・条件・更新を囲む丸かっこが必要です。' };
  }

  const closeIndex = findClosingParenOutsideCharacter(code, openIndex);
  if(closeIndex < 0){
    return { ok:false, error:'forヘッダの閉じ丸かっこを確認してください。' };
  }

  const tail = code.slice(closeIndex + 1).trim();
  const compactTail = tail.replace(/\s/g, '');
  const inlineEmptyBody = compactTail === '{}';
  if(tail !== '{' && !inlineEmptyBody && !(separateBody && tail === '')){
    return {
      ok:false,
      error:'現在のVisualizerでは、for文の開き波かっこをヘッダと同じ行に書き、本体を波かっこで囲んでください。'
    };
  }

  const headerText = code.slice(openIndex + 1, closeIndex);
  const clauses = [];
  let clause = '';
  const ranges = [];
  let clauseStart = openIndex + 1, offset = clauseStart;
  function finishClause(){
    clauses.push(clause.trim());
    if(clauseRanges){
      ranges.push({start:clauseStart + (clause.length-clause.trimStart().length), end:clauseStart+clause.trimEnd().length});
    }
  }
  let depth = 0;
  let inCharacter = false;
  let escaped = false;
  for(const character of headerText){
    if(escaped){
      escaped = false;
    }else if(inCharacter){
      if(character === '\\') escaped = true;
      else if(character === "'") inCharacter = false;
    }else if(character === "'"){
      inCharacter = true;
    }else if(character === '('){
      depth++;
    }else if(character === ')'){
      depth--;
    }
    if(depth < 0){
      return { ok:false, error:'forヘッダ内の丸かっこの対応を確認してください。' };
    }
    if(character === ';' && depth === 0 && !inCharacter){
      finishClause();
      clause = '';
      clauseStart = offset + 1;
    }else{
      clause += character;
    }
    offset += character.length;
  }
  finishClause();

  if(depth !== 0 || clauses.length !== 3){
    return { ok:false, error:'forヘッダは「初期化; 条件; 更新」の3つに分けて書いてください。' };
  }

  const [initializationText, condition, updateText] = clauses;
  if(!initializationText || !condition || !updateText){
    return { ok:false, error:'初期化・条件・更新を省略したfor文は現在未対応です。' };
  }
  if(clauses.some(part => {
    let quote = null, escaped = false;
    for(const ch of part){
      if(escaped){ escaped = false; continue; }
      if(quote){
        if(ch === '\\') escaped = true;
        else if(ch === quote) quote = null;
      }else if(ch === "'" || ch === '"') quote = ch;
      else if(ch === ',') return true;
    }
    return false;
  })){
    return { ok:false, error:'複数式やカンマ演算子を使うforヘッダは現在未対応です。' };
  }

  const initializationMatch = initializationText.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
  if(!initializationMatch || /\+\+|--/.test(initializationMatch[2])){
    return {
      ok:false,
      error:'初期化部では、宣言済みのint変数への単純な代入を使用してください。forヘッダ内の変数宣言は現在未対応です。'
    };
  }

  const variableUpdate = parseVariableUpdate(updateText, false, allowIdentifierUpdate);
  let update;
  if(variableUpdate){
    update = { type:'variable-update', value:variableUpdate };
  }else{
    const assignmentMatch = updateText.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if(!assignmentMatch || /\+\+|--/.test(assignmentMatch[2])){
      return {
        ok:false,
        error:'更新部では、単独の++ / --、整数定数による+= / -=、または既存の代入式を使用してください。'
      };
    }
    update = {
      type:'assignment',
      name:assignmentMatch[1],
      expression:assignmentMatch[2].trim(),
      source:updateText
    };
  }

  return {
    ok:true,
    initialization:{
      name:initializationMatch[1],
      expression:initializationMatch[2].trim(),
      source:initializationText
    },
    condition,
    update,
    ...(clauseRanges ? {ranges} : {})
  };
}

// FAのfor本体では既存スカラーへの単独更新または算術代入を扱います。
function parseFunctionForStatement(text){
  const update = parseVariableUpdate(text,true);
  if(update) return {kind:'update',name:update.name,update};
  const match = /^([A-Za-z_]\w*)\s*=\s*([\s\S]+);$/.exec(text);
  return match ? {kind:'assign',name:match[1],expr:match[2].trim()} : null;
}

// 更新の計算だけを共有します。変数の書込みと観測は各実行経路で確定します。
function calculateScalarUpdate(update, before, type, variables, variableTypes){
  const operand = evaluateArithmeticExpression(update.operandExpression || String(Math.abs(update.amount)), variables, null, variableTypes);
  if(!operand.ok) return operand;
  const operands = convertArithmeticOperands({value:before,type}, operand);
  if(!operands.ok) return operands;
  const delta = update.operator === '-=' || update.operator === '--' ? -operands.rightValue : operands.rightValue;
  const computed = convertScalarValue(operands.leftValue + delta, operands.type);
  const converted = computed.ok ? convertScalarValue(computed.value,type) : computed;
  return converted.ok ? {...converted,operand,operands,delta,computed:computed.value} : converted;
}

// whileヘッダから条件式を取り出し、対応する波かっこ形式か確認します。
function parseWhileHeader(structuralCode){
  const code = String(structuralCode).trim();
  const whileMatch = code.match(/^while\b/);
  if(!whileMatch){
    return { ok:false, error:'while文の開始位置を読み取れません。' };
  }

  let openIndex = whileMatch[0].length;
  while(/\s/.test(code[openIndex] || '')) openIndex++;
  if(code[openIndex] !== '('){
    return { ok:false, error:'whileの直後に、条件を囲む丸かっこが必要です。' };
  }

  const closeIndex = findClosingParenOutsideCharacter(code, openIndex);
  if(closeIndex < 0){
    return { ok:false, error:'while条件の閉じ丸かっこを確認してください。' };
  }

  const condition = code.slice(openIndex + 1, closeIndex).trim();
  if(!condition){
    return { ok:false, error:'条件を省略したwhile文は現在未対応です。' };
  }

  const tail = code.slice(closeIndex + 1).trim();
  const inlineEmptyBody = tail.replace(/\s/g, '') === '{}';
  if(tail !== '{' && !inlineEmptyBody){
    return {
      ok:false,
      error:'現在のVisualizerでは、while文の開き波かっこをヘッダと同じ行に書き、本体を波かっこで囲んでください。'
    };
  }

  return { ok:true, condition, inlineEmptyBody };
}

// 文字列と行コメントを空白に置き換え、構文として読む部分だけを残します。
function codeOutsideStringAndLineComment(text){
  let code = '';
  let quote = null;
  let escape = false;
  for(let index = 0; index < text.length; index++){
    const ch = text[index];
    if(escape){
      escape = false;
      code += quote === '"' ? ' ' : ch;
      continue;
    }
    if(ch === '\\' && quote){
      escape = true;
      code += quote === '"' ? ' ' : ch;
      continue;
    }
    if(ch === quote){
      code += quote === '"' ? ' ' : ch;
      quote = null;
      continue;
    }
    if(!quote && (ch === '"' || ch === "'")){
      quote = ch;
      code += ch === '"' ? ' ' : ch;
      continue;
    }
    if(!quote && ch === '/' && text[index + 1] === '/') break;
    code += quote === '"' ? ' ' : ch;
  }
  return code;
}

// 文字列を残したまま、行コメントと複数行のブロックコメントを空白に置き換えます。
// 改行位置を保つことで、元のコードと行番号を一致させます。
function codeWithoutComments(text){
  let code = '';
  let quote = null;
  let inLineComment = false;
  let inBlockComment = false;
  let escape = false;

  for(let index = 0; index < text.length; index++){
    const ch = text[index];
    const next = text[index + 1];

    if(inLineComment){
      if(ch === '\n'){
        inLineComment = false;
        code += '\n';
      }else{
        code += ' ';
      }
      continue;
    }

    if(inBlockComment){
      if(ch === '*' && next === '/'){
        code += '  ';
        index++;
        inBlockComment = false;
      }else{
        code += ch === '\n' ? '\n' : ' ';
      }
      continue;
    }

    if(escape){
      code += ch;
      escape = false;
      continue;
    }
    if(quote && ch === '\\'){
      code += ch;
      escape = true;
      continue;
    }
    if(ch === quote){
      code += ch;
      quote = null;
      continue;
    }
    if(!quote && (ch === '"' || ch === "'")){
      code += ch;
      quote = ch;
      continue;
    }
    if(!quote && ch === '/' && next === '/'){
      code += '  ';
      index++;
      inLineComment = true;
      continue;
    }
    if(!quote && ch === '/' && next === '*'){
      code += '  ';
      index++;
      inBlockComment = true;
      continue;
    }

    code += ch;
    if(ch === '\n' && quote === "'") quote = null;
  }

  return code;
}

function bracesOutsideString(text){
  const braces = [];
  let quote = null;
  let escaped = false;
  for(const ch of codeOutsideStringAndLineComment(text)){
    if(escaped){ escaped = false; continue; }
    if(quote){
      if(ch === '\\') escaped = true;
      else if(ch === quote) quote = null;
      continue;
    }
    if(ch === "'"){ quote = ch; continue; }
    if(ch === '{' || ch === '}') braces.push(ch);
  }
  return braces;
}

// 対応形式のmain関数を探し、波かっこの深さから処理範囲を特定します。
function findMainExecutionRange(lines){
  for(let startIndex = 0; startIndex < lines.length; startIndex++){
    const structuralCode = codeOutsideStringAndLineComment(lines[startIndex]).trim();
    const headerMatch = structuralCode.match(/^int\s+main\s*\([^)]*\)\s*(\{)?\s*$/);
    if(!headerMatch) continue;

    // コメントは呼び出し元で空白化済みです。宣言の次の実コードだけを確認し、
    // 別の文や関数の波かっこをmainの開始として拾わないようにします。
    let openIndex = startIndex;
    if(!headerMatch[1]){
      openIndex++;
      while(openIndex < lines.length && lines[openIndex].trim() === '') openIndex++;
      if(openIndex >= lines.length || lines[openIndex].trim() !== '{') continue;
    }

    let depth = 0;
    let opened = false;
    for(let endIndex = openIndex; endIndex < lines.length; endIndex++){
      for(const brace of bracesOutsideString(lines[endIndex])){
        if(brace === '{'){
          depth++;
          opened = true;
        }else{
          depth--;
        }
      }
      if(opened && depth === 0){
        return { startIndex, openIndex, endIndex, closed:true };
      }
    }
    return { startIndex, openIndex, endIndex:lines.length - 1, closed:false };
  }
  return null;
}

// if条件の丸かっこの対応を数え、閉じ丸かっこの後ろにある本文を返します。
function inlineIfBodyCode(structuralCode){
  const ifMatch = structuralCode.match(/^\s*(?:else\s+)?if\s*\(/);
  if(!ifMatch) return null;

  const openIndex = structuralCode.indexOf('(', ifMatch.index);
  const closeIndex = findClosingParenOutsideCharacter(structuralCode, openIndex);
  return closeIndex < 0 ? null : structuralCode.slice(closeIndex + 1).trim();
}

// 未対応の制御構文について、閉じ丸かっこの後ろにある本文を返します。
function inlineUnsupportedControlBodyCode(structuralCode){
  const controlMatch = structuralCode.match(/^\s*(for|while|switch)\s*\(/);
  if(!controlMatch) return null;

  const openIndex = structuralCode.indexOf('(', controlMatch.index);
  const closeIndex = findClosingParenOutsideCharacter(structuralCode, openIndex);
  return closeIndex < 0 ? null : structuralCode.slice(closeIndex + 1).trim();
}

function makeVisibleDisplayText(text){
  // FLOW paragraphs already use pre-wrap; keep the exact output inside quotes.
  return String(text);
}

function isIdentifier(text){
  return /^[A-Za-z_]\w*$/.test(String(text).trim());
}

function describePrintfArg(arg, value){
  const raw = String(arg).trim();
  if(isIdentifier(raw)){
    return `<code>${escapeHtml(raw)}</code> に代入されている <code>${value}</code>`;
  }
  return `<code>${escapeHtml(raw)}</code> を計算した結果 <code>${value}</code>`;
}

function splitArgs(text){
  const result = [];
  let current = '';
  let depth = 0;
  let quote = null;
  let escaped = false;
  for(const ch of text){
    if(quote){
      current += ch;
      if(escaped) escaped = false;
      else if(ch === '\\') escaped = true;
      else if(ch === quote) quote = null;
      continue;
    }
    if(ch === "'" || ch === '"'){
      quote = ch;
      current += ch;
      continue;
    }
    if(ch === '(') depth++;
    if(ch === ')') depth--;
    if(ch === ',' && depth === 0){
      result.push(current.trim());
      current = '';
    }else{
      current += ch;
    }
  }
  if(current.trim() !== '') result.push(current.trim());
  return result;
}

function tokenizeExpression(expr, logical = false){
  const tokens = [];
  // 小数点とf/F suffixを数値の一部として読み取ります。指数表記は今回の範囲外です。
  const regex = /\s*('(?:\\.|[^'\\])*'|[A-Za-z_]\w*\s*\[\s*[^\[\]]+?\s*\]|(?:\d+\.\d*|\.\d+)(?:[fF])?|\d+|[A-Za-z_]\w*|&&|\|\||<=|>=|==|!=|[!<>]|[()+\-*/%])\s*/g;
  let match;
  let consumed = '';
  while((match = regex.exec(expr)) !== null){
    if(/^0\d+$/.test(match[1])){
      return { ok:false, tokens:[], error:'先頭0が付く複数桁の整数（8進整数表記）は現在未対応です。10進表記で書いてください。' };
    }
    if(!logical && /^[!<>=&|]/.test(match[1])) return {ok:false,tokens:[],error:'対応していない文字が式に含まれています。'};
    tokens.push(match[1]);
    consumed += match[0];
  }
  if(consumed.replace(/\s/g, '') !== expr.replace(/\s/g, '')){
    return { ok:false, tokens:[], error:'対応していない文字が式に含まれています。' };
  }
  return { ok:true, tokens };
}

// Cの通常の文字定数はcharではなくint型。1文字または基本escapeだけを受理します。
function parseCharacterLiteral(token){
  const content = token.slice(1, -1);
  const escapes = { n:10, t:9, r:13, 0:0, '\\':92, "'":39, '"':34 };
  if(content.length === 2 && content[0] === '\\' && hasOwnSymbol(escapes, content[1])){
    return { ok:true, value:escapes[content[1]], type:'int', readable:token };
  }
  if(content.length === 1 && /^[\x20-\x7e]$/.test(content) && content !== '\\'){
    return { ok:true, value:content.charCodeAt(0), type:'int', readable:token };
  }
  return { ok:false, error:'文字定数は基本ASCIIの1文字、または対応する基本escapeを1つだけ書いてください。' };
}

function promoteNumericType(left, right){
  // charは算術に入る前にintへ昇格し、演算結果にchar型は残りません。
  const promotedLeft = left === 'char' ? 'int' : left;
  const promotedRight = right === 'char' ? 'int' : right;
  return promotedLeft === 'double' || promotedRight === 'double' ? 'double'
    : promotedLeft === 'float' || promotedRight === 'float' ? 'float' : 'int';
}

// float literalとfloat演算の結果は単精度へ丸め、変数への保存時も代入先型へ変換します。
// doubleはNumberの精度を使用し、intへの変換は安全な範囲で0方向に切り捨てます。
// Integral zero has no sign; floating zero keeps its IEEE-754 sign.
function normalizeIntegerZero(value){ return value === 0 ? 0 : value; }
function convertScalarValue(value, type){
  if(!Number.isFinite(value)) return { ok:false, error:'計算結果が有限の数値ではありません。' };
  if(type === 'char'){
    const integer = Math.trunc(value);
    return Number.isSafeInteger(integer) && integer >= 0 && integer <= 127
      ? { ok:true, value:normalizeIntegerZero(integer) }
      : { ok:false, error:'Visualizerではcharの実装依存差を避けるため、保存できるコード値を基本ASCIIの0～127に限定しています。' };
  }
  if(type === 'float'){
    const rounded = Math.fround(value);
    return Number.isFinite(rounded)
      ? { ok:true, value:rounded }
      : { ok:false, error:'floatで扱える範囲を超えました。' };
  }
  if(type === 'double') return { ok:true, value };
  if(type === 'int'){
    const integer = Math.trunc(value);
    return Number.isSafeInteger(integer)
      ? { ok:true, value:normalizeIntegerZero(integer) }
      : { ok:false, error:'計算結果はintの安全な整数として扱えません。' };
  }
  return { ok:false, error:'変数の型情報を確認できません。' };
}

// 演算結果を丸める前に、Cの通常算術変換で左右を同じ型へそろえます。
// 宣言・代入先の変換とは分け、算術・比較・複合代入で共有します。
function convertArithmeticOperands(left, right){
  const type = promoteNumericType(left.type, right.type);
  const convertedLeft = convertScalarValue(left.value, type);
  if(!convertedLeft.ok) return convertedLeft;
  const convertedRight = convertScalarValue(right.value, type);
  if(!convertedRight.ok) return convertedRight;
  return { ok:true, type, leftValue:convertedLeft.value, rightValue:convertedRight.value };
}

function displayScalarValue(value, type){
  if(type === 'char' && typeof value === 'number'){
    const escapes = { 0:'\\0', 9:'\\t', 10:'\\n', 13:'\\r', 34:'\\"', 39:"\\'", 92:'\\\\' };
    const visible = escapes[value] || (value >= 32 && value <= 126
      ? String.fromCharCode(value)
      : `コード値${value}`);
    return visible.startsWith('コード値') ? visible : `'${visible}' (${value})`;
  }
  if(type !== 'float' || !Number.isFinite(value)) return String(value);
  // 同じfloat値に戻せる最短の十進表示を選び、単精度の誤差を画面に長く出しません。
  for(let digits = 1; digits <= 9; digits++){
    const candidate = Number(value.toPrecision(digits));
    if(Object.is(Math.fround(candidate), value)) return String(candidate);
  }
  return String(value);
}

function containsMathFunctionCandidate(code){
  const text=codeWithoutComments(code).split('\n').map(codeOutsideStringAndLineComment).join('\n');
  return SafeMathBuiltins.containsName(text);
}
function describeMathCalls(result){
  return (result.mathCalls || []).map(c => {
    const note = c.name === 'sqrt' ? '平方根' : c.name === 'atan' ? 'ラジアン出力' : 'ラジアン入力';
    return `数学組込：${c.name}(${c.argumentExpression})、引数 ${c.argumentType} ${c.argumentDisplay} → double ${c.argumentDouble}、戻り値 double ${c.resultDisplay}（${note}）。`;
  }).join(' ');
}
function describeExpressionDetails(result){
  return [describeExplicitCastConversions(result),describeMathCalls(result), describeShortCircuit(result)].filter(Boolean).join(' ');
}
function expressionMetadata(result){
  return {...(result.shortCircuit?.length?{shortCircuit:result.shortCircuit}:{}),...(result.castConversions?.length?{castConversions:result.castConversions}:{}),...(result.mathCalls?.length?{mathCalls:result.mathCalls}:{})};
}
const EXPLICIT_CAST_LIMITS = Object.freeze({characters:2048,tokens:256,depth:32});
function isExplicitCastType(type){
  return type === 'int' || type === 'double' || type === 'float';
}
function hasExplicitCastTokens(tokens){
  return tokens.some((token,index) => token === '(' && C_SYNTAX_TYPES.has(tokens[index+1]));
}
function explicitCastBudgetError(expression){
  if(!containsExplicitCastCandidate(expression) && !containsMathFunctionCandidate(expression)) return '';
  const label=containsMathFunctionCandidate(expression)?'数学関数を含む式':'cast式';
  if(expression.length>EXPLICIT_CAST_LIMITS.characters) return label+'の安全な文字数上限2048を超えています。';
  // Budget-only lexing includes comparisons. No values are evaluated or rewritten.
  const tokens=expression.match(/'(?:\\.|[^'\\])*'|(?:\d+\.\d*|\.\d+)[fF]?|\d+|[A-Za-z_]\w*\s*\[[^\[\]]+\]|[A-Za-z_]\w*|<=|>=|==|!=|[^\s]/g)||[];
  if(tokens.filter((token,index)=>SafeMathBuiltins.isName(token)&&tokens[index+1]==='(').length>SafeMathBuiltins.limits.callsPerExpression)return '数学関数は1式16呼出までです。';
  if(tokens.length>EXPLICIT_CAST_LIMITS.tokens) return label+'の安全なtoken数上限256を超えています。';
  let depth=0;
  for(const token of tokens){if(token==='('&&++depth>EXPLICIT_CAST_LIMITS.depth)return label+'の括弧の安全な深さ32を超えています。';if(token===')')depth--;}
  return '';
}
function describeExplicitCastConversions(result){
  return (result.castConversions || []).map(c => `明示変換：${c.sourceType} ${c.sourceDisplay} → ${c.targetType} ${c.targetDisplay}。`).join(' ');
}
function containsExplicitCastCandidate(code){
  const source=codeOutsideStringAndLineComment(code);
  return /\(\s*(?:int|double|float|char|void|long|short|signed|unsigned)\b/.test(source) || /\(\s*[A-Za-z_]\w*\s*\)\s*[A-Za-z_\d.(]/.test(source);
}
function inspectExplicitCastStatement(code){
  if(!containsExplicitCastCandidate(code) && !containsMathFunctionCandidate(code) && (/^scanf\b/.test(code.trim()) || !needsLogicalParser(codeOutsideStringAndLineComment(code)))) return true;
  const assign=code.match(/^[A-Za-z_]\w*(?:\s*\[[^\[\]]+\])?\s*=\s*(.+);$/);
  if(assign) {
    const target = assign[0].slice(0,assign[0].indexOf('=')).trim();
    return (!containsArrayElementSyntax(target) || !!parseSupportedArrayAccess(target)) &&
      inspectConditionalExpressionSyntax(assign[1],true);
  }
  const declaration = parseMultipleScalarDeclaration(code);
  if(declaration.matched) return declaration.ok && declaration.declarators.every(item =>
    item.expr === undefined || inspectConditionalExpressionSyntax(item.expr,true));
  const single = matchScalarDeclaration(code);
  if(single) return single[3] === undefined || inspectConditionalExpressionSyntax(single[3],true);
  const print=matchSimplePrintfStatement(code);
  if(print) return (print[2]===undefined?[]:splitArgs(print[2])).every(arg=>inspectConditionalExpressionSyntax(arg,true));
  return false;
}
// Low to high. Both passes consume the same token stream and precedence levels.
const CONDITION_LEVELS = [['||'], ['&&'], ['==','!='], ['<','<=','>','>=']];
function needsLogicalParser(expression){
  const src = expression.replace(/'(?:\\.|[^'\\])*'/g,' ');
  return /[&|]|!(?!=)/.test(src) || (/[<>]/.test(src) && /==|!=/.test(src));
}
function describeShortCircuit(result){
  return (result.shortCircuit || []).map(op => op === '&&'
    ? '短絡評価：&& の左辺が偽なので右辺は評価せず、結果は0です。'
    : '短絡評価：|| の左辺が真なので右辺は評価せず、結果は1です。').join(' ');
}
function compareNumbers(operator, left, right){
  switch(operator){
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
    case '==': return left === right;
    case '!=': return left !== right;
  }
}
function evaluateArithmeticExpression(expr, variables, resolveArrayAccess = null, variableTypes = null, plan = null){
  if(/\+\+|--/.test(expr)){
    return { ok:false, error:'式の中で使う ++ と -- は現在未対応です。値を1増減するときは、単独の更新文として使用してください。' };
  }

  const tokenResult = plan || tokenizeExpression(expr);
  if(!tokenResult.ok) return { ok:false, error:tokenResult.error };

  const tokens = tokenResult.tokens;
  const hasCast = hasExplicitCastTokens(tokens);
  const hasMath = tokens.some((token,index)=>SafeMathBuiltins.isName(token)&&tokens[index+1]==='(');
  if(hasMath){const error=explicitCastBudgetError(expr);if(error)return {ok:false,error};}
  if(hasCast && (expr.length > EXPLICIT_CAST_LIMITS.characters || tokens.length > EXPLICIT_CAST_LIMITS.tokens)) return {ok:false,error:'cast式の安全上限（2048文字・256token）を超えています。'};
  let pos = 0;
  const usedVars = [];
  const arrayAccesses = [];
  const castConversions = [];
  const mathCalls = [];
  let mathDepth=0,mathCallCount=0;
  let factorDepth = 0;

  // 配列要素のread後に式の別部分で失敗しても、read済みの情報を失わないようにします。
  // 配列要素そのものの解決失敗（access）は、既存のerror metadataを優先します。
  function preserveResolvedArrayAccesses(result){
    if(result.ok) return result;
    const preservedAccesses = result.arrayAccesses || [...arrayAccesses];
    return {
      ...result,
      arrayAccesses:preservedAccesses,
      arrayAccess:result.arrayAccess || preservedAccesses[0] || null
    };
  }

  function peek(){ return tokens[pos]; }
  function consume(){ return tokens[pos++]; }

  const shortCircuit = [];
  function parseExpression(level = 0){
    if(!plan?.ends || level === CONDITION_LEVELS.length) return parseSum();
    let left = parseExpression(level + 1);
    while(left.ok && CONDITION_LEVELS[level].includes(peek())){
      const operatorIndex = pos;
      const op = consume();
      if((op === '&&' && left.value === 0) || (op === '||' && left.value !== 0)){
        // Syntax was checked before evaluation. No lookup, conversion or observer on this operand.
        pos = plan.ends.get(operatorIndex);
        shortCircuit.push(op);
        left = {ok:true, type:'int', value:Number(op === '||'), readable:left.readable + ' ' + op + ' (未評価)'};
        continue;
      }
      const right = parseExpression(level + 1);
      if(!right.ok) return right;
      let truth;
      if(op === '&&' || op === '||'){
        truth = right.value !== 0;
      }else{
        const common = convertArithmeticOperands(left, right);
        if(!common.ok) return common;
        truth = compareNumbers(op, common.leftValue, common.rightValue);
      }
      left = {ok:true, type:'int', value:Number(truth), readable:left.readable + ' ' + op + ' ' + right.readable};
    }
    return left;
  }
  function parseSum(){
    let left = parseTerm();
    if(!left.ok) return left;
    while(peek() === '+' || peek() === '-'){
      const op = consume();
      const right = parseTerm();
      if(!right.ok) return right;
      const before = `${left.readable} ${op} ${right.readable}`;
      const operands = convertArithmeticOperands(left, right);
      if(!operands.ok) return operands;
      const { type, leftValue, rightValue } = operands;
      const converted = convertScalarValue(op === '+' ? leftValue + rightValue : leftValue - rightValue, type);
      if(!converted.ok) return converted;
      left = {
        ok:true,
        value:converted.value,
        type,
        readable:`${before}`
      };
    }
    return left;
  }

  function parseTerm(){
    let left = parseFactor();
    if(!left.ok) return left;
    while(peek() === '*' || peek() === '/' || peek() === '%'){
      const op = consume();
      const right = parseFactor();
      if(!right.ok) return right;
      if(op === '%' && (!['int', 'char'].includes(left.type) || !['int', 'char'].includes(right.type))){
        return { ok:false, error:'% はint同士の整数演算でのみ使用できます。charは演算前にintへ昇格します。' };
      }
      const operands = convertArithmeticOperands(left, right);
      if(!operands.ok) return operands;
      const { type, leftValue, rightValue } = operands;
      if((op === '/' || op === '%') && rightValue === 0){
        return { ok:false, error:'0で割ろうとしています。' };
      }
      let value;
      if(op === '*') value = leftValue * rightValue;
      // Cのint除算と同じく、正負どちらも小数部分を0方向へ切り捨てます。
      if(op === '/') value = type === 'int'
        ? Math.trunc(leftValue / rightValue)
        : leftValue / rightValue;
      if(op === '%') value = leftValue % rightValue;
      const converted = convertScalarValue(value, type);
      if(!converted.ok) return converted;
      left = {
        ok:true,
        value:converted.value,
        type,
        readable:`${left.readable} ${op} ${right.readable}`
      };
    }
    return left;
  }

  function parseFactor(){
    if((hasCast || hasMath || plan?.ends) && factorDepth >= EXPLICIT_CAST_LIMITS.depth) return {ok:false,error:(hasMath?'数学関数を含む式':'cast式')+'の括弧・単項演算の安全な深さ32を超えています。'};
    factorDepth++;
    try{return parseFactorValue();}finally{factorDepth--;}
  }
  function parseFactorValue(){
    const token = consume();
    if(token === undefined) return { ok:false, error:'式が途中で終わっています。' };
    // Only evaluation invokes the catalogued call, at its operand position.
    const site=plan?.callSites?.get(pos-1);
    if(site) return plan.resolveCall(site);
    if(SafeMathBuiltins.isName(token) && peek()==='('){
      if(mathDepth>=SafeMathBuiltins.limits.nesting || ++mathCallCount>SafeMathBuiltins.limits.callsPerExpression) return {ok:false,error:'数学関数は1式16呼出・入れ子4段までです。'};
      consume();const argumentStart=pos;mathDepth++;
      const argument=parseExpression();mathDepth--;
      if(!argument.ok)return argument;
      const argumentEnd=pos;
      if(consume()!==')')return {ok:false,error:'数学関数の引数は数値式1個だけです。'};
      const converted=convertScalarValue(argument.value,'double');if(!converted.ok)return converted;
      const evaluated=SafeMathBuiltins.evaluate(token,converted.value);if(!evaluated.ok)return evaluated;
      mathCalls.push({name:token,argumentExpression:tokens.slice(argumentStart,argumentEnd).join(' '),argumentType:argument.type,argumentValue:argument.value,argumentDisplay:displayScalarValue(argument.value,argument.type),argumentDouble:converted.value,result:evaluated.value,resultType:'double',resultDisplay:displayScalarValue(evaluated.value,'double')});
      return {ok:true,value:evaluated.value,type:'double',readable:`${token}(${argument.readable})`};
    }
    if(token === '(' && isExplicitCastType(peek()) && tokens[pos+1] === ')'){
      const targetType=consume();consume();
      const operand=parseFactor();if(!operand.ok)return operand;
      const converted=convertScalarValue(operand.value,targetType);if(!converted.ok)return converted;
      castConversions.push({sourceType:operand.type,sourceValue:operand.value,sourceDisplay:displayScalarValue(operand.value,operand.type),targetType,targetValue:converted.value,targetDisplay:displayScalarValue(converted.value,targetType)});
      return {ok:true,value:converted.value,type:targetType,readable:`(${targetType})${operand.readable}`};
    }

    if(token === '!'){
      const factor = parseFactor();
      return factor.ok ? {ok:true, type:'int', value:Number(factor.value === 0), readable:'!' + factor.readable} : factor;
    }
    if(token === '+'){
      const factor = parseFactor();
      return factor.ok && factor.type === 'char'
        ? { ...factor, type:'int', readable:`+${factor.readable}` }
        : factor;
    }
    if(token === '-'){
      const factor = parseFactor();
      if(!factor.ok) return factor;
      const type = factor.type === 'char' ? 'int' : factor.type;
      const value = type === 'int' ? normalizeIntegerZero(-factor.value) : -factor.value;
      return { ok:true, value, type, readable:`-${factor.readable}` };
    }

    if(token.startsWith("'")) return parseCharacterLiteral(token);

    if(/^\d+$/.test(token)){
      const value = Number(token);
      if(!Number.isSafeInteger(value)) return { ok:false, error:'整数literalは安全な整数として扱えません。' };
      return { ok:true, value, type:'int', readable:token };
    }

    if(/^(?:\d+\.\d*|\.\d+)[fF]?$/.test(token)){
      const type = /[fF]$/.test(token) ? 'float' : 'double';
      const converted = convertScalarValue(Number(token.replace(/[fF]$/, '')), type);
      return converted.ok
        ? { ok:true, value:converted.value, type, readable:token }
        : converted;
    }

    const arrayAccess = parseSupportedArrayAccess(token);
    if(arrayAccess){
      if(!resolveArrayAccess){
        return { ok:false, error:'この場所での配列要素の参照は現在未対応です。' };
      }
      const resolved = resolveArrayAccess(arrayAccess);
      if(!resolved.ok) return resolved;
      arrayAccesses.push(resolved.access);
      castConversions.push(...(resolved.access.castConversions || []));
      return {
        ok:true,
        value:resolved.value,
        type:resolved.type,
        readable:`${arrayAccess.name}[${arrayAccess.sourceIndex}](${displayScalarValue(resolved.value, resolved.type)})`
      };
    }

    if(/^[A-Za-z_]\w*$/.test(token)){
      if(!hasOwnSymbol(variables, token)){
        return { ok:false, error:`変数 ${token} は宣言されていません。` };
      }
      if(variables[token] === UNINITIALIZED){
        return { ok:false, error:`変数 ${token} は宣言されていますが、まだ値が代入されていません。` };
      }
      const type = variableTypes && hasOwnSymbol(variableTypes, token) ? variableTypes[token] : null;
      if(!['int', 'float', 'double', 'char'].includes(type)){
        return { ok:false, error:`変数 ${token} の型情報を確認できません。` };
      }
      usedVars.push({ name:token, value:variables[token] });
      return { ok:true, value:variables[token], type, readable:`${token}(${displayScalarValue(variables[token], type)})` };
    }

    if(token === '('){
      const inside = parseExpression();
      if(!inside.ok) return inside;
      if(peek() !== ')') return { ok:false, error:'かっこの閉じ忘れがあります。' };
      consume();
      return { ok:true, value:inside.value, type:inside.type, readable:`(${inside.readable})` };
    }

    return { ok:false, error:`${token} は式として読み取れません。` };
  }

  const result = parseExpression();
  if(!result.ok) return preserveResolvedArrayAccesses(result);
  if(pos < tokens.length){
    return preserveResolvedArrayAccesses({ ok:false, error:'式の途中に読み取れない部分があります。' });
  }

  return {
    ok:true,
    value:result.value,
    type:result.type,
    readable:result.readable,
    usedVars,
    ...(shortCircuit.length ? {shortCircuit} : {}),
    ...(castConversions.length ? {castConversions} : {}),
    ...(mathCalls.length ? {mathCalls} : {}),
    arrayAccesses:[...arrayAccesses],
    arrayAccess:arrayAccesses[0] || null
  };
}

function findComparison(expr){
  const operators = ['<=', '>=', '==', '!=', '<', '>'];
  const comparisons = [];
  let depth = 0;
  let inCharacter = false;
  let escaped = false;

  for(let index = 0; index < expr.length; index++){
    const ch = expr[index];
    if(escaped){ escaped = false; continue; }
    if(inCharacter){
      if(ch === '\\') escaped = true;
      else if(ch === "'") inCharacter = false;
      continue;
    }
    if(ch === "'"){ inCharacter = true; continue; }
    if(ch === '(') depth++;
    if(ch === ')') depth--;
    if(depth !== 0) continue;

    const operator = operators.find(candidate => expr.startsWith(candidate, index));
    if(operator){
      comparisons.push({ operator, index });
      index += operator.length - 1;
    }
  }

  if(comparisons.length > 1){
    return { ok:false, error:'複数の比較演算子を含む式は読み取れません。' };
  }
  return { ok:true, comparison:comparisons[0] || null };
}

function stripWrappingParentheses(expr){
  let stripped = String(expr).trim();

  while(stripped.startsWith('(') && stripped.endsWith(')')){
    let depth = 0;
    let wrapsWholeExpression = true;
    let inCharacter = false;
    let escaped = false;

    for(let index = 0; index < stripped.length; index++){
      const ch = stripped[index];
      if(escaped){ escaped = false; continue; }
      if(inCharacter){
        if(ch === '\\') escaped = true;
        else if(ch === "'") inCharacter = false;
        continue;
      }
      if(ch === "'"){ inCharacter = true; continue; }
      if(ch === '(') depth++;
      if(ch === ')') depth--;

      // 最初の開き括弧が末尾より前で閉じるなら、式全体を包んでいません。
      if(depth === 0 && index < stripped.length - 1){
        wrapsWholeExpression = false;
        break;
      }
      if(depth < 0){
        wrapsWholeExpression = false;
        break;
      }
    }

    if(!wrapsWholeExpression || depth !== 0) break;
    stripped = stripped.slice(1, -1).trim();
  }

  return stripped;
}

// 条件チェーンの事前検査専用。変数の値や型を参照せず、演算も行いません。
// 未到達の式の0除算・未初期化等は実行時まで評価しません。
function inspectConditionalExpressionSyntax(expression, allowArrays = false, requireInteger = false){
  if(needsLogicalParser(expression)){
    return !requireInteger && !!logicalExpressionPlan(expression, allowArrays);
  }
  return inspectExpressionParts(expression, allowArrays, requireInteger);
}

// Record token boundaries only, including those of unreachable operands.
function logicalExpressionPlan(expression, allowArrays){
  if(expression.length > EXPLICIT_CAST_LIMITS.characters) return null;
  const plan = tokenizeExpression(expression, true);
  if(!plan.ok || plan.tokens.length > EXPLICIT_CAST_LIMITS.tokens) return null;
  plan.ends = new Map();
  return inspectExpressionParts(expression, allowArrays, false, plan) ? plan : null;
}
function inspectExpressionParts(expression, allowArrays, requireInteger, plan = null){
  if(explicitCastBudgetError(expression)) return false;
  const source = plan ? expression : stripWrappingParentheses(expression);
  const found = plan || findComparison(source);
  if(!found.ok) return false;
  const parts = found.comparison
    ? [source.slice(0, found.comparison.index),
       source.slice(found.comparison.index + found.comparison.operator.length)]
    : [source];
  return parts.every(part => {
    if(/\+\+|--/.test(codeOutsideStringAndLineComment(part))) return false;
    const tokenized = plan || tokenizeExpression(part);
    if(!tokenized.ok) return false;
    const tokens = tokenized.tokens;
    const hasCast = hasExplicitCastTokens(tokens);
    const hasMath=tokens.some((token,index)=>SafeMathBuiltins.isName(token)&&tokens[index+1]==='(');
    let mathDepth=0,mathCallCount=0;
    if(hasCast && (part.length > EXPLICIT_CAST_LIMITS.characters || tokens.length > EXPLICIT_CAST_LIMITS.tokens)) return false;
    let position = 0;
    let factorDepth = 0;
    function factor(){
      if((plan || hasCast || hasMath) && factorDepth >= EXPLICIT_CAST_LIMITS.depth) return false;
      factorDepth++;
      try{return factorValue();}finally{factorDepth--;}
    }
    function factorValue(){
      const token = tokens[position++];
      const site=plan?.callSites?.get(position-1);
      if(site) return site.callee.descriptor.returnType;
      if(token === '!') return factor() ? 'int' : null;
      if(token === '+' || token === '-') return factor();
      if(SafeMathBuiltins.isName(token) && tokens[position]==='('){
        if(mathDepth>=SafeMathBuiltins.limits.nesting || ++mathCallCount>SafeMathBuiltins.limits.callsPerExpression) return null;
        position++;
        mathDepth++;
        const argument=condition();
        mathDepth--;
        return argument && tokens[position++]===')' ? 'double' : null;
      }
      if(token === '('){
        const type=tokens[position];
        if(isExplicitCastType(type) && tokens[position+1] === ')'){
          position+=2;
          return factor() ? type : null;
        }
        const inside=condition();
        return inside && tokens[position++]===')' ? inside : null;
      }
      if(token?.startsWith("'")) return parseCharacterLiteral(token).ok ? 'int' : null;
      if(allowArrays && parseSupportedArrayAccess(token)) return 'int';
      if(token === undefined || C_SYNTAX_TYPES.has(token) || C_SYNTAX_KEYWORDS.has(token)) return null;
      if(/^\d+$/.test(token)) return 'int';
      if(/^(?:\d+\.\d*|\.\d+)[fF]?$/.test(token)) return /[fF]$/.test(token) ? 'float' : 'double';
      return /^[A-Za-z_]\w*$/.test(token) ? 'unknown' : null;
    }
    // An unresolved variable is checked at runtime. An explicit real operand
    // still rules out an int result, even if the other operand is unresolved.
    function combined(left,right){
      if(!left || !right) return null;
      if(left==='double' || right==='double') return 'double';
      if(left==='float' || right==='float') return 'float';
      return left==='int' && right==='int' ? 'int' : 'unknown';
    }
    function term(){
      let type=factor();
      while(type && ['*', '/', '%'].includes(tokens[position])){
        position++;
        type=combined(type,factor());
      }
      return type;
    }
    function sum(){
      let type=term();
      while(type && ['+', '-'].includes(tokens[position])){
        position++;
        type=combined(type,term());
      }
      return type;
    }
    function condition(level = 0){
      if(!plan?.ends || level === CONDITION_LEVELS.length) return sum();
      let type = condition(level + 1);
      while(type && CONDITION_LEVELS[level].includes(tokens[position])){
        const operatorIndex = position++;
        if(!condition(level + 1)) return null;
        plan.ends.set(operatorIndex, position);
        type = 'int';
      }
      return type;
    }
    const type=condition();
    return !!type && position===tokens.length && (!requireInteger || type==='int' || type==='unknown');
  });
}

function evaluateExpression(expr, variables, resolveArrayAccess = null, variableTypes = null){
  const castBudgetError=explicitCastBudgetError(expr);
  if(castBudgetError) return {ok:false,error:castBudgetError};
  if(needsLogicalParser(expr)){
    const plan = logicalExpressionPlan(expr, !!resolveArrayAccess);
    if(!plan) return {ok:false,error:'論理式の構文を確認してください。演算子の位置と括弧の対応を確認してください。上限は2048文字・256トークン・括弧と単項演算の深さ32です。'};
    return evaluateArithmeticExpression(expr, variables, resolveArrayAccess, variableTypes, plan);
  }
  // 比較式全体を包む冗長な括弧だけを外し、内側の比較を見つけます。
  const normalizedExpr = stripWrappingParentheses(expr);
  const found = findComparison(normalizedExpr);
  if(!found.ok) return found;
  if(!found.comparison){
    return evaluateArithmeticExpression(normalizedExpr, variables, resolveArrayAccess, variableTypes);
  }

  const { operator, index } = found.comparison;
  const leftExpr = normalizedExpr.slice(0, index).trim();
  const rightExpr = normalizedExpr.slice(index + operator.length).trim();
  if(!leftExpr || !rightExpr){
    return { ok:false, error:'比較演算子の左右に式を書いてください。' };
  }

  // 比較の左右は、これまでと同じ四則演算パーサーで先に計算します。
  const left = evaluateArithmeticExpression(leftExpr, variables, resolveArrayAccess, variableTypes);
  if(!left.ok) return left;
  const right = evaluateArithmeticExpression(rightExpr, variables, resolveArrayAccess, variableTypes);
  if(!right.ok){
    return { ...right, arrayAccess:right.arrayAccess || left.arrayAccess || null,
      arrayAccesses:[...(left.arrayAccesses || []), ...(right.arrayAccesses || [])] };
  }

  const operands = convertArithmeticOperands(left, right);
  if(!operands.ok) return { ...operands,
    arrayAccess:left.arrayAccess || right.arrayAccess || null,
    arrayAccesses:[...(left.arrayAccesses || []), ...(right.arrayAccesses || [])] };
  const { leftValue, rightValue } = operands;
  // ASCII charの注記は維持し、それ以外は実際に比較する共通型の値を表示します。
  const leftDisplay = displayScalarValue(leftValue, left.type === 'char' ? 'char' : operands.type);
  const rightDisplay = displayScalarValue(rightValue, right.type === 'char' ? 'char' : operands.type);
  const conversionNote = leftDisplay !== displayScalarValue(left.value, left.type) ||
    rightDisplay !== displayScalarValue(right.value, right.type)
    ? `比較前に両辺を${operands.type}型へ変換して、${displayScalarValue(leftValue, operands.type)} と ${displayScalarValue(rightValue, operands.type)} を比較します。` : '';
  const conditionMet = compareNumbers(operator, leftValue, rightValue);

  return {
    ok:true,
    value:conditionMet ? 1 : 0,
    type:'int',
    readable:`${left.readable} ${operator} ${right.readable}`,
    usedVars:[...left.usedVars, ...right.usedVars],
    ...((left.castConversions || right.castConversions) ? {castConversions:[...(left.castConversions || []),...(right.castConversions || [])]} : {}),
    ...((left.mathCalls || right.mathCalls) ? {mathCalls:[...(left.mathCalls || []),...(right.mathCalls || [])]} : {}),
    arrayAccess:left.arrayAccess || right.arrayAccess || null,
    arrayAccesses:[...(left.arrayAccesses || []).map(a => ({...a, role:'比較左辺'})), ...(right.arrayAccesses || []).map(a => ({...a, role:'比較右辺'}))],
    comparison:{
      operator,
      leftValue,
      rightValue,
      leftSource:leftExpr,
      rightSource:rightExpr,
      leftDisplay,
      rightDisplay,
      ...(conversionNote ? {conversionNote} : {}),
      conditionMet
    }
  };
}

function describeComparison(result){
  const comparison = result.comparison;
  const left = comparison.leftValue;
  const right = comparison.rightValue;
  const conclusions = {
    '<':{
      true:`${left} は ${right} より小さいので、条件は成立します。`,
      false:`${left} は ${right} より小さくないため、条件は成立しません。`
    },
    '<=':{
      true:`${left} は ${right} 以下なので、条件は成立します。`,
      false:`${left} は ${right} 以下ではないため、条件は成立しません。`
    },
    '>':{
      true:`${left} は ${right} より大きいので、条件は成立します。`,
      false:`${left} は ${right} より大きくないため、条件は成立しません。`
    },
    '>=':{
      true:`${left} は ${right} 以上なので、条件は成立します。`,
      false:`${left} は ${right} 以上ではないため、条件は成立しません。`
    },
    '==':{
      true:`${left} と ${right} は等しいので、条件は成立します。`,
      false:`${left} と ${right} は等しくないため、条件は成立しません。`
    },
    '!=':{
      true:`${left} と ${right} は等しくないので、条件は成立します。`,
      false:`${left} と ${right} は等しいため、条件は成立しません。`
    }
  };
  const conclusion = conclusions[comparison.operator][comparison.conditionMet];
  return `${escapeHtml(result.readable)} を計算し、左右の値を比較しました。${escapeHtml(describeExpressionDetails(result))}${comparison.conversionNote || ''}${conclusion}`;
}


function isSimpleIntegerLiteral(expr){
  return /^[-+]?\d+$/.test(String(expr).trim());
}

// 学習用説明ではCの型名を意味で示し、内部の型情報は変更しません。
function describeLearningType(type){
  const labels = { int:'整数型', float:'実数型', double:'実数型', char:'文字型' };
  return labels[type] || `${type}型`;
}

function makeInitialValueExplanation(name, expr, result, type = 'int', assignedValue = result.value){
  const initialization = {name, expression:expr, sourceType:result.type, sourceValue:result.value,
    sourceDisplay:displayScalarValue(result.value,result.type), targetType:type, targetValue:assignedValue,
    targetDisplay:displayScalarValue(assignedValue,type)};
  const stored = initialization.targetDisplay;
  if(type !== 'int'){
    const value = displayScalarValue(assignedValue, type);
    const learningType = describeLearningType(type);
    const operation = type === 'char' && /^'(?:\\.|[^'\\])'$/.test(expr.trim())
      ? `<code>${escapeHtml(expr)}</code> に対応するコード値を読み取り、`
      : /^[+-]?(?:\d+\.?\d*|\.\d+)[fF]?$/.test(expr.trim())
        ? '' : `<code>${escapeHtml(expr)}</code> を計算し、`;
    return {initialization,
      analysis:`${learningType}の変数 <code>${name}</code> を作り、${operation}<code>${escapeHtml(value)}</code> を代入しました。${escapeHtml(describeExpressionDetails(result))}`,
      step:`${name} という${learningType}の箱を作り、${escapeHtml(value)} を代入しました。${escapeHtml(describeExpressionDetails(result))}`
    };
  }
  if(result.comparison){
    const cValue = result.comparison.conditionMet ? '成立を1' : '不成立を0';
    return {initialization,
      analysis:`${describeComparison(result)} C言語では条件の${cValue}として扱うため、<code>${name}</code> に <code>${stored}</code> を代入しました。`,
      step:`${describeComparison(result)} ${name} に ${stored} を代入しました。`
    };
  }
  if(isSimpleIntegerLiteral(expr)){
    return {initialization,
      analysis:`整数型の変数 <code>${name}</code> を作り、<code>${stored}</code> を代入しました。`,
      step:`${name} という整数型の箱を作り、${stored} を代入しました。`
    };
  }
  const conversion = result.type !== 'int'
    ? `計算値 ${result.type} ${initialization.sourceDisplay} → int ${stored} に変換します。` : '';
  return {initialization,
    analysis:`整数型の変数 <code>${name}</code> を作り、<code>${escapeHtml(expr)}</code> を計算しました。${escapeHtml(conversion)}格納値 <code>${stored}</code> を代入しました。`,
    step:`${name} という整数型の箱を作り、${escapeHtml(result.readable)} を計算しました。${escapeHtml(conversion)}格納値 int ${stored} を代入しました。${escapeHtml(describeExpressionDetails(result))}`
  };
}

// 対応する指定子だけを左から読み、引数との対応を確定してから出力します。
const MAX_PRINTF_FIELD_WIDTH = 64;
function parsePrintfFormat(format){
  const parts = [];
  const specifiers = [];
  let literal = '';
  for(let index = 0; index < format.length; index++){
    const char = format[index];
    if(char === '\\' && index + 1 < format.length){
      literal += char + format[++index];
      continue;
    }
    if(char !== '%'){
      literal += char;
      continue;
    }
    if(literal){
      parts.push({ literal });
      literal = '';
    }
    const match = format.slice(index).match(/^%([1-9]\d*)?(?:\.(\d+))?(l)?([dcf])/);
    if(!match || (match[4] !== 'f' && (match[2] !== undefined || match[3])) || (match[1] !== undefined && match[4] === 'c')){
      return { ok:false, error:'このprintf書式は現在未対応です。%d、%c、%f、%lfを使用してください。数値の最小幅は1～64、実数の小数点以下は0～20桁で指定できます（例：%6.2f）。' };
    }
    const width = match[1] === undefined ? undefined : Number(match[1]);
    if(width !== undefined && (!Number.isSafeInteger(width) || width > MAX_PRINTF_FIELD_WIDTH)) return {ok:false,error:'数値の最小フィールド幅は、Visualizerの安全上限である1～64にしてください。'};
    const precision = match[2] === undefined ? 6 : Number(match[2]);
    if(match[2] !== undefined && (!Number.isSafeInteger(precision) || precision > 20)){
      return { ok:false, error:'小数点以下の表示桁数は、Visualizerの安全上限である0～20桁にしてください。これはC言語自体の制限ではありません。' };
    }
    const specifier = { type:match[4], precision, ...(width === undefined ? {} : {width}) };
    specifiers.push(specifier);
    parts.push({ specifier });
    index += match[0].length - 1;
  }
  if(literal) parts.push({ literal });
  return { ok:true, parts, specifiers };
}

function formatPrintfString(parsed, values, checkLength = null){
  let index = 0, length = 0;
  function formatPart(part){
    // 一回の走査で既存の対応escapeだけを復号し、生成した文字を再解釈しません。
    if(part.literal !== undefined) return part.literal.replace(/\\([nt"\\])/g,
      (_, escaped) => ({n:'\n', t:'\t', '"':'"', '\\':'\\'})[escaped]);
    const value = values[index++];
    if(part.specifier.type === 'd') return String(value);
    if(part.specifier.type === 'c') return String.fromCharCode(value);
    const precision = part.specifier.precision;
    // binary64のこの範囲は整数。指数文字列の桁移動ではなく保存値を正確に展開します。
    // finite値・精度0..20は既存の評価器／書式解析器で検査済みです。
    if(Math.abs(value) >= 1e21){
      return BigInt(value).toString() + (precision ? '.' + '0'.repeat(precision) : '');
    }
    return (Object.is(value, -0) ? '-' : '') + value.toFixed(precision);
  }
  const parts = [];
  for(const part of parsed.parts){
    const formatted = formatPart(part);
    const width = part.specifier?.width;
    const piece = width === undefined ? formatted : formatted.padStart(width, ' ');
    length += piece.length;
    if(checkLength) checkLength(length);
    parts.push(piece);
  }
  const text = parts.join('');
  return { text, usedCount:index };
}

function matchSimplePrintfStatement(text){
  const match = String(text).trim().match(/^printf\s*\(\s*"((?:\\.|[^"\\])*)"\s*(?:,\s*(.*))?\)\s*;$/);
  if(match && match[2] !== undefined &&
     (!match[2].trim() || /,\s*$/.test(match[2]) || splitArgs(match[2]).some(arg => !arg))){
    return null;
  }
  return match;
}

// 単一mainが所有する可変状態です。RUNごとに新しい表と順序を生成します。
// 出力・INPUT・STEP・制御状態は、従来どおりvisualizeCode内で保持します。
function createMainExecutionState(){
  return {
    variables:Object.create(null),
    variableTypes:Object.create(null),
    variableOrder:[],
    arrays:Object.create(null),
    arrayOrder:[]
  };
}

// NORMALと開発専用コアで共有する、DOMを参照しないスカラー操作です。
function declareExecutionScalar(state, name, value, type){
  if(!hasOwnSymbol(state.variables, name)) state.variableOrder.push(name);
  state.variables[name] = value;
  state.variableTypes[name] = type;
}

function setExecutionScalarValue(state, name, value){
  state.variables[name] = value;
}

function executionScalarType(state, name){
  return hasOwnSymbol(state.variableTypes, name) ? state.variableTypes[name] : undefined;
}

function matchScalarDeclaration(text){
  return text.match(/^(int|float|double|char)\s+([A-Za-z_]\w*)\s*(?:=\s*(.+))?;$/);
}

// 書式解析と書式化は既存の関数を使い、引数検査だけをそのまま抽出します。
function evaluatePrintfArguments(parsedFormat, args, state, resolveArrayRead = null, evaluateArg = null){
  const values = [];
  const results = [];
  let ok = true;
  let error = '';
  let failedResult = null;

  if(args.length !== parsedFormat.specifiers.length){
    ok = false;
    error = 'printfの書式指定子と引数の数が一致しません。';
  }

  for(const [index, arg] of args.entries()){
    if(!ok) break;
    const result = evaluateArg ? evaluateArg(arg,index) : evaluateExpression(
      arg,
      state.variables,
      resolveArrayRead,
      state.variableTypes
    );
    if(result.ok){
      const specifier = parsedFormat.specifiers[index];
      const integerArgument = result.type === 'int' || result.type === 'char';
      const typeMatches = specifier.type === 'd' || specifier.type === 'c'
        ? integerArgument
        : result.type === 'float' || result.type === 'double';
      if(!typeMatches){
        ok = false;
        error = specifier.type === 'd'
          ? '%dにはint型またはchar型の値だけを渡してください。'
          : specifier.type === 'c'
            ? '%cにはint型またはchar型の値だけを渡してください。'
            : '%f／%lfにはfloat型またはdouble型の値を渡してください。';
        failedResult = result;
        break;
      }
      if(specifier.type === 'c' && (!Number.isSafeInteger(result.value) || result.value < 0 || result.value > 127)){
        ok = false;
        error = '%cで表示できる文字コードは、Visualizerの安全な対応範囲0～127です。これはC言語自体の制限ではありません。';
        failedResult = result;
        break;
      }
      values.push(result.value);
      results.push(result);
    }else{
      ok = false;
      error = result.error;
      failedResult = result;
      break;
    }
  }
  return { ok, error, failedResult, values, results };
}

// Immutable production limits; tests substitute this declaration in an isolated response.
const NORMAL_RECORDING_LIMITS = Object.freeze({steps:5000, outputCharacters:65536,
  outputSnapshotCharacters:33554432, snapshotCells:250000, metadataCharacters:2000000,
  sourceCharacters:60000, sourceLines:2000, inputCharacters:60000});
const NORMAL_RECORDING_LABELS = Object.freeze({steps:'STEP記録数',outputCharacters:'出力文字数',
  outputSnapshotCharacters:'STEPに保存する出力の累計文字数',snapshotCells:'変数・配列の記録セル数',
  metadataCharacters:'FLOW・説明の記録量',sourceCharacters:'コードの文字数',sourceLines:'コードの行数',inputCharacters:'入力の文字数'});
class NormalRecordingFault extends Error {
  constructor(resource, limit, attempted, lineNo){
    super('通常解析の総記録量安全上限');
    Object.assign(this, {resource, limit, attempted, lineNo});
  }
}
const MAX_SCANF_TARGETS = 16;
const MAX_SCANF_FORMAT_LENGTH = 128;
const SCANF_FORMAT_HINT = '数値は%d・%f・%lfを連続または半角空白区切りで最大' + MAX_SCANF_TARGETS +
  '個（書式は' + MAX_SCANF_FORMAT_LENGTH + '文字まで）指定し、同じ数の入力先に & を付けてください。通常解析では%dに1次元int配列の要素も指定できます。%cは単独で指定してください。';

function parseScanfStatement(text, allowArrayTargets = false){
  const match = /^scanf\s*\(\s*"([^"]+)"\s*,([^"]*)\)\s*;$/.exec(text);
  if(!match) return null;
  const [,format,addresses] = match;
  if(format.length > MAX_SCANF_FORMAT_LENGTH) return null;
  // INPUT commits complete rows. Trailing ASCII spaces require no stream lookahead.
  if(format !== '%c' && !/^%(?:d|f|lf)(?: *%(?:d|f|lf))* *$/.test(format)) return null;
  const specifiers = format.match(/%(?:d|c|f|lf)/g);
  const args = addresses.split(',', MAX_SCANF_TARGETS + 1);
  if(specifiers.length > MAX_SCANF_TARGETS || args.length !== specifiers.length) return null;
  const types = {'%d':'int','%c':'char','%f':'float','%lf':'double'};
  const targets = [];
  for(const [index,specifier] of specifiers.entries()){
    const address = args[index].trim();
    if(!address.startsWith('&')) return null;
    const name = address.slice(1).trim();
    if(/^[A-Za-z_]\w*$/.test(name)){
      targets.push({specifier,name,targetType:types[specifier]});
    }else{
      const access = allowArrayTargets && parseSupportedArrayAccess(name);
      if(!access) return null;
      targets.push({specifier,access,targetType:types[specifier]});
    }
  }
  return targets;
}

// Validate the entire destination list before consuming the first input row.
function validateScanfTargets(state, targets, resolveLocation = null){
  for(const target of targets){
    const {name,specifier,targetType,access} = target;
    if(access){
      if(!resolveLocation || specifier !== '%d'){
        return {code:'SCANF_TYPE',title:'scanfの型が一致しません',message:'配列への入力はint配列の要素と%dの組合せだけに対応しています。'};
      }
      // Resolve addresses against the pre-call state, even for &i, &a[i].
      const location = resolveLocation(access);
      if(!location.ok) return {code:'SCANF_TARGET',title:'scanfの配列の添字を解決できません',message:location.error};
      if(location.array.type !== 'int') return {code:'SCANF_TYPE',title:'scanfの入力先を確認',message:'scanfで入力できる配列はint型だけです。'};
      target.location = location;
      target.name = access.name + '[' + location.access.resolvedIndex + ']';
      continue;
    }
    if(!hasOwnSymbol(state.variables,name)){
      return {code:'SCANF_TARGET',title:'scanfの変数が宣言されていません',
        message:'変数 ' + name + ' が先に宣言されているか確認してください。'};
    }
    if(executionScalarType(state,name) !== targetType){
      return {code:'SCANF_TYPE',title:'scanfの型が一致しません',
        message:specifier + ' で入力できるのは' + targetType + '型の変数だけです。'};
    }
  }
  return null;
}

function isScanfStatementCandidate(structuralCode){
  return /^scanf\b/.test(structuralCode) || /\bscanf\s*\(/.test(structuralCode);
}

function consumeScanfInput(lines, cursor, {specifier,name,targetType}, lineNo, ordinal){
  let index = cursor;
  if(specifier !== '%c'){
    while(index < lines.length && lines[index].trim() === '') index++;
  }
  if(index >= lines.length || (specifier === '%c' && lines[index] === '')){
    return {request:{kind:'scanf',lineNo,specifier,target:name,expectedType:targetType,ordinal}};
  }
  const rawInput = lines[index];
  const inputText = specifier === '%c' ? rawInput : rawInput.trim();
  const valid = specifier === '%d' ? /^[-+]?\d+$/.test(inputText)
    : specifier === '%c' ? inputText.length === 1 && inputText.charCodeAt(0) <= 127
    : /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(inputText);
  if(!valid){
    const [title,error] = specifier === '%c' ?
      ['scanfで文字を読み取れません','%cでは1行に基本ASCIIの1文字だけを入力してください。引用符や複数文字は受け付けません。'] :
      specifier === '%d' ?
      ['scanfで整数を読み取れません','scanfで整数として読み取れない入力値です。1行に1つ、整数を入力してください。'] :
      ['scanfで小数を読み取れません','scanfで数値として読み取れない入力値です。1行に1つ、整数または小数を入力してください。'];
    return {title,error};
  }
  const converted = convertScalarValue(specifier === '%c' ? inputText.charCodeAt(0) : Number(inputText),targetType);
  if(!converted.ok) return {title:'scanfの入力値を確認',error:converted.error,rangeError:true};
  const storedDisplay = displayScalarValue(converted.value,targetType);
  return {value:converted.value,nextIndex:index+1,input:{
    specifier,target:name,targetType,rawInput,inputLineIndex:index,
    inputDisplay:specifier === '%c' ? storedDisplay : inputText,storedDisplay
  }};
}

// The normal interpreter consumes one statement per internal line. Insert only
// structural boundaries; statements, offsets and original editor lines stay intact.
function normalizeControlledSource(source){
  const masked=codeWithoutComments(source);
  const sourceLines=source.split('\n');
  const main=findMainExecutionRange(masked.split('\n'));
  if(!main?.closed) return null;
  const offsets=[0];
  for(const line of sourceLines) offsets.push(offsets.at(-1)+line.length+1);
  const first=offsets[main.openIndex], last=offsets[main.endIndex+1];
  const tokens=[];
  const lex=/"(?:\\[^\n]|[^"\\\n])*"|'(?:\\[^\n]|[^'\\\n])*'|[A-Za-z_]\w*|[^\s]/g;
  for(const part of masked.slice(first,last).matchAll(lex)){
    const value=part[0], start=first+part.index;
    if(value==='"' || value==="'") return null;
    tokens.push({value,start,end:start+value.length});
  }
  const stack=[], pairs=new Map(), closing={'(':')','[':']','{':'}'};
  for(const [index,{value}] of tokens.entries()){
    if(Object.hasOwn(closing,value)) stack.push(index);
    else if([')',']','}'].includes(value)){
      const open=stack.pop();
      if(closing[tokens[open]?.value]!==value) return null;
      pairs.set(open,index);
    }
  }
  if(stack.length) return null;
  const edits=new Map(), suppressed=new Set();
  const value=index=>tokens[index]?.value;
  const sameLine=(left,right)=>!masked.slice(left,right).includes('\n');
  function edit(at,text){
    if(!edits.has(at)) edits.set(at,[]);
    edits.get(at).push(text);
  }
  function compound(start,depth,controlled){
    const close=pairs.get(start);
    let count=0;
    for(let cursor=start+1;cursor<close;count++){
      cursor=statement(cursor,close,depth);
      if(cursor===null) return null;
    }
    if(controlled && count===1){
      if(sameLine(tokens[start].end,tokens[start+1].start)) edit(tokens[start].end,'\n');
      if(sameLine(tokens[close-1].end,tokens[close].start)) edit(tokens[close].start,'\n');
    }
    return close+1;
  }
  function body(header,start,end,depth){
    if(start>=end) return null;
    if(value(start)==='{') return compound(start,depth,true);
    if(value(start)===';' || value(start)==='else' || value(start)==='}') return null;
    // A declaration is not a single C statement; never give it a new scope.
    if(/^(?:int|float|double|char|void|short|long|unsigned|signed|const|volatile|enum|struct|union|typedef|static|extern|register|auto)$/.test(value(start))) return null;
    const next=statement(start,end,depth);
    if(next===null) return null;
    const opening=tokens[header].end, closing=tokens[next-1].end;
    edit(opening,' {');
    if(sameLine(opening,tokens[start].start)) edit(opening,'\n');
    edit(closing,'\n}');
    if(next<=end && tokens[next] && sameLine(closing,tokens[next].start)){
      // Closing edits at this offset are emitted inside-out, before this break.
      edit(closing,null);
    }
    return next;
  }
  function statement(start,end,depth){
    const kind=value(start);
    if(start>=end || depth>64 || kind==='else') return null;
    if(kind==='{') return compound(start,depth+1,false);
    if(kind==='do'){
      const tail=body(start,start+1,end,depth+1);
      if(tail===null || value(tail)!=='while' || value(tail+1)!=='(') return null;
      const semicolon=pairs.get(tail+1)+1;
      return semicolon<end && value(semicolon)===';' ? semicolon+1 : null;
    }
    if(['if','for','while'].includes(kind)){
      let head=start;
      while(true){
        if(value(head+1)!=='(') return null;
        const close=pairs.get(head+1);
        const next=body(close,close+1,end,depth+1);
        if(next===null || kind!=='if' || value(next)!=='else') return next;
        if(value(next+1)!=='if') return body(next,next+1,end,depth+1);
        if(!sameLine(tokens[next].end,tokens[next+1].start)){
          // Keep the chain at the if's original location even if else was on an earlier line.
          for(let i=tokens[next].start;i<tokens[next].end;i++) suppressed.add(i);
          edit(tokens[next+1].start,'else ');
        }
        head=next+1;
      }
    }
    for(let i=start;i<end;i++){
      if(value(i)===';') return i+1;
      if(value(i)==='{' && ['switch'].includes(kind)) return pairs.get(i)+1;
      if(pairs.has(i)) i=pairs.get(i);
    }
    return null;
  }
  const open=tokens.findIndex(t=>t.value==='{');
  if(open<0 || compound(open,0,false)===null || !edits.size) return null;

  const lines=[], lineMap=[], originalText=[];
  let original=1, current='', authored='';
  function newline(){
    lines.push(current);
    lineMap.push(original);
    originalText.push(authored);
    current=authored='';
  }
  for(let i=0;i<=source.length;i++){
    const additions=edits.get(i);
    if(additions){
      for(const addition of additions){
        if(addition===null) continue;
        for(const ch of addition) if(ch==='\n') newline(); else current+=ch;
      }
      if(additions.includes(null)) newline();
    }
    if(i===source.length) break;
    if(source[i]==='\n'){newline(); original++;}
    else {current+=suppressed.has(i)?' ':source[i];authored+=source[i];}
  }
  newline();
  return {lines,lineMap,originalText};
}

function visualizeCode(trace = null){
  return SafeMathBuiltins.withBudget(() => visualizeCodeUnchecked(trace));
}
function visualizeCodeUnchecked(trace = null){
  window.cVisualizerLiteResult = null;
  updateCodeEditor();
  const code = document.getElementById('codeInput').value.replace(/\r\n/g, '\n');
  const scanfInput = document.getElementById('scanfInput');
  const rawInput = String(scanfInput?.value || '');
  const sourceLines = code.split('\n').length;
  const admission = code.length > NORMAL_RECORDING_LIMITS.sourceCharacters ? ['sourceCharacters',code.length]
    : sourceLines > NORMAL_RECORDING_LIMITS.sourceLines ? ['sourceLines',sourceLines]
    : rawInput.length > NORMAL_RECORDING_LIMITS.inputCharacters ? ['inputCharacters',rawInput.length] : null;
  if(admission){
    const [resource,attempted] = admission, limit = NORMAL_RECORDING_LIMITS[resource];
    const text = `通常解析の総記録量を安全に制限するため、解析前に停止しました（${NORMAL_RECORDING_LABELS[resource]}: 上限 ${limit}、要求 ${attempted}）。C言語自体の制限ではありません。`;
    window.cVisualizerLiteResult = {steps:[{step:1,lineNo:1,text,stepKind:'safety-stop',lastCompletedStep:0}],
      output:'',variables:[],arrays:[],variableTypes:{},hasMain:false,hasWarnings:true,inputRequired:false,inputRequest:null,
      executionStop:{stopKind:'recording-budget',lineNo:1,resource,limit,attempted,lastCompletedStep:0},
      recordingBudget:{limits:{...NORMAL_RECORDING_LIMITS},used:{steps:0,outputCharacters:0,outputSnapshotCharacters:0,snapshotCells:0,metadataCharacters:0}},
      learningHints:{},diagnostics:[{lineNo:1,title:'総記録量の安全上限で停止',message:text}],warningText:[text]};
    for(const id of ['outputResult','variableState','stepResult','codePreview','hintResult']) document.getElementById(id).textContent = '';
    return trace?.finish(window.cVisualizerLiteResult);
  }
  const scanfValues = String(scanfInput?.value || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const originalLines = code.split('\n');
  const normalized = normalizeControlledSource(code);
  const lines = normalized?.lines ?? originalLines;
  const executableLines = normalized ? codeWithoutComments(lines.join('\n')).split('\n')
    : codeWithoutComments(code).split('\n');
  const sourceLine = slot => slot == null ? slot : normalized?.lineMap[slot-1] ??
    (normalized && slot===lines.length+1 ? originalLines.length+1 : slot);
  const mainRange = findMainExecutionRange(executableLines);
  const analysis = {};
  const hints = [];
  const executedLines = new Set();
  const warningLines = new Set();
  let expressionFailureIndex = null;
  const mainState = createMainExecutionState();
  // 既存の式評価・snapshotは、mainStateが所有する同じ表を参照します。
  const { variables, variableTypes, variableOrder, arrays, arrayOrder } = mainState;
  const steps = [];
  // 同じソース上のfor文が親ループから複数回呼ばれても、本体進入回数を累積します。
  const forEnteredIterationTotals = new Map();
  let output = '';
  const unclosedBraceIndices = [];
  const extraClosingBraceIndices = [];
  let hasMain = mainRange !== null;
  let hasReturn = false;
  const hasReturnInMain = mainRange
    ? executableLines
      .slice(mainRange.startIndex + 1, mainRange.closed ? mainRange.endIndex : lines.length)
      .some(line => /^return\s+0\s*;$/.test(line.trim()))
    : false;
  let scanfValueIndex = 0;
  let successfulScanfCount = 0;
  let inputRequest = null;
  let stepNo = 1;
  const recordingUsed = {steps:0, outputCharacters:0, outputSnapshotCharacters:0, snapshotCells:0, metadataCharacters:0};
  let recordingActive = false, recordingLine = 1, recordingStop = null, committedOutput = '';
  const tentativeUndo = [];
  function chargeRecording(resource, amount){
    if(!recordingActive) return;
    const attempted = recordingUsed[resource] + amount;
    if(attempted > NORMAL_RECORDING_LIMITS[resource]) throw new NormalRecordingFault(resource,NORMAL_RECORDING_LIMITS[resource],attempted,recordingLine);
    recordingUsed[resource] = attempted;
  }
  // Shadow only the normal engine's recording helpers; core/shared helpers are unchanged.
  function addAnalysis(map, lineNo, text){
    recordingLine = lineNo;
    chargeRecording('metadataCharacters', text.length + 16);
    const entries = map[lineNo], length = entries?.length || 0;
    if(recordingActive) tentativeUndo.push(()=>{if(entries){entries.length=length;map[lineNo]=entries;}else delete map[lineNo];});
    if(!map[lineNo]) map[lineNo] = [];
    map[lineNo].push(text);
  }
  function addHint(list, lineNo, title, text){
    recordingLine = lineNo || recordingLine;
    chargeRecording('metadataCharacters', 2*(title.length + text.length) + 160);
    const prefix = lineNo ? `${sourceLine(lineNo)}行目：` : '';
    list.push(`<div class="warning-line"><strong>${prefix}${title}</strong><br>${text}</div>`);
    (list.diagnostics ??= []).push({lineNo:lineNo ?? null,title,message:text});
  }
  function copyOmittedScalarSnapshot(pairs){
    chargeRecording('snapshotCells', pairs.length);
    return pairs.map(([name,value])=>[name,value]);
  }
  function journalScalar(name){
    if(!recordingActive) return;
    const exists = hasOwnSymbol(variables,name), value = variables[name], type = variableTypes[name], length = variableOrder.length;
    tentativeUndo.push(()=>{if(exists){variables[name]=value;variableTypes[name]=type;}else{delete variables[name];delete variableTypes[name];}variableOrder.length=length;});
  }

  for(let index = 0; index < executableLines.length; index++){
    for(const ch of bracesOutsideString(executableLines[index])){
      if(ch === '{') unclosedBraceIndices.push(index);
      if(ch === '}'){
        if(unclosedBraceIndices.length) unclosedBraceIndices.pop();
        else extraClosingBraceIndices.push(index);
      }
    }
  }

  function declareScalar(name, value, type){
    journalScalar(name);
    declareExecutionScalar(mainState, name, value, type);
    trace?.touch(name, 'declare');
  }

  function setScalarValue(name, value){
    journalScalar(name);
    setExecutionScalarValue(mainState, name, value);
    trace?.touch(name, 'assign');
  }

  function getScalarType(name){
    return executionScalarType(mainState, name);
  }

  function scalarDisplay(name){
    return variables[name] === UNINITIALIZED
      ? '未初期化'
      : displayScalarValue(variables[name], getScalarType(name));
  }

  function getSymbolKind(name){
    if(hasOwnSymbol(mainState.variables, name)) return 'scalar';
    if(hasOwnSymbol(mainState.arrays, name)) return 'array';
    return null;
  }

  function rememberArray(name, arrayState){
    const exists = hasOwnSymbol(arrays,name), old = arrays[name], length = arrayOrder.length;
    if(recordingActive) tentativeUndo.push(()=>{if(exists) arrays[name]=old;else delete arrays[name];arrayOrder.length=length;});
    if(!hasOwnSymbol(mainState.arrays, name)) mainState.arrayOrder.push(name);
    mainState.arrays[name] = arrayState;
    trace?.touch(name, 'array-declare');
  }

  function makeArrayView(access, isDeclaration = false){
    const array = arrays[access.name];
    if(!array) return null;
    chargeRecording('snapshotCells', array.length);
    chargeRecording('metadataCharacters',access.name.length+JSON.stringify(access).length+64);
    return {
      name:access.name,
      type:array.type,
      length:array.length,
      values:[...array.values],
      accesses:isDeclaration ? [] : [{ ...access }]
    };
  }

  function makeArrayViews(accesses){
    const views = new Map();
    for(const access of accesses){
      if(!access) continue;
      if(!views.has(access.name)){
        const view = makeArrayView(access, true);
        if(!view) continue;
        views.set(access.name, view);
      }
      views.get(access.name).accesses.push({...access});
    }
    return [...views.values()];
  }
  function resultArrayViews(result){
    return makeArrayViews(result.arrayAccesses || (result.arrayAccess ? [result.arrayAccess] : []));
  }

  function resolveArrayLocation(access){
    const symbolKind = getSymbolKind(access.name);
    if(symbolKind === null){
      return { ok:false, error:`配列 ${access.name} は宣言されていません。` };
    }
    if(symbolKind === 'scalar'){
      return { ok:false, error:`${access.name} は配列ではなく、通常の変数です。添字を付けて参照できません。` };
    }

    const array = arrays[access.name];
    let resolvedIndex = access.resolvedIndex;
    if(access.indexKind === 'variable'){
      const indexKind = getSymbolKind(access.indexVariable);
      if(indexKind === null){
        return {
          ok:false,
          error:`添字に使われている変数 ${access.indexVariable} が宣言されていません。`
        };
      }
      if(indexKind === 'array'){
        return {
          ok:false,
          error:`${access.indexVariable} は配列です。添字には、値が代入されているint変数を使用してください。`
        };
      }
      if(variables[access.indexVariable] === UNINITIALIZED){
        return {
          ok:false,
          error:`添字に使われている変数 ${access.indexVariable} には、まだ値が代入されていません。`
        };
      }
      if(getScalarType(access.indexVariable) !== 'int'){
        return { ok:false, error:`添字に使われている変数 ${access.indexVariable} はint型でなければなりません。` };
      }
      if(!Number.isSafeInteger(variables[access.indexVariable])){
        return {
          ok:false,
          error:`添字に使われている変数 ${access.indexVariable} の値は、安全な整数として扱えません。`
        };
      }
      resolvedIndex = variables[access.indexVariable];
    }

    if(access.indexKind === 'expression'){
      // Only int operands are allowed; no implicit floating conversion in an index.
      const tokens = tokenizeExpression(access.sourceIndex).tokens;
      const hasCast = tokens.some((token,index) => isExplicitCastType(token) && tokens[index-1] === '(' && tokens[index+1] === ')');
      for(const token of hasCast ? [] : tokens.filter(token => /^[A-Za-z_]\w*$/.test(token))){
        if(getSymbolKind(token) !== 'scalar') return {ok:false, error:`添字式の変数 ${token} は宣言済みのint変数でなければなりません。`};
        if(getScalarType(token) !== 'int') return {ok:false, error:`添字式の変数 ${token} はint型でなければなりません。`};
      }
      const evaluated = evaluateArithmeticExpression(access.sourceIndex, variables, null, variableTypes);
      if(!evaluated.ok) return evaluated;
      if(evaluated.type !== 'int') return {ok:false, error:'添字式の結果はint型でなければなりません。'};
      resolvedIndex = evaluated.value;
      access = {...access, ...expressionMetadata(evaluated)};
    }
    if(!Number.isSafeInteger(resolvedIndex)) return {ok:false, error:'配列添字は安全な整数として扱えません。'};

    const resolvedAccess = {
      ...access,
      index:resolvedIndex,
      resolvedIndex
    };
    if(resolvedIndex < 0 || resolvedIndex >= array.length){
      const resolution = access.indexKind === 'variable'
        ? `${access.indexVariable}の値は${resolvedIndex}なので、${access.name}[${access.sourceIndex}]は${access.name}[${resolvedIndex}]を表します。`
        : access.indexKind === 'expression' ? `添字式 ${access.sourceIndex} の計算結果は${resolvedIndex}なので、${access.name}[${resolvedIndex}]を表します。` : '';
      return {
        ok:false,
        access:resolvedAccess,
        error:`${resolution}配列${access.name}の有効な添字は0～${array.length - 1}です。${access.name}[${resolvedIndex}]は存在しません。`
      };
    }

    return { ok:true, array, access:resolvedAccess };
  }

  function storeArrayElement(location, value, reads = [], previousValue = location.array.values[location.access.resolvedIndex]){
    const {array,access} = location;
    const index = access.resolvedIndex;
    tentativeUndo.push(()=>{array.values[index]=previousValue;});
    array.values[index] = value;
    trace?.touch(access.name, 'array-write', index);
    const write = {...access, mode:'write', previousValue, value};
    if(trace?.active) trace.recordAccess(reads, write);
    return write;
  }

  function resolveArrayRead(access){
    return readResolvedArrayLocation(resolveArrayLocation(access));
  }

  function readResolvedArrayLocation(location){
    if(!location.ok) return location;
    const access = location.access;

    const resolvedAccess = {
      ...location.access,
      mode:'read',
      value:location.array.values[location.access.resolvedIndex]
    };
    if(resolvedAccess.value === UNINITIALIZED){
      const resolution = access.indexKind === 'variable'
        ? `${access.indexVariable}の値は${resolvedAccess.resolvedIndex}なので、${access.name}[${access.sourceIndex}]は${access.name}[${resolvedAccess.resolvedIndex}]を表します。`
        : '';
      return {
        ok:false,
        access:resolvedAccess,
        error:`${resolution}${access.name}[${resolvedAccess.resolvedIndex}]には、まだ値が代入されていないため参照できません。`
      };
    }
    return { ok:true, value:resolvedAccess.value, type:location.array.type, access:resolvedAccess };
  }

  function describeVariableIndexResolution(access){
    if(access?.indexKind === 'expression') return `添字式 ${access.sourceIndex} の計算結果は${access.resolvedIndex}です。そのため、${access.name}[${access.sourceIndex}]は${access.name}[${access.resolvedIndex}]を表します。`;
    if(!access || access.indexKind !== 'variable') return '';
    return `${access.indexVariable}の値は${access.resolvedIndex}です。そのため、${access.name}[${access.sourceIndex}]は${access.name}[${access.resolvedIndex}]を表します。`;
  }

  function addStep(lineNo, text, markAsExecuted = true, arrayViews = [], branchDecision = null, scanfInputData = null, loopDecision = null, extra = {}){
    recordingLine = lineNo;
    chargeRecording('steps', 1);
    chargeRecording('outputSnapshotCharacters', output.length);
    chargeRecording('snapshotCells', variableOrder.length);
    const expressionDecision = branchDecision || loopDecision;
    const expressionDetails = expressionDecision ? describeExpressionDetails(expressionDecision) : '';
    if(expressionDetails) text += '<br>'+escapeHtml(expressionDetails);
    const conversionNote = branchDecision?.conversionNote || loopDecision?.conversionNote;
    chargeRecording('metadataCharacters', text.length + 64 + (branchDecision ? JSON.stringify(branchDecision).length : 0) + (loopDecision ? JSON.stringify(loopDecision).length : 0) + (scanfInputData ? JSON.stringify(scanfInputData).length : 0));
    chargeRecording('metadataCharacters', JSON.stringify(extra).length + (conversionNote ? escapeHtml(conversionNote).length+4 : 0));
    const step = { ...extra, step:stepNo++, lineNo, text:conversionNote ? `${text}<br>${escapeHtml(conversionNote)}` : text };
    if(arrayViews.length) step.arrayViews = arrayViews;
    if(branchDecision) step.branchDecision = branchDecision;
    if(scanfInputData) step.scanfInput = scanfInputData;
    if(loopDecision) step.loopDecision = loopDecision;
    // Lite UI用：STEPを記録した瞬間の状態です。後のprintfや代入を遡及させません。
    step.outputAtStep = output;
    step.variablesAtStep = variableOrder.map(name => {
      const value = scalarDisplay(name);
      chargeRecording('metadataCharacters',name.length+value.length+16);
      return [name,value];
    });
    steps.push(step);
    committedOutput = output;
    tentativeUndo.length = 0;
    // 予算を通過し、製品のundoが確定したSTEPだけを観測する。
    trace?.normalStep(step, mainState, inputRequest);
    if(markAsExecuted) executedLines.add(lineNo);
  }

  function addStepWithExtra(extra, ...args){
    while(args.length < 7) args.push(undefined);
    addStep(...args, extra);
  }

  // main直下・for初期化・for更新で同じ代入処理を共有します。
  function executeAssignment(name, expr, lineNo, contextLabel = '', allowArrayRead = false){
    const analysisPrefix = contextLabel ? `<strong>${escapeHtml(contextLabel)}：</strong> ` : '';
    const stepPrefix = contextLabel ? `${contextLabel}：` : '';

    if(!hasOwnSymbol(variables, name)){
      addAnalysis(analysis, lineNo, `${analysisPrefix}変数 <code>${name}</code> に代入しようとしています。`);
      addHint(hints, lineNo, '宣言前の代入かも', `変数 <code>${name}</code> が先に <code>int ${name};</code> のように宣言されているか確認してみましょう。`);
      warningLines.add(lineNo);
      return { ok:false };
    }

    const result = evaluateExpression(
      expr,
      variables,
      allowArrayRead ? resolveArrayRead : null,
      variableTypes
    );
    if(!result.ok){
      if(!allowArrayRead){
        addAnalysis(analysis, lineNo, `${analysisPrefix}変数 <code>${name}</code> への代入を読み取ろうとしましたが、式を計算できませんでした。`);
        addHint(hints, lineNo, '式を計算できません', escapeHtml(result.error));
        warningLines.add(lineNo);
      }
      return {
        ok:false,
        error:result.error,
        access:result.access || null,
        arrayAccess:result.arrayAccess || null
      };
    }

    const converted = convertScalarValue(result.value, getScalarType(name));
    if(!converted.ok){
      if(!allowArrayRead){
        addHint(hints, lineNo, '代入する値を確認', escapeHtml(converted.error));
        warningLines.add(lineNo);
      }
      return { ok:false, error:converted.error, arrayAccess:result.arrayAccess || null };
    }
    const before = variables[name];
    setScalarValue(name, converted.value);
    trace?.assignment(contextLabel, result, expr);
    const assigned = scalarDisplay(name);
    const beforeDisplay = before === UNINITIALIZED ? '未初期化' : displayScalarValue(before, getScalarType(name));
    const resolutionExplanation = describeVariableIndexResolution(result.arrayAccess);
    if(result.comparison){
      const cValue = result.comparison.conditionMet ? '成立を1' : '不成立を0';
      addAnalysis(analysis, lineNo, `${analysisPrefix}${escapeHtml(resolutionExplanation)}${describeComparison(result)} C言語では条件の${cValue}として扱うため、<code>${name}</code> に <code>${escapeHtml(assigned)}</code> を代入しました。`);
    }else{
      addAnalysis(analysis, lineNo, `${analysisPrefix}${escapeHtml(resolutionExplanation)}変数 <code>${name}</code> に、<code>${escapeHtml(expr)}</code> の計算結果 <code>${escapeHtml(assigned)}</code> を代入しました。`);
    }

    const expressionDetails = describeExpressionDetails(result);
    const details = expressionDetails ? ' ' + escapeHtml(expressionDetails) : '';
    const metadata = expressionMetadata({castConversions:result.castConversions});
    if(before === UNINITIALIZED){
      addStepWithExtra(metadata,
        lineNo,
        `${stepPrefix}${escapeHtml(resolutionExplanation)}${name} の中身に ${escapeHtml(assigned)} を代入しました。計算：${escapeHtml(result.readable)} = ${escapeHtml(assigned)}${details}`,
        true,
        resultArrayViews(result)
      );
    }else{
      addStepWithExtra(metadata,
        lineNo,
        `${stepPrefix}${escapeHtml(resolutionExplanation)}${name} の中身を ${escapeHtml(beforeDisplay)} から ${escapeHtml(assigned)} に変えました。計算：${escapeHtml(result.readable)} = ${escapeHtml(assigned)}${details}`,
        true,
        resultArrayViews(result)
      );
    }
    return { ok:true, value:converted.value, arrayAccess:result.arrayAccess || null };
  }

  // 許可された場所の ++ / -- / += / -= は、すべてこの共通処理で更新します。
  function executeVariableUpdate(update, lineNo, contextLabel = ''){
    const analysisPrefix = contextLabel ? `<strong>${escapeHtml(contextLabel)}：</strong> ` : '';
    const stepPrefix = contextLabel ? `${contextLabel}：` : '';
    const name = update.name;

    if(!hasOwnSymbol(variables, name)){
      addAnalysis(analysis, lineNo, `${analysisPrefix}変数 <code>${name}</code> を更新しようとしています。`);
      addHint(hints, lineNo, '宣言前の更新かも', `変数 <code>${name}</code> が先に <code>int ${name};</code> のように宣言されているか確認してみましょう。`);
      warningLines.add(lineNo);
      return { ok:false };
    }
    if(variables[name] === UNINITIALIZED){
      addAnalysis(analysis, lineNo, `${analysisPrefix}変数 <code>${name}</code> はまだ値が代入されていないため、更新できませんでした。`);
      addHint(hints, lineNo, '更新する値がありません', `変数 <code>${name}</code> に整数を代入してから更新してください。`);
      warningLines.add(lineNo);
      return { ok:false };
    }

    const type = getScalarType(name);
    const before = variables[name];
    const converted = calculateScalarUpdate(update,before,type,variables,variableTypes);
    if(!converted.ok){
      addHint(hints, lineNo, '更新する値を確認', escapeHtml(converted.error));
      warningLines.add(lineNo);
      return { ok:false };
    }
    const after = converted.value;
    setScalarValue(name, after);
    const beforeDisplay = displayScalarValue(before, type);
    const afterDisplay = displayScalarValue(after, type);
    const {operand,operands,delta,computed} = converted;
    const direction = delta >= 0 ? '増やし' : '減らし';
    const conversionText = !Object.is(operands.leftValue, before) || !Object.is(operands.rightValue, operand.value)
      ? `演算前に両辺を${operands.type}型へ変換し、${displayScalarValue(operands.leftValue, operands.type)} と ${displayScalarValue(operands.rightValue, operands.type)} で計算しました。` : '';
    const operandText = /^[A-Za-z_]\w*$/.test(update.operandExpression || '')
      ? `右辺 ${update.operandExpression} の値は ${displayScalarValue(operand.value, operand.type)}。演算結果は ${displayScalarValue(computed, operands.type)}（${operands.type}型）、格納後は ${afterDisplay}（${type}型）です。` : '';
    addAnalysis(
      analysis,
      lineNo,
      `${analysisPrefix}<code>${escapeHtml(update.source)}</code> により、変数 <code>${name}</code> を <code>${Math.abs(delta)}</code> ${direction}、<code>${escapeHtml(beforeDisplay)}</code> から <code>${escapeHtml(afterDisplay)}</code> に更新しました。${conversionText}${escapeHtml(operandText)}`
    );
    trace?.update(contextLabel);
    const details = [conversionText, operandText].filter(Boolean).map(escapeHtml).join('<br>');
    addStep(lineNo, `${stepPrefix}${name} の中身を ${escapeHtml(beforeDisplay)} から ${escapeHtml(afterDisplay)} に変えました。更新：${escapeHtml(update.source)}${details ? `<br>${details}` : ''}`);
    return { ok:true, value:after };
  }

  // L-EXAM2: the syntax-owning loop alone consumes this control signal.
  function loopControlContext(node, kind){
    return { sourceId:`${kind}:${node.startIndex + 1}`, kind,
      headerLineNo:node.startIndex + 1, endLineNo:node.endIndex + 1,
      nextLineNo:node.endIndex + 2, depth:node.forDepth || 1 };
  }

  function completeLoopBreak(node, signal){
    for(let index = signal.stopIndex + 1; index < node.endIndex; index++){
      if(executableLines[index].trim()) addAnalysis(analysis, index + 1,
        'breakでこのループを脱出したため、残りの本体は実行しませんでした。');
    }
    addAnalysis(analysis, node.endIndex + 1,
      'breakでこのループだけを終了し、ループの後の処理へ進みます。');
    return { status:'normal', exitReason:'break' };
  }

  function scanfControlStop(index){
    return {status:'execution-stopped',stopIndex:index,stopKind:inputRequest ? 'waiting-input' : 'input-error',
      reason:inputRequest ? 'scanfの入力を待っています。' : 'scanfの入力を確定できず、実行を停止しました。'};
  }

  function processSimpleLine(rawLine, index, insideIf = false, insideFor = false, insideWhile = false, allowConditionalArrayRead = false, loopControl = null){
    const before=warningLines.size;
    const result=processSimpleLineUnchecked(rawLine,index,insideIf,insideFor,insideWhile,allowConditionalArrayRead,loopControl);
    const code=codeOutsideStringAndLineComment(executableLines[index] || '');
    if(warningLines.size>before && ((!isScanfStatementCandidate(code) && needsLogicalParser(code)) || containsExplicitCastCandidate(code) || containsMathFunctionCandidate(code))){
      expressionFailureIndex=index;
      return insideIf||insideFor||insideWhile ? 'execution-error' : 'expression-error';
    }
    return result;
  }
  function processSimpleLineUnchecked(rawLine, index, insideIf = false, insideFor = false, insideWhile = false, allowConditionalArrayRead = false, loopControl = null){
    const lineNo = index + 1;
    const rawTrimmed = rawLine.trim();
    const trimmed = executableLines[index].trim();
    const insideLoop = insideFor || insideWhile;
    const loopLabel = loopControl?.kind === 'do-while' ? 'do-while文' : insideWhile ? 'while文' : 'for文';

    if(trimmed === ''){
      const message = rawTrimmed === ''
        ? '空欄です。処理は行いません。'
        : 'コメントです。プログラムの動作には直接関係しません。';
      addAnalysis(analysis, lineNo, message);
      return;
    }

    const structuralCode = codeOutsideStringAndLineComment(trimmed);

    if(hasMultipleStatementsOnOneLine(trimmed)){
      const message = '1行に複数の文があります。文の終わりで改行してください。';
      addAnalysis(analysis, lineNo, message);
      addHint(hints, lineNo, '改行の確認', message);
      warningLines.add(lineNo);
      return;
    }

    if(/^break\s*;$/.test(trimmed) && insideLoop && loopControl){
      const conditions = (loopControl.conditions || []).map(item => ({...item}));
      const reason = conditions.length ? conditions.map(item =>
        `条件 ${item.condition} が${item.result ? '成立' : '不成立'}（${item.selected}側）`).join('、') : '本体内のbreakに到達';
      const skipped = loopControl.kind === 'for' ? '残りの本体と、このforの更新式は実行しません。'
        : loopControl.kind === 'do-while' ? '残りの本体と、このdo-whileの後判定は実行しません。'
          : '残りの本体と、このwhileの次の条件判定は実行しません。';
      const message = `${escapeHtml(reason)}。breakを実行しました。${sourceLine(loopControl.headerLineNo)}～${sourceLine(loopControl.endLineNo)}行目の${loopControl.kind}だけを終了し、${sourceLine(loopControl.nextLineNo)}行目以降へ進みます。${skipped}`;
      addAnalysis(analysis, lineNo, message);
      addStepWithExtra({stepKind:'loop-break', breakDecision:{...loopControl, conditions, breakLineNo:lineNo,exitReason:'break', skipsUpdate:loopControl.kind === 'for', skipsNextCondition:true}}, lineNo, message);
      
      return { status:'break', ownerLoopId:loopControl.sourceId, stopIndex:index };
    }

    function stopArrayLine(title, message, arrayViews = []){
      addAnalysis(analysis, lineNo, `${message} この行でプログラムの実行を停止します。`);
      addHint(hints, lineNo, title, message);
      warningLines.add(lineNo);
      addStep(
        lineNo,
        '配列に関するこの処理は実行できないため、プログラムの実行を停止します。',
        false,
        arrayViews
      );
      return 'array-error';
    }

    function getArrayExpressionErrorContext(result){
      if(result.access){
        return { title:'配列要素を参照できません', access:result.access };
      }
      if(result.arrayAccess){
        return { title:'配列要素を含む式を計算できません', access:result.arrayAccess };
      }
      return { title:'式を計算できません', access:null };
    }

    // int・floatの混合宣言は全宣言子を検査してから左順に確定します。
    const mixedHeader = structuralCode.trim().match(/^(int|float|double|char)\s+([\s\S]*);$/);
    const mixedParts = mixedHeader ? splitScalarDeclarators(mixedHeader[2]) : null;
    const isMixed = mixedHeader && containsArrayElementSyntax(mixedHeader[2]) &&
      (!mixedParts || mixedParts.length > 1);
    if(isMixed){
      const type = mixedHeader[1];
      if(insideLoop || insideIf || !['int','float'].includes(type) || !mixedParts || mixedParts.some(p => !p)){
        return stopArrayLine(!mixedParts && looksLikeArrayDeclaration(structuralCode) ? '配列宣言の書き方を確認' : '混合宣言の書き方を確認', type === 'int' ? 'main直下で基本的なint変数と1次元int配列を宣言してください。' : 'main直下でintまたはfloatを使い、同じ型の変数と1次元配列を宣言してください。');
      }
      const stagedValues = Object.assign(Object.create(null), variables);
      const stagedTypes = Object.assign(Object.create(null), variableTypes);
      const names = new Set(), pending = [];
      for(const part of mixedParts){
        const array = parseArrayDeclaration(type + ' ' + part + ';');
        const scalar = !array.matched && part.match(/^([A-Za-z_]\w*)\s*(?:=\s*(.+))?$/);
        if((array.matched && !array.ok) || (!array.matched && !scalar)){
          return stopArrayLine('混合宣言の書き方を確認', array.message || '宣言子の書き方が未対応です。');
        }
        const name = array.matched ? array.name : scalar[1];
        if(names.has(name) || getSymbolKind(name)){
          return stopArrayLine('宣言する名前を確認', '変数・配列の名前が重複しています。宣言全体を確定しません。');
        }
        names.add(name);
        if(array.matched){ pending.push({array}); continue; }
        const expr = scalar[2];
        let value = UNINITIALIZED, result = null;
        if(expr !== undefined){
          if(containsArrayElementSyntax(expr)){
            return stopArrayLine('混合宣言の初期値を確認', '混合宣言の初期値では配列を参照できません。');
          }
          result = evaluateExpression(expr, stagedValues, null, stagedTypes);
          const converted = result.ok ? convertScalarValue(result.value, type) : result;
          if(!converted.ok) return stopArrayLine('混合宣言の初期値を確認', escapeHtml(converted.error));
          value = converted.value;
        }
        stagedValues[name] = value; stagedTypes[name] = type;
        pending.push({name, expr, value, result});
      }
      for(const item of pending){
        if(item.array){
          const a = item.array;
          rememberArray(a.name, {type:a.type, length:a.length, values:[...a.values]});
          const text = '配列 ' + a.name + ' の箱を' + a.length + '個用意しました。' + (a.hasInitializer ? '初期値を順番に入れ、省略要素は0で初期化しました。' : '各要素は未初期化です。');
          addAnalysis(analysis, lineNo, text);
          addStep(lineNo, text, true, [makeArrayView({name:a.name}, true)]);
        }else{
          declareScalar(item.name, item.value, type);
          const explanation = item.expr === undefined ? {analysis:item.name + ' は未初期化の' + type + '変数です。', step:item.name + ' の箱を作りました。中身はまだ入っていません。'} : makeInitialValueExplanation(item.name, item.expr, item.result, type, item.value);
          addAnalysis(analysis, lineNo, explanation.analysis); addStepWithExtra({initialization:explanation.initialization}, lineNo, explanation.step);
          
        }
      }
      return;
    }

    const arrayDeclaration = parseArrayDeclaration(structuralCode.trim());
    if(arrayDeclaration.matched){
      if(!arrayDeclaration.ok){
        return stopArrayLine(arrayDeclaration.title, arrayDeclaration.message);
      }
      if(insideIf || insideLoop){
        const location = insideLoop ? `${loopLabel}の本体` : 'if側・else側';
        return stopArrayLine(
          'この場所の配列宣言は未対応',
          `現在のVisualizerでは、配列宣言はmain直下だけに対応しています。${location}では配列を作りません。`
        );
      }

      const existingKind = getSymbolKind(arrayDeclaration.name);
      if(existingKind){
        const existingLabel = existingKind === 'array' ? '配列' : '変数';
        return stopArrayLine(
          '同じ名前がすでに使われています',
          `<code>${arrayDeclaration.name}</code> は、すでに${existingLabel}の名前として宣言されています。変数と配列には同じ名前を使用できません。`
        );
      }

      rememberArray(arrayDeclaration.name, {
        type:arrayDeclaration.type,
        length:arrayDeclaration.length,
        values:[...arrayDeclaration.values]
      });

      if(!arrayDeclaration.hasInitializer){
        addAnalysis(
          analysis,
          lineNo,
          `${arrayDeclaration.type === 'float' ? '実数' : '整数'}を${arrayDeclaration.length}個入れられる配列 <code>${arrayDeclaration.name}</code> を用意しました。各要素には、まだ値が代入されていません。`
        );
        addStep(
          lineNo,
          `${arrayDeclaration.type === 'float' ? '実数' : '整数'}を${arrayDeclaration.length}個入れられる配列 ${arrayDeclaration.name} を用意しました。各要素には、まだ値が代入されていません。`,
          true, [makeArrayView({name:arrayDeclaration.name}, true)]
        );
        return;
      }

      const omittedCount = arrayDeclaration.length - arrayDeclaration.initializerCount;
      const omittedExplanation = omittedCount > 0
        ? ` 指定されなかった残り${omittedCount}個の要素は0で初期化されました。`
        : '';
      addAnalysis(
        analysis,
        lineNo,
        `配列 <code>${arrayDeclaration.name}</code> の箱を${arrayDeclaration.length}個用意し、0番から順番に値を入れました。${omittedExplanation}`
      );
      addStep(
        lineNo,
        `配列 ${arrayDeclaration.name} の箱を${arrayDeclaration.length}個用意し、0番から順番に値を入れました。${omittedExplanation}`,
        true, [makeArrayView({name:arrayDeclaration.name}, true)]
      );
      return;
    }

    const postfix = parseArrayPostfix(trimmed);
    if(postfix){
      const location = resolveArrayLocation(postfix.access);
      if(location.ok && location.array.type !== 'int') return stopArrayLine('配列の更新対象を確認', '後置++・--はint配列の要素だけに対応しています。');
      const read = readResolvedArrayLocation(location);
      if(!read.ok) return stopArrayLine('更新する配列要素を参照できません', escapeHtml(read.error));
      const converted = calculateScalarUpdate(postfix, read.value, 'int', variables, variableTypes);
      if(!converted.ok) return stopArrayLine('更新する値を確認', escapeHtml(converted.error));
      const write = storeArrayElement(location, converted.value, [read.access], read.value);
      const message = escapeHtml(describeVariableIndexResolution(write)) +
        write.name + '[' + write.resolvedIndex + '] を後置 ' + postfix.operator +
        ' で更新しました。' + read.value + ' → ' + write.value;
      addAnalysis(analysis, lineNo, message);
      addStep(lineNo, message, true, [makeArrayView(write)], null, null, null, expressionMetadata(write));
      return;
    }

    let hasSupportedArrayRead = false;
    if(containsArrayElementSyntax(structuralCode) && !/^scanf\b/.test(structuralCode)){
      if(insideIf && !(allowConditionalArrayRead && isArrayReadAssignment(trimmed))){
        return stopArrayLine(
          'この場所の配列操作は未対応',
          '配列要素の参照・代入はmain直下、対応範囲のfor／while本体とその直下if／elseで実行できます。この場所では実行しません。'
        );
      }

      const arrayWriteMatch = trimmed.match(
        /^([A-Za-z_]\w*\s*\[[^\[\]]+\])\s*=\s*(.+);$/
      );
      if(arrayWriteMatch){
        const access = parseSupportedArrayAccess(arrayWriteMatch[1]);
        const expr = arrayWriteMatch[2].trim();
        if(!access || !inspectConditionalExpressionSyntax(expr, true)){
          return stopArrayLine('配列添字の構文を確認', '添字は安全なint算術式（+ - * / %、括弧、単項+ -）だけに対応しています。呼出・配列・代入や不正な式、配列要素の更新演算を含む式は実行しません。後置++・--は単独の文で使用してください。');
        }

        const location = resolveArrayLocation(access);
        if(!location.ok){
          const errorView = location.access
            ? makeArrayView({ ...location.access, mode:'write', value:undefined })
            : null;
          return stopArrayLine(
            '配列の添字を解決できません',
            escapeHtml(location.error),
            errorView ? [errorView] : []
          );
        }

        const result = evaluateExpression(expr, variables, resolveArrayRead, variableTypes);
        if(!result.ok){
          return stopArrayLine(
            '代入する式を計算できません',
            `配列要素へ代入する式を計算できませんでした。${escapeHtml(result.error)}`
          );
        }

        if(location.array.type === 'int' && result.type !== 'int'){
          return stopArrayLine('この配列への代入は未対応', 'int配列には、現在の対応範囲にある整数式だけを代入してください。');
        }
        const converted = convertScalarValue(result.value, location.array.type);
        if(!converted.ok) return stopArrayLine('配列の代入値を確認', escapeHtml(converted.error));
        const writeAccess = storeArrayElement(location, converted.value, result.arrayAccesses);
        const storedText = displayScalarValue(converted.value, location.array.type);
        const {previousValue} = writeAccess;
        const resolutionExplanation = describeVariableIndexResolution(writeAccess);
        addAnalysis(
          analysis,
          lineNo,
          `${escapeHtml(resolutionExplanation)}<code>${access.name}[${writeAccess.resolvedIndex}]</code> は配列 <code>${access.name}</code> の${writeAccess.resolvedIndex}番の要素です。その要素へ <code>${storedText}</code> を代入しました。`
        );
        addStepWithExtra(expressionMetadata({...result,castConversions:[...(location.access.castConversions || []),...(result.castConversions || [])]}),
          lineNo,
          `${escapeHtml(resolutionExplanation)}代入元：${escapeHtml(expr)}（${escapeHtml(result.readable)} = ${result.value}）。代入先：${access.name}[${writeAccess.resolvedIndex}]。${previousValue === UNINITIALIZED ? "未初期化" : displayScalarValue(previousValue, location.array.type)} → ${storedText}。${escapeHtml(describeExplicitCastConversions(location.access))} ${escapeHtml(describeExpressionDetails(result))}`,
          true,
          makeArrayViews([...(result.arrayAccesses || []).map(a => ({...a, role:'代入元'})), {...writeAccess, ...(result.arrayAccesses?.length ? {role:'代入先'} : {})}])
        );
        
        return;
      }

      const supportedAccessMatches = [...structuralCode.matchAll(
        /\b[A-Za-z_]\w*\s*\[[^\[\]]+\]/g
      )].filter(match => parseSupportedArrayAccess(match[0]));
      const isSimpleReadStatement =
        /^[A-Za-z_]\w*\s*=/.test(trimmed) ||
        /^printf\s*\(/.test(trimmed) ||
        (!insideIf && !insideLoop && /^(?:int|float|double)\s+[A-Za-z_]\w*\s*=/.test(trimmed));

      if(!isSimpleReadStatement || (!isSupportedArrayStatement(trimmed) && !( !insideIf && !insideLoop && /^(?:int|float|double)\s+[A-Za-z_]\w*\s*=/.test(trimmed) && supportedAccessMatches.length >= 1))){
        return stopArrayLine(
          'この配列要素の使い方は未対応',
          '添字には安全なint算術式（+ - * / %、括弧、単項+ -）を使用できます。呼出・配列・代入や不正な式、配列要素の更新演算を含む式は実行しません。後置++・--は単独の文で使用してください。'
        );
      }
      hasSupportedArrayRead = true;
    }

    if(isScanfStatementCandidate(structuralCode)){
      function stopScanf(title, message){
        addAnalysis(analysis, lineNo, `${message} この行でプログラムの実行を停止します。`);
        addHint(hints, lineNo, title, message);
        warningLines.add(lineNo);
        addStep(lineNo, 'scanfを実行できないため、プログラムの実行を停止します。');
        return 'scanf-error';
      }

      if(!structuralCode.trim().endsWith(';')){
        return stopScanf(
          'セミコロンの不足かも',
          'scanfの文末に <code>;</code> が必要です。セミコロンが付いているか確認してください。'
        );
      }

      const targets = parseScanfStatement(trimmed, true);
      if(!targets) return stopScanf('このscanf形式は未対応',escapeHtml(SCANF_FORMAT_HINT));
      const invalid = validateScanfTargets(mainState,targets,resolveArrayLocation);
      if(invalid) return stopScanf(invalid.title,escapeHtml(invalid.message));

      for(const target of targets){
        const {specifier,name,targetType} = target;
        const consumed = consumeScanfInput(scanfValues,scanfValueIndex,target,lineNo,successfulScanfCount+1);
        if(consumed.request){
          inputRequest = consumed.request;
          addAnalysis(analysis, lineNo, `変数 <code>${name}</code> に渡す入力値を待っています。`);
          addStep(lineNo, 'scanfの入力値を待っています。');
          return 'scanf-error';
        }
        if(consumed.error) return stopScanf(consumed.title,escapeHtml(consumed.error));
        scanfValueIndex = consumed.nextIndex;
        const write = target.location ? storeArrayElement(target.location, consumed.value) : null;
        if(!write) setScalarValue(name, consumed.value);
        successfulScanfCount++;
        const scanfInputData = consumed.input;
        const inputText = scanfInputData.inputDisplay;
        if(write){
          const resolution = describeVariableIndexResolution(write);
          const text = (resolution ? '入力先の決定時、' + escapeHtml(resolution) : '') + '入力値 ' +
            escapeHtml(inputText) + ' を ' + name + ' に代入しました。';
          addAnalysis(analysis, lineNo, text);
          addStep(lineNo, text, true, [makeArrayView(write)], null, scanfInputData, null, expressionMetadata(write));
          continue;
        }
        if(specifier === '%c'){
          const displayed = escapeHtml(scanfInputData.storedDisplay);
          addAnalysis(analysis, lineNo, `入力文字 <code>${displayed}</code> をchar型の値として受け取り、変数 <code>${name}</code> に代入します。`);
          addStep(lineNo, `入力文字 ${displayed} を変数 ${name} に代入しました。`, true, [], null, scanfInputData);
          continue;
        }
        const kind = targetType === 'int' ? '整数' : `${targetType}型の値`;
        addAnalysis(analysis, lineNo, `入力値 <code>${escapeHtml(inputText)}</code> を${kind}として受け取り、変数 <code>${name}</code> に代入します。`);
        addStep(lineNo, `入力値 ${escapeHtml(inputText)} を${kind}として受け取り、変数 ${name} に代入しました。`, true, [], null, scanfInputData);
      }
      return;
    }

    const variableUpdate = parseVariableUpdate(trimmed, true);
    if(insideIf && !variableUpdate && !/^(?:int|float|double|char)\s+/.test(trimmed) &&
       !/^[A-Za-z_]\w*\s*=/.test(trimmed) && !/^printf\s*\(/.test(trimmed) &&
       !/^return\s+0\s*;$/.test(trimmed)){
      addAnalysis(analysis, lineNo, 'この処理はif側・else側の中では現在未対応のため、実行しません。');
      addHint(hints, lineNo, '分岐内では未対応', 'if側・else側では、既存の変数への代入、printf、return 0; だけを実行できます。');
      warningLines.add(lineNo);
      return;
    }

    if(variableUpdate){
      const result = executeVariableUpdate(variableUpdate, lineNo);
      return !result.ok && insideLoop ? 'execution-error' : undefined;
    }

    if(/\+\+|--/.test(structuralCode)){
      const message = '式の中で評価値や副作用を利用する ++ と -- は現在未対応です。この行は実行しません。単独の更新文として使用してください。';
      addAnalysis(analysis, lineNo, message);
      addHint(hints, lineNo, '++・--は未対応', message);
      warningLines.add(lineNo);
      return insideLoop ? 'execution-error' : undefined;
    }

    let checkTarget = trimmed;
    if(trimmed.includes('printf')) checkTarget = trimmed.replace(/".*?"/g, '');
    if(/[Ａ-Ｚａ-ｚ０-９（）｛｝［］；，％＋－＊／＝＜＞”’　]/.test(checkTarget)){
      addHint(hints, lineNo, '全角文字の可能性', 'printfの文字列以外の部分に、全角の英数字・記号・スペースが含まれている可能性があります。半角で入力されているか確認してみましょう。');
      warningLines.add(lineNo);
    }

    if(/^#include\s*</.test(trimmed)){
      addAnalysis(analysis, lineNo, '標準入出力を使うための定型文です。今回は実行ステップには含めません。');
      return;
    }

    if(/^int\s+main\s*\(/.test(trimmed)){
      hasMain = true;
      addAnalysis(analysis, lineNo, 'プログラムの開始地点です。ここから中の処理を順番に読んでいきます。');
      return;
    }

    if(trimmed === '{' || trimmed === '}'){
      addAnalysis(analysis, lineNo, trimmed === '{' ? '処理のまとまりの開始です。' : '処理のまとまりの終了です。');
      return;
    }

    if(/^return\s+0\s*;$/.test(trimmed)){
      hasReturn = true;
      addAnalysis(analysis, lineNo, 'プログラムを正常に終了するための文です。');
      trace?.tag('program-end');
      addStep(lineNo, 'プログラムを終了します。');
      return 'program-ended';
    }

    if(/^if\s*\(/.test(trimmed) || /^for\s*\(/.test(trimmed) || /^while\s*\(/.test(trimmed)){
      addAnalysis(analysis, lineNo, 'この場所・書き方の制御構文は、現在のVisualizerでは未対応です。');
      addHint(hints, lineNo, 'この制御構文は現在未対応', 'main直下の基本while、main直下のfor、最大3階層までの直接的な入れ子for、対応範囲内のif・if〜elseは実行できますが、この場所または書き方は正確に実行シミュレートしていません。');
      warningLines.add(lineNo);
      return;
    }

    const multipleDeclaration = parseMultipleScalarDeclaration(trimmed);
    if(multipleDeclaration.matched){
      if(insideIf || insideLoop){
        addHint(hints, lineNo, 'この場所の変数宣言は未対応', '変数はmain直下で宣言してください。');
        warningLines.add(lineNo);
        return insideLoop ? 'execution-error' : undefined;
      }
      if(!multipleDeclaration.ok){
        addHint(hints, lineNo, '宣言の書き方を確認', escapeHtml(multipleDeclaration.message));
        warningLines.add(lineNo);
        return;
      }

      // 左から仮のtableで評価し、全員が成功して初めて実tableへ確定します。
      const stagedValues = Object.assign(Object.create(null), variables);
      const stagedTypes = Object.assign(Object.create(null), variableTypes);
      const pending = [];
      const declaredHere = new Set();
      for(const { name, expr } of multipleDeclaration.declarators){
        if(declaredHere.has(name) || getSymbolKind(name) !== null){
          addHint(hints, lineNo, '宣言する名前を確認', `${escapeHtml(name)} はこの宣言文で重複しているか、すでに変数名・配列名として使用されています。`);
          warningLines.add(lineNo);
          return;
        }
        declaredHere.add(name);
        let value = UNINITIALIZED;
        let result = null;
        if(expr !== undefined){
          // 配列を含む複数宣言は今回の移植対象外です。既存の単一宣言経路を維持します。
          if(containsArrayElementSyntax(codeOutsideStringAndLineComment(expr))){
            addHint(hints, lineNo, '配列を含む複数宣言は未対応', '配列要素の参照は単一の宣言文で行ってください。');
            warningLines.add(lineNo);
            return;
          }
          result = evaluateExpression(expr, stagedValues, null, stagedTypes);
          const converted = result.ok ? convertScalarValue(result.value, multipleDeclaration.type) : result;
          if(!converted.ok){
            addHint(hints, lineNo, '式または初期値を確認', escapeHtml(converted.error));
            warningLines.add(lineNo);
            return;
          }
          value = converted.value;
        }
        stagedValues[name] = value;
        stagedTypes[name] = multipleDeclaration.type;
        pending.push({ name, expr, result, value });
      }
      for(const item of pending){
        declareScalar(item.name, item.value, multipleDeclaration.type);
        if(item.expr === undefined){
          addAnalysis(analysis, lineNo, `${describeLearningType(multipleDeclaration.type)}の変数 <code>${item.name}</code> を作りました。まだ値は代入されていません。`);
          addStep(lineNo, `${item.name} という${describeLearningType(multipleDeclaration.type)}の箱を作りました。中身はまだ入っていません。`);
        }else{
          const explanation = makeInitialValueExplanation(item.name, item.expr, item.result, multipleDeclaration.type, item.value);
          addAnalysis(analysis, lineNo, explanation.analysis);
          addStepWithExtra({initialization:explanation.initialization}, lineNo, explanation.step);
          
        }
      }
      return;
    }

    const declMatch = matchScalarDeclaration(trimmed);
    if(declMatch){
      if(insideIf || insideLoop){
        const scopeLabel = insideLoop ? `${loopLabel}の本体` : 'if側・else側';
        const hintTitle = insideLoop ? `${loopLabel}内の変数宣言は未対応` : '分岐内の変数宣言は未対応';
        addAnalysis(analysis, lineNo, `${scopeLabel}で新しい変数を宣言する処理は、現在未対応です。この行は実行しません。`);
        addHint(hints, lineNo, hintTitle, 'ブロックスコープを正確に再現できないため、変数は登録しません。');
        warningLines.add(lineNo);
        return insideLoop ? 'execution-error' : undefined;
      }
      const declarationType = declMatch[1];
      const name = declMatch[2];
      const expr = declMatch[3];
      if(getSymbolKind(name) === 'array'){
        return stopArrayLine(
          '同じ名前がすでに使われています',
          `<code>${name}</code> は、すでに配列の名前として宣言されています。変数と配列には同じ名前を使用できません。`
        );
      }
      if(getSymbolKind(name) === 'scalar'){
        addHint(hints, lineNo, '同じ名前がすでに使われています', `<code>${name}</code> は同じmain内ですでに宣言されています。再宣言する行を確認してください。`);
        warningLines.add(lineNo);
        return;
      }
      if(expr === undefined){
        declareScalar(name, UNINITIALIZED, declarationType);
        const learningType = describeLearningType(declarationType);
        const description = `${learningType}の変数`;
        const box = `${learningType}の箱`;
        addAnalysis(analysis, lineNo, `${description} <code>${name}</code> を作りました。まだ値は代入されていません。`);
        addStep(lineNo, `${name} という${box}を作りました。中身はまだ入っていません。`);
        return;
      }

      const result = evaluateExpression(
        expr,
        variables,
        hasSupportedArrayRead ? resolveArrayRead : null,
        variableTypes
      );
      if(result.ok){
        const converted = convertScalarValue(result.value, declarationType);
        if(!converted.ok){
          addHint(hints, lineNo, '初期値を確認', escapeHtml(converted.error));
          warningLines.add(lineNo);
          return;
        }
        declareScalar(name, converted.value, declarationType);
        const explanation = makeInitialValueExplanation(name, expr, result, declarationType, converted.value);
        const resolutionExplanation = describeVariableIndexResolution(result.arrayAccess);
        addAnalysis(analysis, lineNo, `${escapeHtml(resolutionExplanation)}${explanation.analysis}`);
        addStepWithExtra({initialization:explanation.initialization}, 
          lineNo,
          `${escapeHtml(resolutionExplanation)}${explanation.step}`,
          true,
          resultArrayViews(result)
        );
        
      }else{
        if(hasSupportedArrayRead){
          const errorContext = getArrayExpressionErrorContext(result);
          return stopArrayLine(
            errorContext.title,
            escapeHtml(result.error || '配列要素を含む式を計算できませんでした。'),
            errorContext.access ? [makeArrayView(errorContext.access)] : []
          );
        }
        addAnalysis(analysis, lineNo, `変数 <code>${name}</code> の初期化を読み取ろうとしましたが、式を計算できませんでした。`);
        addHint(hints, lineNo, '式を計算できません', escapeHtml(result.error));
        warningLines.add(lineNo);
      }
      return;
    }

    const assignMatch = trimmed.match(/^([A-Za-z_]\w*)\s*=\s*(.+);$/);
    if(assignMatch){
      const name = assignMatch[1];
      const expr = assignMatch[2];
      const result = executeAssignment(name, expr, lineNo, '', hasSupportedArrayRead);
      if(hasSupportedArrayRead && !result.ok){
        const errorContext = getArrayExpressionErrorContext(result);
        return stopArrayLine(
          errorContext.title,
          escapeHtml(result.error || '配列要素を含む式を計算できませんでした。'),
          errorContext.access ? [makeArrayView(errorContext.access)] : []
        );
      }
      return !result.ok && insideLoop ? 'execution-error' : undefined;
    }

    const printfMatch = matchSimplePrintfStatement(trimmed);
    if(printfMatch){
      const format = printfMatch[1];
      if(format.includes('%%')){
        const message = 'printfの %% は現在未対応です。この行は、実際のC言語と異なる表示を避けるため実行しません。';
        addAnalysis(analysis, lineNo, message);
        addHint(hints, lineNo, 'printfの%%は未対応', message);
        warningLines.add(lineNo);
        return insideLoop ? 'execution-error' : undefined;
      }

      const parsedFormat = parsePrintfFormat(format);
      if(!parsedFormat.ok){
        addAnalysis(analysis, lineNo, 'printfの書式を読み取れないため、この行は表示しません。');
        addHint(hints, lineNo, 'printfの書式を確認', escapeHtml(parsedFormat.error));
        warningLines.add(lineNo);
        return insideLoop ? 'execution-error' : undefined;
      }

      const argText = printfMatch[2] || '';
      const args = argText ? splitArgs(argText) : [];
      const { ok, error, failedResult, values, results } = evaluatePrintfArguments(
        parsedFormat, args, mainState, hasSupportedArrayRead ? resolveArrayRead : null
      );
      if(ok){
        const formatted = formatPrintfString(parsedFormat, values, length=>{
          if(output.length + length > NORMAL_RECORDING_LIMITS.outputCharacters)
            throw new NormalRecordingFault('outputCharacters', NORMAL_RECORDING_LIMITS.outputCharacters, output.length + length, lineNo);
        });
        output += formatted.text;
        recordingUsed.outputCharacters = output.length;
        const visibleText = makeVisibleDisplayText(formatted.text);
        let explanation;
        if(args.length){
          const argDescriptions = args.map((arg, i) => {
            const type = parsedFormat.specifiers[i].type;
            const displayed = type === 'c' ? displayScalarValue(values[i], 'char') : displayScalarValue(values[i], results[i].type);
            const formatDescription = type === 'c' ? 'を文字として表示' : type === 'd' && results[i].type === 'char' ? 'を整数として表示' : '';
            return `${describePrintfArg(arg, escapeHtml(displayed))}${formatDescription}`;
          });
          if(args.length === 1 && results[0].comparison){
            explanation = `${describeComparison(results[0])} 比較結果の <code>${values[0]}</code> をprintfで画面に表示しました。`;
          }else if(args.length === 1){
            explanation = `printfで ${argDescriptions[0]} を画面に表示しました。`;
          }else{
            explanation = `printfで ${argDescriptions.join(' と ')} を使い、画面に「${escapeHtml(visibleText)}」を表示しました。`;
          }
        }else{
          explanation = `printfで文字列「${escapeHtml(visibleText)}」を画面に表示しました。`;
        }
        const arrayAccess = results.find(result => result.arrayAccess)?.arrayAccess || null;
        const resolutionExplanation = describeVariableIndexResolution(arrayAccess);
        addAnalysis(analysis, lineNo, `${escapeHtml(resolutionExplanation)}${explanation}`);
        const charDescriptions = parsedFormat.specifiers
          .map((specifier, i) => specifier.type === 'c' ? escapeHtml(displayScalarValue(values[i], 'char')) : null)
          .filter(value => value !== null);
        if(trace?.active) trace.recordPrintf(results);
        const details = expressionMetadata({
          castConversions:results.flatMap(result => result.castConversions || [])
        });
        addStepWithExtra({...details,printfOutput:{text:formatted.text}},
          lineNo,
          `${escapeHtml(resolutionExplanation)}画面に「${escapeHtml(visibleText)}」を表示しました。${charDescriptions.length ? ` 文字 ${charDescriptions.join('、')} を出力しました。` : ''}${results.some(r=>r.castConversions?.length || r.mathCalls?.length || r.shortCircuit?.length) ? ' '+escapeHtml(results.map(describeExpressionDetails).filter(Boolean).join(' ')) : ''}`,
          true,
          makeArrayViews(results.flatMap(result => result.arrayAccesses || []))
        );
        
      }else{
        if(hasSupportedArrayRead){
          const errorContext = getArrayExpressionErrorContext(failedResult || {});
          const priorArrayAccess = results.find(result => result.arrayAccess)?.arrayAccess || null;
          const displayAccess = errorContext.access || priorArrayAccess;
          return stopArrayLine(
            errorContext.title,
            escapeHtml(error),
            displayAccess ? [makeArrayView(displayAccess)] : []
          );
        }
        addAnalysis(analysis, lineNo, 'printfで表示しようとしましたが、表示する値を計算できませんでした。');
        addHint(hints, lineNo, 'printfの値を確認', escapeHtml(error));
        warningLines.add(lineNo);
        return insideLoop ? 'execution-error' : undefined;
      }
      return;
    }

    if(shouldProbablyEndWithSemicolon(trimmed)){
      addHint(hints, lineNo, 'セミコロンの不足かも', '文末に <code>;</code> が必要な可能性があります。直前の行も含めて見直してみましょう。');
      warningLines.add(lineNo);
    }

    addAnalysis(analysis, lineNo, '現在のVisualizerでは説明未対応のコードです。');
    if(trimmed !== ''){
      addHint(hints, lineNo, '未対応コード', 'この行は現在の可視化対象外です。まずは int、代入、整数演算、比較、printf、main直下の単純なscanf、対応範囲内のif・if〜else、for・while、基本的な1次元int・float配列の範囲で試してみましょう。');
      warningLines.add(lineNo);
    }
    return insideLoop ? 'execution-error' : undefined;
  }

  function describeNonExecutableLine(rawLine, index, reason){
    const trimmed = executableLines[index].trim();
    const lineNo = index + 1;

    if(trimmed === '' || /^#include\s*</.test(trimmed)){
      processSimpleLine(rawLine, index);
      return;
    }

    addAnalysis(analysis, lineNo, reason);
  }

  function markSkippedIfBody(startIndex, endIndex, evaluationFailed, customReason = ''){
    const reason = customReason || (evaluationFailed
      ? 'if文の条件を評価できなかったため、この行は実行されませんでした。'
      : 'if文の条件が成立しなかったため、この行は実行されませんでした。');
    for(let bodyIndex = startIndex; bodyIndex < endIndex; bodyIndex++){
      markSkippedLine(bodyIndex, reason);
    }
  }

  function markSkippedLine(index, reason){
    const trimmed = executableLines[index].trim();
    if(trimmed === ''){
      processSimpleLine(lines[index], index, true);
      return;
    }

    addSkippedLineWarnings(index, trimmed);
    if(/^int\s+/.test(trimmed)){
      addAnalysis(analysis, index + 1, `${reason} また、if側・else側で新しい変数を宣言する処理は現在未対応です。`);
      addHint(hints, index + 1, '分岐内の変数宣言は未対応', 'ブロックスコープを正確に再現できないため、変数は登録しません。');
      warningLines.add(index + 1);
    }else{
      addAnalysis(analysis, index + 1, reason);
    }
  }

  function addSkippedLineWarnings(index, trimmed){
    if(!hasMultipleStatementsOnOneLine(trimmed)) return;
    const message = '1行に複数の文があります。文の終わりで改行してください。';
    addAnalysis(analysis, index + 1, message);
    addHint(hints, index + 1, '改行の確認', message);
    warningLines.add(index + 1);
  }

  function warnUnsupportedIf(startIndex, endIndex, title, message, causeIndex = startIndex){
    const lineNo = causeIndex + 1;
    addAnalysis(analysis, lineNo, message);
    addHint(hints, lineNo, title, message);
    warningLines.add(lineNo);
    for(let index = startIndex + 1; index <= endIndex && index < lines.length; index++){
      const trimmed = executableLines[index].trim();
      if(trimmed === ''){
        processSimpleLine(lines[index], index, true);
      }else{
        addAnalysis(analysis, index + 1, '未対応のif文に含まれるため、この行は実行されませんでした。');
        addSkippedLineWarnings(index, trimmed);
      }
    }
  }

  function findIfBlock(startIndex){
    let depth = 0;
    let nested = false;
    let unsupportedBlock = false;
    let hasElse = false;

    for(let index = startIndex; index < lines.length; index++){
      const trimmed = executableLines[index].trim();
      const structuralCode = codeOutsideStringAndLineComment(trimmed);
      if(index > startIndex && /^\s*if\s*\(/.test(structuralCode)) nested = true;
      if(/\belse\b/.test(structuralCode)) hasElse = true;
      if(index > startIndex && (/^\s*(for|while|switch)\s*\(/.test(structuralCode) || /^\s*do\b/.test(structuralCode))) unsupportedBlock = true;
      const rangeCode = index === startIndex && trimmed.includes('{')
        ? trimmed.slice(trimmed.indexOf('{')) : trimmed;
      const structuralBraces = bracesOutsideString(rangeCode);
      if(index > startIndex && structuralBraces.includes('{')) unsupportedBlock = true;
      for(const brace of structuralBraces){
        depth += brace === '{' ? 1 : -1;
      }

      if(depth === 0 && index >= startIndex){
        if(/\belse\b/.test(structuralCode)){
          return {
            endIndex:findElseControlledStatementEnd(index),
            nested,
            unsupportedBlock,
            hasElse:true,
            closed:true
          };
        }

        let next = index + 1;
        while(next < lines.length && executableLines[next].trim() === '') next++;
        if(next < lines.length && /^else\b/.test(codeOutsideStringAndLineComment(executableLines[next]).trim())){
          return {
            endIndex:findElseControlledStatementEnd(next),
            nested,
            unsupportedBlock,
            hasElse:true,
            closed:true
          };
        }
        return { endIndex:index, nested, unsupportedBlock, hasElse, closed:executableLines[index].trim() === '}' };
      }
    }
    return { endIndex:lines.length - 1, nested, unsupportedBlock, hasElse, closed:false };
  }

  // if全体を条件評価より先に調べ、最大2階層の対応構造だけを受け付けます。
  // 選択されない側も構造だけは確認しますが、条件式や文の実行はここでは行いません。
  function validateMainIfStatement(index, structuralCode){
    const trimmed = executableLines[index].trim();
    const unsupported = (title, message) => ({ ok:false, title, message });
    if(!inspectExplicitCastStatement(trimmed)) return unsupported(needsLogicalParser(trimmed) ? '論理式の構文を確認' : '明示変換の構文を確認','未選択側を含め、明示変換・数学関数・論理式の構文を確認してください。');
    if(hasMultipleStatementsOnOneLine(trimmed)){
      return unsupported('if分岐内の改行を確認', 'if側・else側では1行に1つの文を書いてください。if文全体は実行しません。');
    }
    if(/^(?:int|float|double|char)\b/.test(structuralCode)){
      return unsupported('分岐内の変数宣言は未対応', 'if側・else側で新しい変数を宣言する形は未対応です。if文全体は実行しません。');
    }
    if(parseVariableUpdate(structuralCode, true)) return { ok:true };
    if(/\+=|-=|\+\+|--/.test(structuralCode)){
      return unsupported('分岐内の更新文の形式を確認', '分岐内では単独の ++ / -- と、数値リテラルまたは変数を右辺とする += / -= を使用できます。if文全体は実行しません。');
    }
    const printfMatch = matchSimplePrintfStatement(trimmed);
    if(printfMatch && !parsePrintfFormat(printfMatch[1]).ok){
      return unsupported('printfの書式を確認',parsePrintfFormat(printfMatch[1]).error);
    }
    if(/^return\s+0\s*;$/.test(structuralCode) ||
       /^[A-Za-z_]\w*\s*=\s*.+;$/.test(structuralCode) || printfMatch){
      return { ok:true };
    }
    return unsupported('分岐内の文は未対応', 'if側・else側に未対応の文があります。if文全体は実行しません。');
  }

  function isSupportedArrayStatement(code){
    const assignment = code.match(/^([A-Za-z_]\w*(?:\s*\[[^\[\]]+\])?)\s*=\s*(.+);$/);
    if(assignment){
      const target = assignment[1].trim();
      return (/^[A-Za-z_]\w*$/.test(target) || !!parseSupportedArrayAccess(target)) &&
        inspectConditionalExpressionSyntax(assignment[2], true);
    }
    const print = matchSimplePrintfStatement(code);
    if(!print) return false;
    const format = parsePrintfFormat(print[1]);
    const args = print[2] === undefined ? [] : splitArgs(print[2]);
    return format.ok && args.length === format.specifiers.length &&
      !(print[2] !== undefined && (!print[2].trim() || /,\s*$/.test(print[2]))) &&
      args.every(arg => inspectConditionalExpressionSyntax(arg, true));
  }

  function inspectLoopArrayStatement(code, structuralCode, kind){
    if(!inspectExplicitCastStatement(code)) return {ok:false,matched:false,title:needsLogicalParser(code) ? '論理式の構文を確認' : '明示変換の構文を確認',message:'未選択側を含め、明示変換・数学関数・論理式の構文を確認してください。'};
    const printf=matchSimplePrintfStatement(code);
    if(printf && !parsePrintfFormat(printf[1]).ok) return {ok:false,matched:false,title:'printfの書式を確認',message:parsePrintfFormat(printf[1]).error};
    if(!containsArrayElementSyntax(structuralCode)) return {ok:true, matched:false};
    if(!isSupportedArrayStatement(code)) return {ok:false,
      title:`${kind}文本体の配列操作は未対応`,
      message:`安全なint添字を使った代入・式・printfと単独の後置++・--に対応しています。不正な添字式・式中の要素更新は実行しません。未対応の文を含む${kind}全体を実行しません。`};
    return {ok:true, matched:true};
  }

  // for/while内の直接ifだけに配列操作を許可。入れ子if/チェーンの境界は維持。
  function isArrayReadAssignment(code){
    return isSupportedArrayStatement(code);
  }
  function isArrayReadCondition(code){
    return inspectConditionalExpressionSyntax(code, true);
  }

  function inspectNestedLoop(index, options){
    const {containerEndIndex,mixedDepth,forDepth} = options;
    if(mixedDepth > 12) return {ok:false,causeIndex:index,title:'制御構造の安全上限',message:'制御構造の入れ子は12階層までです。'};
    const code = codeOutsideStringAndLineComment(executableLines[index]).trim();
    const kind = /^do\b/.test(code) ? 'do-while' : /^for\b/.test(code) ? 'for' : 'while';
    const node = kind === 'do-while' ? inspectSupportedDoWhile(index, options)
      : kind === 'for' ? inspectSupportedFor(index,{...options,forDepth:forDepth+1})
      : inspectSupportedWhile(index,null,options);
    if(!node.ok) return node;
    if(node.endIndex > containerEndIndex) return {ok:false,causeIndex:index,title:'ループの範囲を確認',message:'ループの終端が外側の本体からはみ出しています。'};
    return {...node,loopKind:kind};
  }

  function executeNestedLoop(node){
    if(node.loopKind === 'do-while') return executeDoWhile(node);
    if(node.loopKind === 'while') return executeWhile(node);
    assignForExplanationLabels(node);
    return executeFor(node);
  }

  function inspectSupportedIf(startIndex, options = {}){
    const containerEndIndex = Math.min(
      options.containerEndIndex ?? Math.max(startIndex, executionEndIndex - 1),
      Math.max(startIndex, executionEndIndex - 1)
    );
    const outerRange = findIfBlock(startIndex);
    const safeEndIndex = Math.min(outerRange.endIndex, containerEndIndex);
    const validateSimpleStatement = options.validateSimpleStatement ?? validateMainIfStatement;

    function failure(title, message, causeIndex = startIndex){
      return { ok:false, title, message, causeIndex, endIndex:safeEndIndex };
    }

    function unsupportedNestedIfForm(structuralCode, causeIndex){
      const nextLineBrace = inlineIfBodyCode(structuralCode) === '';
      if(nextLineBrace){
        return failure(
          '入れ子のif文の書き方は未対応',
          '入れ子のif文では、開き波かっこをif文と同じ行に書いてください。外側のif文全体は実行しません。',
          causeIndex
        );
      }
      return failure(
        '入れ子のif文の書き方は未対応',
        '波かっこを省略した入れ子のif文は現在未対応です。外側のif文全体は実行しません。',
        causeIndex
      );
    }

    function parseBranch(bodyStartIndex, depth, ownerIndex){
      const nestedIfs = [];

      for(let index = bodyStartIndex; index <= safeEndIndex; index++){
        const structuralCode = codeOutsideStringAndLineComment(executableLines[index]).trim();
        if(structuralCode === '') continue;

        if(structuralCode.startsWith('}')){
          return { ok:true, endIndex:index, closingCode:structuralCode, nestedIfs };
        }

        if(/^if\b/.test(structuralCode)){
          const nestedHeader = structuralCode.match(/^if\s*\((.*)\)\s*\{$/);
          if(!nestedHeader) return unsupportedNestedIfForm(structuralCode, index);
          if(depth >= 2){
            return failure(
              '3階層以上のifは未対応',
              '3階層以上に入れ子になったif文は現在未対応です。外側のif文全体は実行しません。',
              index
            );
          }

          const nestedIf = parseIf(index, depth + 1, true);
          if(!nestedIf.ok) return nestedIf;
          nestedIfs.push(nestedIf);
          index = nestedIf.endIndex;
          continue;
        }

        if(/^else\b/.test(structuralCode)){
          return failure(
            'このelse付きif文は未対応',
            '対応するif文を安全に確定できないelseがあります。外側のif文全体は実行しません。',
            index
          );
        }

        if(parseArrayPostfix(executableLines[index].trim())) continue;
        if(isScanfStatementCandidate(structuralCode)){
          if(!parseScanfStatement(executableLines[index].trim(), true)){
            return failure('scanfの形式を確認', SCANF_FORMAT_HINT, index);
          }
          continue;
        }

        if(looksLikeArrayDeclaration(structuralCode)){
          return failure(
            '分岐内の配列宣言は未対応',
            '配列宣言はmain直下だけに対応しています。未実行側を含め、配列宣言がある外側のif文全体は実行しません。',
            index
          );
        }

        if(containsArrayElementSyntax(structuralCode) && !(options.allowArrayRead && depth === 1 && isArrayReadAssignment(executableLines[index].trim()))){
          return failure(
            'この場所での配列要素の参照／代入は未対応',
            'このStageでは配列要素へアクセスできないため、外側のif文全体は実行しません。',
            index
          );
        }

        if(/^(?:do|for|while)\b/.test(structuralCode)){
          const loop = inspectNestedLoop(index,{...options,containerEndIndex:safeEndIndex,
            mixedDepth:(options.mixedDepth || 1)+1,forDepth:options.forDepth || 0});
          if(!loop.ok){
            const title = loop.title === 'for文は未対応' ? '入れ子のブロックは未対応' : loop.title;
            return failure(title || 'ループの記述を確認',loop.message,loop.causeIndex);
          }
          nestedIfs.push(loop);
          index = loop.endIndex;
          continue;
        }

        const unsupportedControl = unsupportedControlInfo(structuralCode);
        if(unsupportedControl){
          return failure(
            '入れ子のブロックは未対応',
            `${unsupportedControl.label}を含むif文の入れ子は現在未対応です。外側のif文全体は実行しません。`,
            index
          );
        }

        if(bracesOutsideString(executableLines[index]).length > 0){
          return failure(
            '入れ子のブロックは未対応',
            '対応範囲を確定できないブロックがif文内にあります。外側のif文全体は実行しません。',
            index
          );
        }

        // main直下のif全体（入れ子の両側を含む）を実行前に検査します。
        // ループ内ifは呼び出し側で指定した従来の検査を使います。
        if(validateSimpleStatement){
          const validation = validateSimpleStatement(index, structuralCode);
          if(!validation.ok){
            return failure(validation.title, validation.message, validation.causeIndex ?? index);
          }
        }
      }

      return failure(
        '閉じ波かっこを確認',
        'if文の処理範囲を最後まで確認できないため、外側のif文全体は実行しません。', ownerIndex
      );
    }

    // 各branchの解析は反復で進めます。else-ifは入れ子階層を増やしません。
    function parseConditionalChain(ifIndex, depth, condition, firstBranch, elseIndex, elseHeaderCode){
      const branches = [{
        branchKind:'if', condition, startIndex:ifIndex,
        bodyStartIndex:ifIndex + 1, endIndex:firstBranch.endIndex, nestedIfs:firstBranch.nestedIfs
      }];
      let previousBranch = firstBranch;
      while(elseIndex >= 0){
        const header = elseHeaderCode.match(/^else\s+if\s*\((.*)\)\s*\{$/);
        const fallback = /^else\s*\{$/.test(elseHeaderCode);
        if(!header && !fallback){
          return failure('else ifの書き方を確認', 'else ifでは条件と開き波かっこを同じ行に書いてください。条件チェーン全体は実行しません。', elseIndex);
        }
        if(header && containsArrayElementSyntax(header[1]) && !isArrayReadCondition(header[1])){
          return failure('条件式の配列参照を確認', '不正な添字または式があるため、条件チェーン全体は実行しません。', elseIndex);
        }
        const body = parseBranch(elseIndex + 1, depth, elseIndex);
        if(!body.ok) return body;
        branches.push({
          branchKind:fallback ? 'else' : 'else-if', condition:header ? header[1].trim() : null,
          startIndex:elseIndex, bodyStartIndex:elseIndex + 1, endIndex:body.endIndex, nestedIfs:body.nestedIfs
        });
        const afterClose = body.closingCode.slice(1).trim();
        const candidate = nextSignificantLine(body.endIndex + 1, safeEndIndex + 1);
        const candidateCode = candidate <= safeEndIndex
          ? codeOutsideStringAndLineComment(executableLines[candidate]).trim() : '';
        elseIndex = afterClose ? body.endIndex : (/^else\b/.test(candidateCode) ? candidate : -1);
        elseHeaderCode = afterClose || candidateCode;
        if(afterClose && !/^else\b/.test(afterClose)){
          return failure('閉じ波かっこを確認', '条件チェーンの閉じ波かっこの後ろに未対応のコードがあります。全体は実行しません。', body.endIndex);
        }
        if(fallback && elseIndex >= 0){
          return failure('elseの位置を確認', 'elseは条件チェーンの最後に1回だけ書いてください。全体は実行しません。', elseIndex);
        }
        previousBranch = body;
      }
      const node = {
        ok:true, depth, startIndex:ifIndex, endIndex:previousBranch.endIndex,
        conditionalChain:{ branches }
      };
      const syntaxCause = inspectChainSyntax(node);
      if(syntaxCause !== null){
        return failure('条件チェーンの構文を確認', '未選択側を含め、条件式または本文に不正・未対応の式があります。条件チェーン全体は実行しません。', syntaxCause);
      }
      return node;
    }

    // 本文と内側ifも構文だけを検査します。未定義変数等の実行時エラーはここでは調べません。
    function inspectChainSyntax(node){
      const branches = node.conditionalChain?.branches ?? [
        { startIndex:node.startIndex, condition:node.condition, bodyStartIndex:node.ifBodyStartIndex, endIndex:node.ifEndIndex, nestedIfs:node.ifNestedIfs },
        ...(node.hasElse ? [{ startIndex:node.elseIndex, condition:null, bodyStartIndex:node.elseBodyStartIndex, endIndex:node.elseEndIndex, nestedIfs:node.elseNestedIfs }] : [])
      ];
      for(const branch of branches){
        if(branch.condition !== null && !inspectConditionalExpressionSyntax(branch.condition,true)) return branch.startIndex;
        const nestedMap = new Map(branch.nestedIfs.map(child => [child.startIndex, child]));
        for(let index = branch.bodyStartIndex; index < branch.endIndex; index++){
          const nested = nestedMap.get(index);
          if(nested){
            const nestedCause = nested.loopKind ? null : inspectChainSyntax(nested);
            if(nestedCause !== null) return nestedCause;
            index = nested.endIndex;
            continue;
          }
          const code = executableLines[index].trim();
          const assignment = code.match(/^[A-Za-z_]\w*\s*=\s*(.+);$/);
          if(assignment && !inspectConditionalExpressionSyntax(assignment[1])) return index;
          const print = matchSimplePrintfStatement(code);
          if(print){
            const format = parsePrintfFormat(print[1]);
            const args = print[2] === undefined ? [] : splitArgs(print[2]);
            if(print[2] !== undefined && (!print[2].trim() || /,\s*$/.test(print[2]))) return index;
            if(!format.ok || args.length !== format.specifiers.length ||
               args.some(arg => !inspectConditionalExpressionSyntax(arg))) return index;
          }
        }
      }
      return null;
    }

    function parseIf(ifIndex, depth, allowElse){
      const structuralCode = codeOutsideStringAndLineComment(executableLines[ifIndex]).trim();
      const headerMatch = structuralCode.match(/^if\s*\((.*)\)\s*\{$/);
      if(!headerMatch){
        return depth > 1
          ? unsupportedNestedIfForm(structuralCode, ifIndex)
          : failure('if文の書き方を確認', '対応範囲を確定できないif文のため、処理全体は実行しません。', ifIndex);
      }
      if(needsLogicalParser(headerMatch[1]) && !isArrayReadCondition(headerMatch[1])){
        return failure('論理式の構文を確認', '未評価の右辺も含め、条件式の書き方を確認してください。', ifIndex);
      }
      if(containsExplicitCastCandidate(headerMatch[1]) && !inspectConditionalExpressionSyntax(headerMatch[1],true)){
        return failure('明示変換の構文を確認', '未選択側を含む不正・未対応のcast式があるため、if文全体は実行しません。', ifIndex);
      }
      if(containsArrayElementSyntax(headerMatch[1]) && !isArrayReadCondition(headerMatch[1])){
        return failure(
          'if条件での配列参照を確認',
          '不正な添字または式があるため、if文全体は実行しません。', ifIndex
        );
      }

      const ifBranch = parseBranch(ifIndex + 1, depth, ifIndex);
      if(!ifBranch.ok) return ifBranch;

      let elseIndex = -1;
      let elseHeaderCode = '';
      let combinedElseLine = false;
      const afterClose = ifBranch.closingCode.slice(1).trim();

      if(afterClose !== ''){
        if(!/^else\b/.test(afterClose)){
          return failure('閉じ波かっこを確認', 'if文の閉じ波かっこの後ろに未対応のコードがあります。外側のif文全体は実行しません。', ifBranch.endIndex);
        }
        elseIndex = ifBranch.endIndex;
        elseHeaderCode = afterClose;
        combinedElseLine = true;
      }else{
        const candidateIndex = nextSignificantLine(ifBranch.endIndex + 1, safeEndIndex + 1);
        if(candidateIndex <= safeEndIndex){
          const candidateCode = codeOutsideStringAndLineComment(executableLines[candidateIndex]).trim();
          if(/^else\b/.test(candidateCode)){
            elseIndex = candidateIndex;
            elseHeaderCode = candidateCode;
          }
        }
      }

      if(elseIndex < 0){
        return {
          ok:true,
          depth,
          startIndex:ifIndex,
          condition:headerMatch[1].trim(),
          ifBodyStartIndex:ifIndex + 1,
          ifEndIndex:ifBranch.endIndex,
          ifNestedIfs:ifBranch.nestedIfs,
          hasElse:false,
          endIndex:ifBranch.endIndex
        };
      }

      if(!allowElse){
        return failure(
          '入れ子のif〜elseは未対応',
          '入れ子のif文にelseを付ける形は現在未対応です。外側のif文全体は実行しません。', elseIndex
        );
      }

      if(/^else\s+if\b/.test(elseHeaderCode)){
        return parseConditionalChain(ifIndex, depth, headerMatch[1].trim(), ifBranch, elseIndex, elseHeaderCode);
      }

      if(!/^else\s*\{$/.test(elseHeaderCode)){
        return failure(
          'このelse付きif文は未対応',
          'elseには同じ行に開き波かっこを書いてください。波かっこの省略、次の行に開き波かっこを書く形は実行しません。', elseIndex
        );
      }

      const elseBranch = parseBranch(elseIndex + 1, depth, elseIndex);
      if(!elseBranch.ok) return elseBranch;
      const afterElseIndex = nextSignificantLine(elseBranch.endIndex + 1, safeEndIndex + 1);
      if(afterElseIndex <= safeEndIndex && /^else\b/.test(codeOutsideStringAndLineComment(executableLines[afterElseIndex]).trim())){
        return failure('elseの位置を確認', 'elseは条件チェーンの最後に1回だけ書いてください。if文全体は実行しません。', afterElseIndex);
      }
      if(elseBranch.closingCode !== '}'){
        return failure(
          '閉じ波かっこを確認',
          'else文の終わりを安全に確定できないため、外側のif文全体は実行しません。', elseBranch.endIndex
        );
      }

      return {
        ok:true,
        depth,
        startIndex:ifIndex,
        condition:headerMatch[1].trim(),
        ifBodyStartIndex:ifIndex + 1,
        ifEndIndex:ifBranch.endIndex,
        ifNestedIfs:ifBranch.nestedIfs,
        hasElse:true,
        elseIndex,
        elseBodyStartIndex:elseIndex + 1,
        elseEndIndex:elseBranch.endIndex,
        elseNestedIfs:elseBranch.nestedIfs,
        combinedElseLine,
        endIndex:elseBranch.endIndex
      };
    }

    const node = parseIf(startIndex, 1, true);
    if(node.ok) node.allowArrayRead = options.allowArrayRead === true && !node.conditionalChain;
    return node;
  }

  function describeNestedIfBoundaries(node){
    if(!node.hasElse){
      addAnalysis(analysis, node.ifEndIndex + 1, '入れ子のif文の処理範囲の終わりです。外側の処理へ戻ります。');
      return;
    }

    if(node.combinedElseLine){
      addAnalysis(analysis, node.ifEndIndex + 1, '入れ子のif側の終わりと、else側の始まりです。');
    }else{
      addAnalysis(analysis, node.ifEndIndex + 1, '入れ子のif側の処理範囲の終わりです。');
      for(let gapIndex = node.ifEndIndex + 1; gapIndex < node.elseIndex; gapIndex++){
        processSimpleLine(lines[gapIndex], gapIndex, true);
      }
      addAnalysis(analysis, node.elseIndex + 1, '入れ子のif文の条件が成立しなかったときに実行する、else側の始まりです。');
    }

    addAnalysis(analysis, node.elseEndIndex + 1, '入れ子のif〜else文の処理範囲の終わりです。外側の処理へ戻ります。');
  }

  function describeOuterIfBoundaries(node){
    if(!node.hasElse){
      addAnalysis(analysis, node.endIndex + 1, 'if文の処理範囲の終わりです。');
      return;
    }

    if(node.combinedElseLine){
      addAnalysis(analysis, node.ifEndIndex + 1, 'if側の終わりと、else側の始まりです。');
    }else{
      addAnalysis(analysis, node.ifEndIndex + 1, 'if側の処理範囲の終わりです。');
      for(let gapIndex = node.ifEndIndex + 1; gapIndex < node.elseIndex; gapIndex++){
        processSimpleLine(lines[gapIndex], gapIndex, true);
      }
      addAnalysis(analysis, node.elseIndex + 1, 'if文の条件が成立しなかったときに実行する、else側の始まりです。');
    }
    addAnalysis(analysis, node.elseEndIndex + 1, 'if〜else文の処理範囲の終わりです。');
  }

  function describeConditionalChainBoundaries(node){
    const branches = node.conditionalChain.branches;
    branches.forEach((branch, index) => {
      if(index > 0){
        addAnalysis(analysis, branch.startIndex + 1, branch.branchKind === 'else'
          ? 'それまでの条件がすべて不成立だった場合のelse側の始まりです。'
          : '前の条件が不成立だった場合にだけ評価するelse ifの条件です。');
        for(let gap = branches[index - 1].endIndex + 1; gap < branch.startIndex; gap++){
          processSimpleLine(lines[gap], gap, true);
        }
      }
      addAnalysis(analysis, branch.endIndex + 1, index === branches.length - 1
        ? `条件チェーンの終わりです。${node.depth > 1 ? '外側の処理へ戻ります。' : ''}`
        : 'この分岐の処理範囲の終わりです。');
    });
  }

  function describeIfBoundaries(node){
    if(node.conditionalChain){
      describeConditionalChainBoundaries(node);
      return;
    }
    if(node.depth > 1){
      describeNestedIfBoundaries(node);
    }else{
      describeOuterIfBoundaries(node);
    }
  }

  // 構文検査済みのチェーンを先頭から評価し、最初のtrueで終了します。
  function executeConditionalChain(node, context){
    const branches = node.conditionalChain.branches;
    const conditionCount = branches.filter(branch => branch.branchKind !== 'else').length;
    const hasFallbackElse = branches.at(-1).branchKind === 'else';
    const evaluatedConditions = [];
    function skipBranch(branch, reason){
      addAnalysis(analysis, branch.startIndex + 1, reason);
      markSkippedIfBranch(branch.bodyStartIndex, branch.endIndex, branch.nestedIfs, reason,
        '外側の分岐が選択されなかったため、この入れ子のif文は評価されませんでした。');
    }
    for(let index = 0; index < branches.length; index++){
      const branch = branches[index];
      const lineNo = branch.startIndex + 1;
      if(branch.branchKind !== 'else'){
        const evaluated = evaluateExpression(branch.condition, variables, resolveArrayRead, variableTypes);
        if(!evaluated.ok){
          if(needsLogicalParser(branch.condition) || containsArrayElementSyntax(branch.condition) || containsExplicitCastCandidate(branch.condition) || containsMathFunctionCandidate(branch.condition)) expressionFailureIndex=branch.startIndex;
          addAnalysis(analysis, lineNo, `条件チェーンの条件を評価できませんでした。${context.stopOnRuntimeError ? 'プログラムの実行を停止します。' : '残りの分岐は実行しません。'}`);
          addHint(hints, lineNo, 'if文の条件を評価できません', escapeHtml(evaluated.error));
          warningLines.add(lineNo);
          addStep(lineNo, '条件チェーンの条件を評価できないため、残りの分岐は実行しません。');
          if(context.stopOnRuntimeError || expressionFailureIndex !== null){
            return { status:'execution-stopped', stopKind:'runtime-error', stopIndex:branch.startIndex,
              reason:`${context.insideWhile ? 'while文' : 'for文'}内のif文で実行を停止したため、この行は実行されませんでした。` };
          }
          branches.slice(index).forEach(rest => skipBranch(rest, '条件を評価できなかったため、この分岐は実行されませんでした。'));
          describeIfBoundaries(node);
          return { status:'normal' };
        }
        trace?.condition(evaluated);
        const conditionMet = evaluated.value !== 0;
        evaluatedConditions.push({lineNo, condition:branch.condition, result:conditionMet,
          selected:conditionMet ? branch.branchKind : '次の分岐'});
        const nextCondition = index + 1 < conditionCount;
        const comparison = evaluated.comparison;
        const decision = {
          kind:'if', depth:node.depth, condition:branch.condition,
          ...expressionMetadata(evaluated),
          ...(comparison?.conversionNote ? {conversionNote:comparison.conversionNote} : {}),
          comparison:comparison ? {
            left:{ source:comparison.leftSource, value:comparison.leftValue, display:comparison.leftDisplay },
            operator:comparison.operator,
            right:{ source:comparison.rightSource, value:comparison.rightValue, display:comparison.rightDisplay }
          } : null,
          evaluatedValue:evaluated.value, evaluatedDisplay:displayScalarValue(evaluated.value, evaluated.type),
          result:conditionMet,
          selected:conditionMet ? branch.branchKind : (nextCondition ? 'next' : (hasFallbackElse ? 'else' : 'none')),
          skipped:conditionMet ? (index + 1 < branches.length ? 'remaining' : null) : branch.branchKind,
          chainIndex:index, chainLength:conditionCount, branchKind:branch.branchKind, hasFallbackElse,
          chainStartLine:node.startIndex + 1
        };
        const explanation = conditionMet ? 'この分岐を選択し、残りの条件は評価しません。'
          : nextCondition ? 'この分岐は通らず、次の条件へ進みます。'
          : hasFallbackElse ? 'すべての条件が不成立だったため、else側を実行します。'
          : 'すべての条件が不成立だったため、条件チェーンの後へ進みます。';
        addAnalysis(analysis, lineNo, `${branch.branchKind === 'if' ? 'IF' : 'ELSE IF'}の条件 <code>${escapeHtml(branch.condition)}</code> を判定しました。${explanation}`);
        addStep(lineNo, `${escapeHtml(branch.condition)}を判定しました。<br>${explanation}`, true, resultArrayViews(evaluated), decision);
        if(!conditionMet){
          markSkippedIfBranch(branch.bodyStartIndex, branch.endIndex, branch.nestedIfs,
            'この条件が不成立だったため、この行は実行されませんでした。',
            '外側の分岐が選択されなかったため、この入れ子のif文は評価されませんでした。');
          continue;
        }
      }
      const branchResult = executeIfBranch(branch.bodyStartIndex, branch.endIndex, branch.nestedIfs,
        {...context, breakConditions:[...(context.breakConditions || []), ...evaluatedConditions.map(item =>
          ({...item, ...(branch.branchKind === 'else' ? {selected:'else'} : {})}))]});
      if(branchResult.status !== 'normal') return branchResult;
      branches.slice(index + 1).forEach(rest => skipBranch(rest,
        '先の分岐が選択されたため、この条件・本文は評価・実行されませんでした。'));
      break;
    }
    describeIfBoundaries(node);
    return { status:'normal' };
  }

  function executeIfNode(node, context = {}){
    context = {...context, allowArrayRead:node.allowArrayRead === true};
    if(node.conditionalChain) return executeConditionalChain(node, context);
    const stopOnRuntimeError = context.stopOnRuntimeError === true;
    const parentLoopLabel = context.insideWhile === true ? 'while文' : 'for文';
    const nested = node.depth > 1;
    const lineNo = node.startIndex + 1;
    const result = evaluateExpression(node.condition, variables, resolveArrayRead, variableTypes);

    if(!result.ok){
      if(needsLogicalParser(node.condition) || containsArrayElementSyntax(node.condition) || containsExplicitCastCandidate(node.condition) || containsMathFunctionCandidate(node.condition)) expressionFailureIndex=node.startIndex;
      const skippedTarget = node.hasElse ? 'if側とelse側の処理' : '中の処理';
      if(stopOnRuntimeError || expressionFailureIndex !== null){
        addAnalysis(analysis, lineNo, `${nested ? '入れ子の' : ''}if文の条件 <code>${escapeHtml(node.condition)}</code> を評価できませんでした。${skippedTarget}は実行せず、プログラムの実行を停止します。`);
        addHint(hints, lineNo, `${nested ? '入れ子の' : ''}if文の条件を評価できません`, escapeHtml(result.error));
        warningLines.add(lineNo);
        addStep(lineNo, `${nested ? '入れ子の' : ''}if文の条件を評価できないため、プログラムの実行を停止します。`, false, (result.access || result.arrayAccess) ? [makeArrayView(result.access || result.arrayAccess)] : []);
        return {
          status:'execution-stopped',
          stopKind:'runtime-error',
          stopIndex:node.startIndex,
          reason:`${parentLoopLabel}内のif文で実行を停止したため、この行は実行されませんでした。`
        };
      }

      const scopePrefix = nested ? '入れ子の' : '';
      if(nested){
        addAnalysis(analysis, lineNo, `入れ子のif文の条件 <code>${escapeHtml(node.condition)}</code> を評価できませんでした。${skippedTarget}は実行せず、外側の処理へ戻ります。`);
      }else{
        const outerSkippedTarget = node.hasElse ? 'if側とelse側' : normalized ? 'ifの本体' : '波かっこの中';
        addAnalysis(analysis, lineNo, `if文の条件 <code>${escapeHtml(node.condition)}</code> を評価できませんでした。${outerSkippedTarget}の処理は実行しません。`);
      }
      addHint(hints, lineNo, `${scopePrefix}if文の条件を評価できません`, escapeHtml(result.error));
      warningLines.add(lineNo);
      addStep(lineNo, `${scopePrefix}if文の条件を評価できなかったため、${node.hasElse ? 'if側とelse側' : '中'}の処理は実行しません。${nested ? '外側の処理へ戻ります。' : ''}`);
      markSkippedIfBranch(
        node.ifBodyStartIndex,
        node.ifEndIndex,
        node.ifNestedIfs,
        `${scopePrefix}if文の条件を評価できなかったため、この行は実行されませんでした。`,
        '外側のif文の条件を評価できなかったため、この入れ子のif文は評価されませんでした。'
      );
      if(node.hasElse){
        markSkippedIfBranch(
          node.elseBodyStartIndex,
          node.elseEndIndex,
          node.elseNestedIfs,
          nested
            ? '入れ子のif文の条件を評価できなかったため、else側のこの行は実行されませんでした。'
            : 'if文の条件を評価できなかったため、else文の中も実行されませんでした。',
          '外側のif文の条件を評価できなかったため、else側の入れ子のif文は評価されませんでした。'
        );
      }
    }else{
      trace?.condition(result);
      const conditionMet = result.value !== 0;
      // 判定済みの値をLiteへ渡します。表示側で説明文を再解析しません。
      const comparison = result.comparison;
      const branchDecision = {
        kind:'if',
        ...expressionMetadata(result),
        depth:node.depth,
        condition:node.condition,
        ...(comparison?.conversionNote ? {conversionNote:comparison.conversionNote} : {}),
        comparison:comparison ? {
          left:{ source:comparison.leftSource, value:comparison.leftValue, display:comparison.leftDisplay },
          operator:comparison.operator,
          right:{ source:comparison.rightSource, value:comparison.rightValue, display:comparison.rightDisplay }
        } : null,
        evaluatedValue:result.value,
        evaluatedDisplay:displayScalarValue(result.value, result.type),
        result:conditionMet,
        selected:conditionMet ? 'if' : (node.hasElse ? 'else' : 'none'),
        skipped:conditionMet ? (node.hasElse ? 'else' : null) : 'if'
      };
      const conditionExplanation = result.comparison
        ? describeComparison(result)
        : `${escapeHtml(result.readable)} を計算した結果は ${result.value} です。C言語では0以外を条件成立、0を条件不成立として扱います。`;
      const nestedBranchExplanation = node.hasElse
        ? (conditionMet
          ? '条件が成立したため、if側の処理を実行し、else側は実行しません。'
          : '条件が成立しなかったため、if側は実行せず、else側の処理を実行します。')
        : (conditionMet
          ? '条件が成立したため、中の処理を実行します。'
          : '条件が成立しなかったため、中の処理は実行しません。');
      const outerBranchExplanation = node.hasElse
        ? (conditionMet
          ? 'if側の処理を実行し、else側は実行しません。'
          : 'if側は実行せず、else側の処理を実行します。')
        : normalized ? (conditionMet ? 'ifの本体を実行します。' : 'ifの本体は実行しません。')
          : (conditionMet ? '波かっこの中の処理を実行します。' : '波かっこの中の処理は実行しません。');
      if(nested){
        addAnalysis(analysis, lineNo, `入れ子のif文の条件 <code>${escapeHtml(node.condition)}</code> を判定しました。${conditionExplanation}${nestedBranchExplanation}`);
        addStep(lineNo, `入れ子のif文の条件 ${escapeHtml(node.condition)} を判定しました。${nestedBranchExplanation}`, true, resultArrayViews(result), branchDecision);
      }else{
        addAnalysis(analysis, lineNo, `${conditionExplanation}${outerBranchExplanation}`);
        const stepExplanation = node.hasElse
          ? (conditionMet
            ? '条件が成立したため、if文の中へ進みます。else文の中は実行しません。'
            : '条件が成立しなかったため、if文の中は実行せず、else文の中へ進みます。')
          : (conditionMet ? '条件が成立したため、if文の中へ進みます。' : '条件が成立しなかったため、if文の中は実行しません。');
        addStep(lineNo, `${escapeHtml(node.condition)}を判定しました。<br>${stepExplanation}`, true, resultArrayViews(result), branchDecision);
      }

      const branchContext = {...context, breakConditions:[...(context.breakConditions || []),
        {lineNo, condition:node.condition, result:conditionMet, selected:conditionMet ? 'if' : 'else'}]};
      if(conditionMet){
        const branchResult = executeIfBranch(node.ifBodyStartIndex, node.ifEndIndex, node.ifNestedIfs, branchContext);
        if(branchResult.status !== 'normal') return branchResult;
        if(node.hasElse){
          markSkippedIfBranch(
            node.elseBodyStartIndex,
            node.elseEndIndex,
            node.elseNestedIfs,
            nested
              ? '入れ子のif文の条件が成立したため、else側のこの行は実行されませんでした。'
              : 'if文の条件が成立したため、else文の中は実行されませんでした。',
            '外側の分岐が選択されなかったため、この入れ子のif文は評価されませんでした。'
          );
        }
      }else{
        markSkippedIfBranch(
          node.ifBodyStartIndex,
          node.ifEndIndex,
          node.ifNestedIfs,
          nested
            ? '入れ子のif文の条件が成立しなかったため、この行は実行されませんでした。'
            : 'if文の条件が成立しなかったため、この行は実行されませんでした。',
          '外側の分岐が選択されなかったため、この入れ子のif文は評価されませんでした。'
        );
        if(node.hasElse){
          const branchResult = executeIfBranch(node.elseBodyStartIndex, node.elseEndIndex, node.elseNestedIfs, branchContext);
          if(branchResult.status !== 'normal') return branchResult;
        }
      }
    }

    describeIfBoundaries(node);
    return { status:'normal' };
  }

  function executeIfBranch(startIndex, endIndex, nestedIfs, context = {}){
    const parentLoopLabel = context.insideWhile === true ? 'while文' : 'for文';
    const nestedIfMap = new Map(nestedIfs.map(node => [node.startIndex, node]));
    for(let index = startIndex; index < endIndex; index++){
      const nestedIf = nestedIfMap.get(index);
      if(nestedIf){
        const nestedResult = nestedIf.loopKind ? executeNestedLoop(nestedIf) : executeIfNode(nestedIf, context);
        if(nestedResult.status !== 'normal') return nestedResult;
        index = nestedIf.endIndex;
        continue;
      }
      const simpleResult = processSimpleLine(
        lines[index],
        index,
        true,
        context.insideFor === true,
        context.insideWhile === true,
        context.allowArrayRead === true,
        context.loopControl ? {...context.loopControl, conditions:context.breakConditions || []} : null
      );
      if(simpleResult?.status === 'break') return simpleResult;
      if(simpleResult === 'program-ended'){
        return { status:'program-ended', stopIndex:index };
      }
      if(simpleResult === 'scanf-error') return scanfControlStop(index);
      if(simpleResult === 'execution-error' || simpleResult === 'array-error'){
        return {
          status:'execution-stopped',
          stopKind:'runtime-error',
          stopIndex:index,
          reason:`${parentLoopLabel}内のif文で実行を停止したため、この行は実行されませんでした。`
        };
      }
    }
    return { status:'normal' };
  }

  function markSkippedIfBranch(startIndex, endIndex, nestedIfs, reason, nestedReason){
    const nestedIfMap = new Map(nestedIfs.map(node => [node.startIndex, node]));
    for(let index = startIndex; index < endIndex; index++){
      const nestedIf = nestedIfMap.get(index);
      if(nestedIf){
        addAnalysis(analysis, nestedIf.startIndex + 1, nestedReason);
        if(nestedIf.loopKind){
          markSkippedIfBody(nestedIf.startIndex + 1,nestedIf.endIndex + 1,false,reason);
          index = nestedIf.endIndex;
          continue;
        }
        if(nestedIf.conditionalChain){
          for(const branch of nestedIf.conditionalChain.branches){
            if(branch.startIndex !== nestedIf.startIndex) addAnalysis(analysis, branch.startIndex + 1, nestedReason);
            markSkippedIfBody(branch.bodyStartIndex, branch.endIndex, false, reason);
          }
          describeIfBoundaries(nestedIf);
          index = nestedIf.endIndex;
          continue;
        }
        markSkippedIfBody(nestedIf.ifBodyStartIndex, nestedIf.ifEndIndex, false, reason);
        if(nestedIf.hasElse){
          markSkippedIfBody(nestedIf.elseBodyStartIndex, nestedIf.elseEndIndex, false, reason);
        }
        describeNestedIfBoundaries(nestedIf);
        index = nestedIf.endIndex;
        continue;
      }
      markSkippedLine(index, reason);
    }
  }

  // 波かっこなしif文が制御する「1文」の終わりを探します。
  // 制御対象も波かっこなしif文なら、その内側の制御対象までたどります。
  function findControlledStatementEnd(startIndex){
    let statementIndex = startIndex;
    while(statementIndex < lines.length && executableLines[statementIndex].trim() === ''){
      statementIndex++;
    }
    if(statementIndex >= lines.length) return lines.length - 1;

    const structuralCode = codeOutsideStringAndLineComment(executableLines[statementIndex]).trim();
    const inlineBody = inlineIfBodyCode(structuralCode);
    if(structuralCode === '{' || inlineBody === '{'){
      return findIfBlock(statementIndex).endIndex;
    }

    if(/^if\s*\(/.test(structuralCode)){
      let trueEndIndex = statementIndex;
      if(inlineBody === ''){
        let controlledIndex = statementIndex + 1;
        while(controlledIndex < lines.length && executableLines[controlledIndex].trim() === ''){
          controlledIndex++;
        }
        const controlledCode = controlledIndex < lines.length
          ? codeOutsideStringAndLineComment(executableLines[controlledIndex]).trim()
          : '';
        if(controlledCode === '{') return findIfBlock(controlledIndex).endIndex;
        trueEndIndex = findControlledStatementEnd(statementIndex + 1);
      }
      let elseIndex = trueEndIndex + 1;
      while(elseIndex < lines.length && executableLines[elseIndex].trim() === ''){
        elseIndex++;
      }
      if(elseIndex >= lines.length) return trueEndIndex;

      const elseCode = codeOutsideStringAndLineComment(executableLines[elseIndex]).trim();
      if(!/^else\b/.test(elseCode)) return trueEndIndex;
      if(/^else\s+if\s*\(/.test(elseCode)){
        return findControlledIfEnd(elseIndex);
      }
      if(/^else\s*\{/.test(elseCode)) return findIfBlock(elseIndex).endIndex;
      if(elseCode.replace(/^else\b/, '').trim() !== '') return elseIndex;
      return findControlledStatementEnd(elseIndex + 1);
    }

    return statementIndex;
  }

  // else if の行をif文の開始行として扱い、後続のelseも含めて探します。
  function findControlledIfEnd(ifIndex, structuralCodeOverride = null){
    const structuralCode = structuralCodeOverride ?? codeOutsideStringAndLineComment(executableLines[ifIndex]).trim();
    const ifCode = structuralCode.replace(/^else\s+/, '');
    const inlineBody = inlineIfBodyCode(ifCode);
    if(inlineBody === '{') return findIfBlock(ifIndex).endIndex;

    let trueEndIndex = ifIndex;
    if(inlineBody === ''){
      let controlledIndex = ifIndex + 1;
      while(controlledIndex < lines.length && executableLines[controlledIndex].trim() === ''){
        controlledIndex++;
      }
      if(controlledIndex < lines.length &&
         codeOutsideStringAndLineComment(executableLines[controlledIndex]).trim() === '{'){
        return findIfBlock(controlledIndex).endIndex;
      }
      trueEndIndex = findControlledStatementEnd(ifIndex + 1);
    }
    let elseIndex = trueEndIndex + 1;
    while(elseIndex < lines.length && executableLines[elseIndex].trim() === ''){
      elseIndex++;
    }
    if(elseIndex >= lines.length) return trueEndIndex;

    const elseCode = codeOutsideStringAndLineComment(executableLines[elseIndex]).trim();
    if(!/^else\b/.test(elseCode)) return trueEndIndex;
    if(/^else\s+if\s*\(/.test(elseCode)) return findControlledIfEnd(elseIndex);
    if(/^else\s*\{/.test(elseCode)) return findIfBlock(elseIndex).endIndex;
    if(elseCode.replace(/^else\b/, '').trim() !== '') return elseIndex;
    return findControlledStatementEnd(elseIndex + 1);
  }

  // 未対応のelseが制御する1文またはブロックの終わりを探します。
  function findElseControlledStatementEnd(elseIndex){
    const structuralCode = codeOutsideStringAndLineComment(executableLines[elseIndex]).trim();
    const elsePosition = structuralCode.search(/\belse\b/);
    if(elsePosition < 0) return elseIndex;

    const elseCode = structuralCode.slice(elsePosition).trim();
    if(/^else\s+if\s*\(/.test(elseCode)){
      return findControlledIfEnd(elseIndex, elseCode);
    }

    const inlineBody = elseCode.replace(/^else\b/, '').trim();
    if(bracesOutsideString(inlineBody).includes('{')){
      return findIfBlock(elseIndex).endIndex;
    }
    if(inlineBody !== ''){
      if(unsupportedControlInfo(inlineBody)){
        return findUnsupportedControlRange(elseIndex, inlineBody).endIndex;
      }
      return elseIndex;
    }

    const bodyStartIndex = nextSignificantLine(elseIndex + 1);
    if(bodyStartIndex >= executionEndIndex) return elseIndex;
    return findUnsupportedControlledStatementEnd(bodyStartIndex);
  }

  function nextSignificantLine(startIndex, endIndexExclusive = executionEndIndex){
    let index = startIndex;
    while(index < endIndexExclusive && executableLines[index].trim() === ''){
      index++;
    }
    return index;
  }

  // 未対応構文の波かっこを数え、本文の終わりを安全側で特定します。
  function findBracedUnsupportedBlock(startIndex){
    let depth = 0;
    let opened = false;

    for(let index = startIndex; index < executionEndIndex; index++){
      for(const brace of bracesOutsideString(executableLines[index])){
        if(brace === '{'){
          depth++;
          opened = true;
        }else if(opened){
          depth--;
        }
      }
      if(opened && depth === 0) return { endIndex:index, closed:true };
    }

    return { endIndex:Math.max(startIndex, executionEndIndex - 1), closed:false };
  }

  function unsupportedControlInfo(structuralCode){
    if(/^for\s*\(/.test(structuralCode)) return { keyword:'for', label:'for文' };
    if(/^while\s*\(/.test(structuralCode)) return { keyword:'while', label:'while文' };
    if(/^switch\s*\(/.test(structuralCode)) return { keyword:'switch', label:'switch文' };
    if(/^do\b/.test(structuralCode)) return { keyword:'do', label:'do while文' };
    return null;
  }

  function findUnsupportedControlledStatementEnd(startIndex){
    if(startIndex >= executionEndIndex) return executionEndIndex - 1;

    const structuralCode = codeOutsideStringAndLineComment(executableLines[startIndex]).trim();
    if(unsupportedControlInfo(structuralCode)){
      return findUnsupportedControlRange(startIndex).endIndex;
    }
    if(/^if\s*\(/.test(structuralCode)) return findControlledStatementEnd(startIndex);
    if(structuralCode.startsWith('{')) return findBracedUnsupportedBlock(startIndex).endIndex;
    return startIndex;
  }

  function findUnsupportedControlRange(startIndex, structuralCodeOverride = null){
    const structuralCode = structuralCodeOverride ?? codeOutsideStringAndLineComment(executableLines[startIndex]).trim();
    const control = unsupportedControlInfo(structuralCode);
    if(!control) return { endIndex:startIndex, closed:true };

    if(control.keyword === 'do'){
      const inlineBody = structuralCode.replace(/^do\b/, '').trim();
      let bodyEndIndex = startIndex;
      let closed = true;

      if(inlineBody.startsWith('{')){
        const block = findBracedUnsupportedBlock(startIndex);
        bodyEndIndex = block.endIndex;
        closed = block.closed;
      }else if(inlineBody === ''){
        const bodyStartIndex = nextSignificantLine(startIndex + 1);
        if(bodyStartIndex < executionEndIndex){
          if(codeOutsideStringAndLineComment(executableLines[bodyStartIndex]).trim().startsWith('{')){
            const block = findBracedUnsupportedBlock(bodyStartIndex);
            bodyEndIndex = block.endIndex;
            closed = block.closed;
          }else{
            bodyEndIndex = findUnsupportedControlledStatementEnd(bodyStartIndex);
          }
        }
      }

      const terminatorIndex = nextSignificantLine(bodyEndIndex + 1);
      if(terminatorIndex < executionEndIndex){
        const terminatorCode = codeOutsideStringAndLineComment(executableLines[terminatorIndex]).trim();
        if(/^while\s*\(/.test(terminatorCode) && inlineUnsupportedControlBodyCode(terminatorCode) === ';'){
          bodyEndIndex = terminatorIndex;
        }
      }

      return { endIndex:bodyEndIndex, closed };
    }

    if(bracesOutsideString(executableLines[startIndex]).includes('{')){
      return findBracedUnsupportedBlock(startIndex);
    }

    const inlineBody = inlineUnsupportedControlBodyCode(structuralCode);
    if(inlineBody && inlineBody !== ';'){
      if(inlineBody.startsWith('{')) return findBracedUnsupportedBlock(startIndex);
      return { endIndex:startIndex, closed:true };
    }
    if(inlineBody === ';') return { endIndex:startIndex, closed:true };

    const bodyStartIndex = nextSignificantLine(startIndex + 1);
    if(bodyStartIndex >= executionEndIndex) return { endIndex:startIndex, closed:false };

    const bodyCode = codeOutsideStringAndLineComment(executableLines[bodyStartIndex]).trim();
    if(bodyCode.startsWith('{')) return findBracedUnsupportedBlock(bodyStartIndex);
    return { endIndex:findUnsupportedControlledStatementEnd(bodyStartIndex), closed:true };
  }

  function warnUnsupportedControl(startIndex, range, control){
    const lineNo = startIndex + 1;
    const message = `${control.label}は現在未対応です。制御対象の処理全体は実行しません。`;
    addAnalysis(analysis, lineNo, message);
    addHint(hints, lineNo, `${control.label}は未対応`, message);
    warningLines.add(lineNo);
    addSkippedLineWarnings(startIndex, executableLines[startIndex].trim());

    for(let index = startIndex + 1; index <= range.endIndex && index < executionEndIndex; index++){
      const trimmed = executableLines[index].trim();
      if(trimmed === ''){
        processSimpleLine(lines[index], index, true);
      }else{
        addAnalysis(analysis, index + 1, `未対応の${control.label}に含まれるため、この行は実行されませんでした。`);
        addSkippedLineWarnings(index, trimmed);
      }
    }

    if(!range.closed){
      addHint(hints, lineNo, '制御構文の終わりを確認', `${control.label}の処理範囲を最後まで確認できないため、以降の実行を安全側で停止しました。`);
    }
  }

  // main直下whileの本体全体を、最初の条件判定より前に検査します。
  function inspectSupportedWhile(startIndex, postTest = null, options = {}){
    const range = postTest || findUnsupportedControlRange(startIndex);
    const safeEndIndex = Math.min(range.endIndex, Math.max(startIndex, executionEndIndex - 1));
    const structuralCode = codeOutsideStringAndLineComment(executableLines[startIndex]).trim();
    const header = postTest ? {ok:true, condition:postTest.condition} : parseWhileHeader(structuralCode);
    const bodyStartIndex = postTest?.bodyStartIndex ?? startIndex + 1;
    const bodyEndIndex = postTest?.bodyEndIndex ?? safeEndIndex;
    const bodyItems = [];

    function failure(message, title = 'while文は未対応', causeIndex = startIndex){
      return {
        ok:false,
        title,
        message,
        causeIndex,
        endIndex:safeEndIndex,
        closed:range.closed
      };
    }

    if(!header.ok){
      return failure(`${header.error} C言語として正しい形であっても、現在のVisualizerの対応範囲外である場合は実行しません。`);
    }
    if((needsLogicalParser(header.condition) || containsArrayElementSyntax(header.condition)) && !isArrayReadCondition(header.condition)){
      return failure('条件式の演算子や添字を確認してください。', 'while条件の構文を確認');
    }
    if(!range.closed){
      return failure('while文を閉じる波かっこを確認できないため、条件判定を含めて実行しません。', 'while文の終わりを確認');
    }

    function validateIfSimpleStatement(index, structuralBodyCode){
      const trimmed = executableLines[index].trim();
      function invalid(title, message){
        return { ok:false, title, message };
      }

      if(hasMultipleStatementsOnOneLine(trimmed)){
        return invalid(
          'if分岐内の改行を確認',
          'while文内のif分岐に1行で複数の文があります。while文全体を部分実行せず、条件判定前に停止します。'
        );
      }
      if(/^int\b/.test(structuralBodyCode)){
        return invalid(
          'if分岐内の変数宣言は未対応',
          'while文内のif側・else側で変数を宣言する形は現在未対応です。while文全体を実行しません。'
        );
      }
      if(parseVariableUpdate(structuralBodyCode, true)) return { ok:true };
      if(/\+=|-=|\+\+|--/.test(structuralBodyCode)){
        return invalid(
          'if分岐内の更新文の形式を確認',
          '分岐内では単独の ++ / -- と、数値リテラルまたは変数を右辺とする += / -= を使用できます。while文全体を実行しません。'
        );
      }

      const looksLikePrintf = /^printf\b/.test(structuralBodyCode);
      const printfMatch = looksLikePrintf ? matchSimplePrintfStatement(trimmed) : null;
      if(looksLikePrintf && (!printfMatch || printfMatch[1].includes('%%'))){
        return invalid(
          'if分岐内のprintfは未対応',
          'while文内のif側・else側に、既存の単純printfとして安全に実行できない文があります。while文全体を実行しません。'
        );
      }

      const supportedSimpleStatement =
        /^break\s*;$/.test(structuralBodyCode) ||
        /^return\s+0\s*;$/.test(structuralBodyCode) ||
        /^[A-Za-z_]\w*\s*=\s*.+;$/.test(structuralBodyCode) ||
        printfMatch !== null ||
        (containsArrayElementSyntax(structuralBodyCode) && isSupportedArrayStatement(trimmed));
      if(!supportedSimpleStatement){
        return invalid(
          'if分岐内の文は未対応',
          'while文内のif側・else側に、現在実行できない文があります。while文全体を部分実行せず、条件判定前に停止します。'
        );
      }
      return { ok:true };
    }

    for(let index = bodyStartIndex; index < bodyEndIndex; index++){
      const trimmed = executableLines[index].trim();
      const structuralBodyCode = codeOutsideStringAndLineComment(executableLines[index]).trim();
      if(structuralBodyCode === ''){
        bodyItems.push({ type:'simple', index });
        continue;
      }

      if(hasMultipleStatementsOnOneLine(trimmed)){
        return failure('while文の本体に1行で複数の文が書かれています。本体を部分実行せず、条件判定前に停止します。', 'while文本体の改行を確認', index);
      }
      if(/^(?:do|for|while)\b/.test(structuralBodyCode)){
        const nested = inspectNestedLoop(index,{...options,integrated:true,containerEndIndex:bodyEndIndex-1,
          mixedDepth:(options.mixedDepth || 1)+1,forDepth:options.forDepth || 0});
        if(!nested.ok) return failure(nested.message,nested.title,nested.causeIndex);
        bodyItems.push({type:'loop',node:nested});
        index = nested.endIndex;
        continue;
      }
      if(/^if\b/.test(structuralBodyCode)){
        const ifNode = inspectSupportedIf(index, {
          ...options,
          containerEndIndex:bodyEndIndex-1,
          integrated:options.integrated || !!postTest,
          forDepth:options.forDepth,
          allowArrayRead:true,
          validateSimpleStatement:validateIfSimpleStatement
        });
        if(!ifNode.ok){
          return failure(ifNode.message, ifNode.title, ifNode.causeIndex);
        }
        if(ifNode.endIndex >= bodyEndIndex){
          return failure(
            'while文内のif文の終わりを外側whileの本体内で確認できません。while文全体を実行しません。',
            'while文内ifの閉じ波かっこを確認',
            index
          );
        }
        bodyItems.push({ type:'if', node:ifNode });
        index = ifNode.endIndex;
        continue;
      }
      if(/^else\b/.test(structuralBodyCode)){
        return failure('対応するif文を安全に確定できないelseがあります。while文全体を実行しません。', 'このelse付きif文は未対応', index);
      }
      if(parseArrayPostfix(trimmed)){
        bodyItems.push({type:'simple',index});
        continue;
      }
      if(isScanfStatementCandidate(structuralBodyCode)){
        if(!parseScanfStatement(trimmed, true)){
          return failure(SCANF_FORMAT_HINT, 'scanfの形式を確認', index);
        }
        bodyItems.push({type:'simple',index});
        continue;
      }
      if((postTest ? /^(?:int|float|double|char)\b/ : /^int\b/).test(structuralBodyCode)){
        return failure('while文の本体内で変数を宣言する形は現在未対応です。while文全体を実行しません。', 'while文内の変数宣言は未対応', index);
      }
      const arrayStatement = inspectLoopArrayStatement(trimmed, structuralBodyCode, 'while');
      if(!arrayStatement.ok) return failure(arrayStatement.message, arrayStatement.title, index);
      if(/^continue\b/.test(structuralBodyCode)){
        return failure('while文の本体内にcontinueがあります。現在のVisualizerではcontinueに対応していないため、while文全体を実行しません。', 'continueは未対応', index);
      }

      const nestedControl = unsupportedControlInfo(structuralBodyCode);
      if(nestedControl){
        return failure(`while文の本体内に${nestedControl.label}があります。現在のVisualizerでは、この制御構造をwhile文内で実行できないため、while文全体を実行しません。`, 'while文内の制御構造は未対応', index);
      }
      if(bracesOutsideString(executableLines[index]).length > 0){
        return failure('while文の本体内に、現在のVisualizerでは実行できないブロック構造があります。while文全体を実行しません。', 'while文内のブロックは未対応', index);
      }

      const variableUpdate = parseVariableUpdate(structuralBodyCode, true);
      if(/\+\+|--/.test(structuralBodyCode) && variableUpdate === null){
        return failure('while文の本体に、式中で副作用を利用する++ / --があります。現在は単独更新文だけに対応しているため、while文全体を実行しません。', '式中の++・--は未対応', index);
      }

      const looksLikePrintf = /^printf\b/.test(structuralBodyCode);
      const printfMatch = looksLikePrintf ? matchSimplePrintfStatement(trimmed) : null;
      if(looksLikePrintf && (!printfMatch || printfMatch[1].includes('%%'))){
        return failure('while文の本体に、既存の単純printfとして安全に実行できない文があります。while文全体を実行しません。', 'while文本体のprintfは未対応', index);
      }

      const supportedSimpleStatement =
        /^break\s*;$/.test(structuralBodyCode) ||
        /^return\s+0\s*;$/.test(structuralBodyCode) ||
        variableUpdate !== null ||
        /^[A-Za-z_]\w*\s*=\s*.+;$/.test(structuralBodyCode) ||
        printfMatch !== null || arrayStatement.matched;
      if(!supportedSimpleStatement){
        return failure('while文の本体に、現在のVisualizerでは実行できない文があります。本体を部分実行せず、条件判定前に停止します。', 'while文本体の文は未対応', index);
      }

      bodyItems.push({ type:'simple', index });
    }

    return {
      ok:true,
      ...header,
      startIndex,
      bodyStartIndex,
      bodyEndIndex,
      bodyItems,
      endIndex:safeEndIndex
    };
  }

  function warnUnsupportedWhile(startIndex, inspection){
    const lineNo = (inspection.causeIndex ?? startIndex) + 1;
    addAnalysis(analysis, lineNo, `${inspection.message} while文の条件と本体は実行していません。`);
    addHint(hints, lineNo, inspection.title, inspection.message);
    warningLines.add(lineNo);
    addStep(startIndex + 1, 'このwhile文は現在のVisualizerでは実行できないため、プログラムの実行を停止します。', false);
    addSkippedLineWarnings(startIndex, executableLines[startIndex].trim());

    for(let index = startIndex + 1; index <= inspection.endIndex && index < executionEndIndex; index++){
      const trimmed = executableLines[index].trim();
      if(trimmed === ''){
        processSimpleLine(lines[index], index, false, false, true);
      }else{
        addAnalysis(analysis, index + 1, '未対応のwhile文に含まれるため、この行は実行されませんでした。');
        addSkippedLineWarnings(index, trimmed);
      }
    }
  }

  function whileDisplayPrefix(label){
    return `<strong>【${label}】</strong> `;
  }

  // Keep only already budgeted input records and their stdout boundaries.
  // Nested omissions have already collected the inputs in their own interval.
  function omittedInputRecords(original, start, end){
    const omittedInputs = [];
    for(let i=start; i<end; i++){
      const {lineNo, outputAtStep, scanfInput, omittedInputs:inner} = original[i];
      if(inner) omittedInputs.push(...inner);
      if(scanfInput) omittedInputs.push({lineNo, outputAtStep, scanfInput});
    }
    return omittedInputs.length ? {omittedInputs} : {};
  }

  // while文の各反復が生成した説明範囲を記録し、実行完了後に表示用履歴だけを整えます。
  // 出力・変数・警告・実行済み行・停止状態には触れません。
  function createWhileExplanationHistory(node){
    const iterationRecords = [];
    const firstLineNo = node.startIndex + 1;
    const lastLineNo = node.endIndex + 1;

    function snapshot(){
      chargeRecording('metadataCharacters', (lastLineNo-firstLineNo+1)*24 + 64);
      const analysisLengths = {};
      for(let lineNo = firstLineNo; lineNo <= lastLineNo; lineNo++){
        analysisLengths[lineNo] = (analysis[lineNo] || []).length;
      }
      return { analysisLengths, stepLength:steps.length, arrayViews:arrayOrder.map(name => makeArrayView({name}, true)) };
    }

    function beginIteration(iterationNumber){
      return { iterationNumber, before:snapshot() };
    }

    function finishIteration(activeIteration){
      chargeRecording('metadataCharacters', 64);
      iterationRecords.push({
        iterationNumber:activeIteration.iterationNumber,
        before:activeIteration.before,
        after:snapshot()
      });
    }

    function iterationPrefix(iterationNumber){
      return whileDisplayPrefix(`${iterationNumber}回目`);
    }

    function omissionText(firstOmitted, lastOmitted){
      return `<span class="dim">…… ${firstOmitted}～${lastOmitted}回目の反復説明を省略しました ……</span>`;
    }

    function finalize(){
      if(iterationRecords.length === 0) return;

      const shouldCompress = iterationRecords.length > MAX_FULL_WHILE_EXPLANATION_ITERATIONS;
      const lastRecord = iterationRecords[iterationRecords.length - 1];
      const shownRecords = shouldCompress
        ? [
          ...iterationRecords.slice(0, LEADING_WHILE_EXPLANATION_ITERATIONS),
          lastRecord
        ]
        : iterationRecords;
      const omittedFirst = LEADING_WHILE_EXPLANATION_ITERATIONS + 1;
      const omittedLast = iterationRecords.length - 1;

      for(let lineNo = firstLineNo; lineNo <= lastLineNo; lineNo++){
        const originalEntries = analysis[lineNo] || [];
        const firstIterationStart = iterationRecords[0].before.analysisLengths[lineNo];
        const lastIterationEnd = lastRecord.after.analysisLengths[lineNo];
        const rebuiltEntries = originalEntries.slice(0, firstIterationStart);

        for(let recordIndex = 0; recordIndex < shownRecords.length; recordIndex++){
          const record = shownRecords[recordIndex];
          const rangeStart = record.before.analysisLengths[lineNo];
          const rangeEnd = record.after.analysisLengths[lineNo];
          rebuiltEntries.push(...originalEntries
            .slice(rangeStart, rangeEnd)
            .map(entry => `${iterationPrefix(record.iterationNumber)}${entry}`));

          if(shouldCompress && recordIndex === LEADING_WHILE_EXPLANATION_ITERATIONS - 1){
            const omittedHasEntries = iterationRecords
              .slice(LEADING_WHILE_EXPLANATION_ITERATIONS, -1)
              .some(omittedRecord =>
                omittedRecord.after.analysisLengths[lineNo] > omittedRecord.before.analysisLengths[lineNo]
              );
            if(omittedHasEntries){
              rebuiltEntries.push(omissionText(omittedFirst, omittedLast));
            }
          }
        }

        rebuiltEntries.push(...originalEntries.slice(lastIterationEnd));
        if(rebuiltEntries.length > 0) analysis[lineNo] = rebuiltEntries;
      }

      const originalSteps = [...steps];
      const firstStepIndex = iterationRecords[0].before.stepLength;
      const lastStepIndex = lastRecord.after.stepLength;
      const rebuiltSteps = originalSteps.slice(0, firstStepIndex);

      for(let recordIndex = 0; recordIndex < shownRecords.length; recordIndex++){
        const record = shownRecords[recordIndex];
        rebuiltSteps.push(...originalSteps
          .slice(record.before.stepLength, record.after.stepLength)
          .map(item => ({
            ...item,
            ...(item.arrayViews?.length ? {arrayLoopContext:[{label:'WHILE', state:`${record.iterationNumber}回目`}]} : {}),
            text:`${iterationPrefix(record.iterationNumber)}${item.text}`
          })));

        if(shouldCompress && recordIndex === LEADING_WHILE_EXPLANATION_ITERATIONS - 1){
          // 最後に表示する反復の直前が、省略区間の実際の末尾です。
          // 後続の実行結果を先読みせず、スカラーのpairも独立させます。
          const omittedState = originalSteps[lastRecord.before.stepLength - 1];
          rebuiltSteps.push({
            step:0,
            lineNo:firstLineNo,
            text:omissionText(omittedFirst, omittedLast),
            stepKind:'loop-omission',
            ...omittedInputRecords(originalSteps, record.after.stepLength, lastRecord.before.stepLength),
            omittedRange:{first:omittedFirst, last:omittedLast, kind:'while', sourceLine:firstLineNo},
            ...(lastRecord.before.arrayViews.length ? {arrayViews:lastRecord.before.arrayViews} : {}),
            outputAtStep:omittedState.outputAtStep,
            variablesAtStep:copyOmittedScalarSnapshot(omittedState.variablesAtStep)
          });
        }
      }

      rebuiltSteps.push(...originalSteps.slice(lastStepIndex));
      steps.splice(0, steps.length, ...rebuiltSteps);
    }

    return { beginIteration, finishIteration, finalize };
  }

  function inspectSupportedDoWhile(startIndex, options = {}){
    const structural = index => codeOutsideStringAndLineComment(executableLines[index] || '').trim();
    const opener = structural(startIndex);
    const braceIndex = opener === 'do' ? nextSignificantLine(startIndex + 1) : startIndex;
    const fail = (causeIndex, message) => ({ok:false, causeIndex, endIndex:causeIndex, message});
    if(braceIndex >= executionEndIndex ||
      (braceIndex === startIndex ? !/^do\s*\{$/.test(opener) : structural(braceIndex) !== '{')){
      return fail(startIndex, 'doの後に、本体を囲む波かっこが必要です。');
    }
    const block = findBracedUnsupportedBlock(braceIndex);
    if(!block.closed || block.endIndex >= executionEndIndex){
      return fail(startIndex, 'doの本体を閉じる波かっこを確認してください。');
    }
    const closer = structural(block.endIndex);
    const endIndex = closer === '}' ? nextSignificantLine(block.endIndex + 1) : block.endIndex;
    const ending = endIndex === block.endIndex ? closer.slice(1).trim() : structural(endIndex);
    const tail = ending.match(/^while\s*(\(.*\))\s*;$/);
    const condition = tail && tail[1].slice(1, -1).trim();
    if(!closer.startsWith('}') || !condition || endIndex >= executionEndIndex ||
       !inspectConditionalExpressionSyntax(condition,true)){
      return fail(Math.min(endIndex, executionEndIndex - 1), 'do-whileの末尾に、対応する条件を使った while(条件); が必要です。');
    }
    return inspectSupportedWhile(startIndex, {
      closed:true, endIndex, condition, bodyStartIndex:braceIndex + 1, bodyEndIndex:block.endIndex
    },{...options,integrated:true});
  }

  function executeDoWhile(node){
    const lineNo = node.startIndex + 1;
    const conditionLine = node.endIndex + 1;
    const context = loopControlContext(node, 'do-while');
    const visit = trace?.active ? trace.beginLoop('do-while', node) : null;
    let result;
    function settle(status, stopIndex, stopKind, exitReason){
      result = {status, stopIndex, stopKind, exitReason};
      return result;
    }
    try{
      for(let iteration = 1; iteration <= MAX_WHILE_ITERATIONS; iteration++){
        trace?.body('body-enter', iteration, lineNo);
        addStep(lineNo, 'doブロックを実行します。条件は本体の後で判定します。');
        for(const item of node.bodyItems){
          const index = item.index ?? item.node.startIndex;
          if(item.type === 'loop'){
            const nested = executeNestedLoop(item.node);
            if(nested.status !== 'normal') return result = nested;
            continue;
          }
          if(item.type === 'simple' && executableLines[index].trim() === '' && iteration > 1) continue;
          const outcome = item.type === 'if'
            ? executeIfNode(item.node, {insideWhile:true, stopOnRuntimeError:true, loopControl:context})
            : processSimpleLine(lines[index], index, false, false, true, false, context);
          const status = typeof outcome === 'string' ? outcome : outcome?.status;
          if(status === 'break'){
            result = completeLoopBreak(node, outcome);
            return result;
          }
          if(status === 'program-ended') return settle('program-ended', outcome?.stopIndex ?? index);
          if(status === 'scanf-error'){
            result = scanfControlStop(index);
            return result;
          }
          if(status === 'execution-stopped') return result = outcome;
          if(status === 'execution-error' || status === 'array-error'){
            return settle('execution-stopped', index, status === 'array-error' ? 'array-error' : 'runtime-error');
          }
        }

        trace?.body('body-end', iteration, conditionLine);
        const evaluated = evaluateExpression(node.condition, variables, resolveArrayRead, variableTypes);
        if(!evaluated.ok){
          addHint(hints, conditionLine, 'do-whileの条件を評価できません', escapeHtml(evaluated.error));
          warningLines.add(conditionLine);
          addStep(conditionLine, 'do-whileの後判定を評価できないため、実行を停止します。');
          return settle('execution-stopped', node.endIndex, 'runtime-error');
        }
        trace?.condition(evaluated);
        const met = evaluated.value !== 0;
        const nextAction = met ? (iteration === MAX_WHILE_ITERATIONS ? 'limit' : 'body') : 'exit';
        const comparison = evaluated.comparison;
        const decision = {
          kind:'do-while', sourceId:context.sourceId, headerLineNo:conditionLine, depth:context.depth,
          iteration, enteredCount:iteration, condition:node.condition, ...expressionMetadata(evaluated),
          comparison:comparison ? {
            left:{source:comparison.leftSource, display:comparison.leftDisplay, value:comparison.leftValue},
            operator:comparison.operator,
            right:{source:comparison.rightSource, display:comparison.rightDisplay, value:comparison.rightValue}
          } : null,
          evaluatedValue:evaluated.value, evaluatedDisplay:displayScalarValue(evaluated.value,evaluated.type),
          result:met, nextAction
        };
        const explanation = 'do-whileの後判定：<code>' + escapeHtml(node.condition) + '</code>。' +
          (met ? (nextAction === 'limit' ? '成立しましたが、安全上限のため停止します。' :
            '成立したため、doブロックへ戻ります。') : '不成立のため、ループを終了します。');
        addAnalysis(analysis, conditionLine, explanation);
        addStep(conditionLine, explanation, true, resultArrayViews(evaluated), null, null, decision);
        if(!met) return settle('normal');
        if(nextAction === 'limit'){
          warningLines.add(conditionLine);
          addHint(hints, conditionLine, '繰り返し回数が安全上限に達しました', '本体を500回実行したため、501回目に入る前に停止しました。');
          return settle('execution-stopped', node.endIndex, 'safety-limit');
        }
      }
    }finally{
      if(visit !== null) trace.endLoop(visit, result);
    }
  }

  function executeWhile(node){
    if(!trace?.active) return runWhile(node);
    const visit = trace.beginLoop('while', node);
    let result;
    try{
      result = runWhile(node);
      return result;
    }finally{
      trace.endLoop(visit, result);
    }
  }

  function runWhile(node){
    const lineNo = node.startIndex + 1;
    const explanationHistory = createWhileExplanationHistory(node);
    let enteredBodyCount = 0;

    while(true){
      const conditionResult = evaluateExpression(node.condition, variables, resolveArrayRead, variableTypes);
      if(!conditionResult.ok){
        const errorPrefix = whileDisplayPrefix('条件判定エラー');
        addAnalysis(analysis, lineNo, `${errorPrefix}while文の条件 <code>${escapeHtml(node.condition)}</code> を評価できませんでした。`);
        addHint(hints, lineNo, 'while文の条件を評価できません', escapeHtml(conditionResult.error));
        warningLines.add(lineNo);
        addStep(lineNo, `${errorPrefix}while文の条件を評価できないため、プログラムの実行を停止します。`);
        explanationHistory.finalize();
        return {
          status:'execution-stopped',
          stopKind:'runtime-error',
          stopIndex:node.startIndex,
          reason:'while文の条件評価で実行を停止したため、この行は実行されませんでした。'
        };
      }

      trace?.condition(conditionResult);
      const conditionMet = conditionResult.value !== 0;
      const conditionExplanation = conditionResult.comparison
        ? describeComparison(conditionResult)
        : `${escapeHtml(conditionResult.readable)} を計算した結果は ${conditionResult.value} です。C言語では0以外を条件成立、0を条件不成立として扱います。`;

      // 評価に成功した条件だけを記録します。UIで再評価せず、本文進入数と判定序数を区別します。
      const loopDecision = {
        kind:'while',
        ...expressionMetadata(conditionResult),
        sourceId:`while:${lineNo}`,
        headerLineNo:lineNo,
        depth:1,
        condition:node.condition,
        iteration:enteredBodyCount + 1,
        enteredCount:enteredBodyCount,
        ...(conditionResult.comparison?.conversionNote ? {conversionNote:conditionResult.comparison.conversionNote} : {}),
        comparison:conditionResult.comparison ? {
          left:{source:conditionResult.comparison.leftSource, display:conditionResult.comparison.leftDisplay, value:conditionResult.comparison.leftValue},
          operator:conditionResult.comparison.operator,
          right:{source:conditionResult.comparison.rightSource, display:conditionResult.comparison.rightDisplay, value:conditionResult.comparison.rightValue}
        } : null,
        evaluatedValue:conditionResult.value,
        evaluatedDisplay:displayScalarValue(conditionResult.value, conditionResult.type),
        result:conditionMet,
        nextAction:conditionMet ? (enteredBodyCount >= MAX_WHILE_ITERATIONS ? 'limit' : 'body') : 'exit'
      };

      if(!conditionMet){
        const endLabel = enteredBodyCount === 0 ? '最初の条件判定／終了判定' : '終了判定';
        const endPrefix = whileDisplayPrefix(endLabel);
        addAnalysis(analysis, lineNo, `${endPrefix}<strong>while文の条件：</strong> ${conditionExplanation}条件が成立しなかったため、while文の本体へは進みません。`);
        addStep(lineNo, `${endPrefix}while文の条件 ${escapeHtml(node.condition)} を判定しました。<br>条件が成立しなかったため、while文の本体へは進みません。`, true, resultArrayViews(conditionResult), null, null, loopDecision);
        const whileEndPrefix = whileDisplayPrefix('while終了');
        addAnalysis(analysis, node.endIndex + 1, `${whileEndPrefix}while文の最終条件が成立しなかったため、後続の処理へ進みます。`);
        addStep(lineNo, `${whileEndPrefix}while文を終了します。`);
        explanationHistory.finalize();
        return { status:'normal' };
      }

      if(enteredBodyCount >= MAX_WHILE_ITERATIONS){
        const conditionPrefix = whileDisplayPrefix(`${enteredBodyCount + 1}回目へ進む条件判定`);
        addAnalysis(analysis, lineNo, `${conditionPrefix}<strong>while文の条件：</strong> ${conditionExplanation}条件が成立したため、本来は${enteredBodyCount + 1}回目の本体へ進む必要があります。`);
        addStep(lineNo, `${conditionPrefix}while文の条件 ${escapeHtml(node.condition)} を判定しました。<br>条件が成立したため、本来は${enteredBodyCount + 1}回目の本体へ進む必要があります。`, true, resultArrayViews(conditionResult), null, null, loopDecision);

        const safetyPrefix = whileDisplayPrefix('安全上限停止');
        const safetyMessage = `while文は本体を ${MAX_WHILE_ITERATIONS} 回実行済みです。次の本体へ入ると ${enteredBodyCount + 1} 回目になるため、C Code Visualizerが安全のため停止しました。これはC言語自体の制限ではありません。条件がfalseへ近づくよう、値が変化しているか確認してみましょう。`;
        addAnalysis(analysis, lineNo, `${safetyPrefix}本体を ${MAX_WHILE_ITERATIONS} 回実行した後も条件が成立したため、${enteredBodyCount + 1}回目の本体へ入る直前で停止しました。これはC Code Visualizer独自の安全上限です。`);
        addHint(hints, lineNo, '繰り返し回数が安全上限に達しました', safetyMessage);
        warningLines.add(lineNo);
        addStep(lineNo, `${safetyPrefix}${enteredBodyCount + 1}回目の本体へ入る前に、プログラム全体を停止します。`);
        steps.at(-1).stepKind = 'safety-stop';
        addAnalysis(analysis, node.endIndex + 1, `${safetyPrefix}while文が安全上限で停止したため、ここでは通常の終了処理を行いません。`);
        explanationHistory.finalize();
        return {
          status:'execution-stopped',
          stopKind:'safety-limit',
          stopIndex:node.endIndex,
          reason:'while文が安全上限で停止したため、この行は実行されませんでした。'
        };
      }

      const iterationNumber = enteredBodyCount + 1;
      const activeIteration = explanationHistory.beginIteration(iterationNumber);
      addAnalysis(analysis, lineNo, `<strong>while文の条件：</strong> ${conditionExplanation}条件が成立したため、while文の本体へ進みます。`);
      addStep(lineNo, `while文の条件 ${escapeHtml(node.condition)} を判定しました。<br>条件が成立したため、while文の本体へ進みます。`, true, resultArrayViews(conditionResult), null, null, loopDecision);
      enteredBodyCount++;
      trace?.body('body-enter', enteredBodyCount, lineNo);

      for(const bodyItem of node.bodyItems){
        if(bodyItem.type === 'simple'){
          const index = bodyItem.index;
          // 空行とコメントは最初の反復で一度だけ説明し、大量の同一説明を避けます。
          if(executableLines[index].trim() === '' && enteredBodyCount > 1) continue;

          const bodyResult = processSimpleLine(lines[index], index, false, false, true, false, loopControlContext(node, 'while'));
          if(bodyResult?.status === 'break' && bodyResult.ownerLoopId === 'while:' + lineNo){
            const result = completeLoopBreak(node, bodyResult);
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return result;
          }
          if(bodyResult === 'program-ended'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return { status:'program-ended', stopIndex:index };
          }
          if(bodyResult === 'scanf-error'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return scanfControlStop(index);
          }
          if(bodyResult === 'execution-error' || bodyResult === 'array-error'){
            addAnalysis(analysis, index + 1, 'while文の本体で実行時エラーが発生したため、プログラム全体を停止します。');
            addStep(index + 1, 'while文の本体で処理を継続できないため、プログラムの実行を停止します。');
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return {
              status:'execution-stopped',
              stopKind:'runtime-error',
              stopIndex:index,
              reason:'while文の本体で実行を停止したため、この行は実行されませんでした。'
            };
          }
          continue;
        }

        if(bodyItem.type === 'loop'){
          const nested = executeNestedLoop(bodyItem.node);
          if(nested.status !== 'normal'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return nested;
          }
          continue;
        }

        const ifResult = executeIfNode(bodyItem.node, {
          insideWhile:true,
          stopOnRuntimeError:true,
          loopControl:loopControlContext(node, 'while')
        });
        if(ifResult.status === 'break' && ifResult.ownerLoopId === 'while:' + lineNo){
          const result = completeLoopBreak(node, ifResult);
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return result;
        }
        if(ifResult.status === 'program-ended'){
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return ifResult;
        }
        if(ifResult.status === 'execution-stopped'){
          if(['waiting-input','input-error'].includes(ifResult.stopKind)){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return ifResult;
          }
          addStep(ifResult.stopIndex + 1, 'while文の本体内のif文で処理を継続できないため、プログラムの実行を停止します。');
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return ifResult;
        }
      }

      trace?.body('body-end', enteredBodyCount, node.endIndex + 1);
      addAnalysis(analysis, node.endIndex + 1, 'while文の本体が終わったため、再び条件判定へ戻ります。');
      addStep(node.endIndex + 1, 'while文の本体が終わったため、再び条件判定へ戻ります。');
      explanationHistory.finishIteration(activeIteration);
    }
  }

  // for全体を初期化前に検査し、現在の対応範囲で安全に実行できる本体だけを受け付けます。
  function inspectSupportedFor(startIndex, options = {}){
    const forDepth = options.forDepth ?? 1;
    const containerEndIndex = Math.min(
      options.containerEndIndex ?? Math.max(startIndex, executionEndIndex - 1),
      Math.max(startIndex, executionEndIndex - 1)
    );
    const range = findUnsupportedControlRange(startIndex);
    const rangeExceedsContainer = range.endIndex > containerEndIndex;
    const safeEndIndex = Math.min(range.endIndex, containerEndIndex);
    const structuralCode = codeOutsideStringAndLineComment(executableLines[startIndex]).trim();
    const header = parseForHeader(structuralCode);
    const bodyItems = [];

    function failure(message, title = 'for文は未対応', causeIndex = startIndex){
      return {
        ok:false,
        title,
        message,
        causeIndex,
        endIndex:safeEndIndex,
        closed:range.closed
      };
    }

    if(!header.ok){
      return failure(`${header.error} C言語として正しい形であっても、現在のVisualizerの対応範囲外である場合は実行しません。`);
    }
    if(containsArrayElementSyntax(header.initialization.expression) ||
       (header.update.type === 'assignment' && containsArrayElementSyntax(header.update.expression))){
      return failure(
        '配列要素の参照はforの条件部だけで使用できます。初期化部と更新部では使用できません。',
        'forの初期化部・更新部での配列参照は未対応'
      );
    }
    if(needsLogicalParser(header.condition) && !isArrayReadCondition(header.condition)){
      return failure('初期化前に論理式の演算子と左右の式を確認してください。', 'for条件の構文を確認');
    }
    if(containsArrayElementSyntax(header.condition) && !isArrayReadCondition(header.condition)){
      return failure('forの条件部では対応する添字式による配列要素の参照だけが可能です。', 'for文の配列参照を確認');
    }
    if((options.mixedDepth || 1) > 12){
      return failure('制御構造の入れ子は12階層までです。', '制御構造の安全上限');
    }
    if(forDepth > MAX_FOR_NESTING_DEPTH){
      return failure(
        `for文の入れ子は最大${MAX_FOR_NESTING_DEPTH}階層まで対応しています。外側のfor文全体を初期化前に停止します。`,
        `for文の入れ子は最大${MAX_FOR_NESTING_DEPTH}階層まで対応`
      );
    }
    if(!range.closed){
      return failure('for文を閉じる波かっこを確認できないため、初期化を含めて実行しません。', 'for文の終わりを確認');
    }
    if(rangeExceedsContainer){
      return failure(
        '子for文の終わりを親for文の本体内で確認できません。外側のfor文全体を初期化前に停止します。',
        '入れ子forの閉じ波かっこを確認'
      );
    }

    function validateIfSimpleStatement(index, structuralBodyCode){
      const trimmed = executableLines[index].trim();
      function invalid(title, message){
        return { ok:false, title, message };
      }

      if(hasMultipleStatementsOnOneLine(trimmed)){
        return invalid(
          'if分岐内の改行を確認',
          'for文内のif分岐に1行で複数の文があります。for文全体を部分実行せず、初期化前に停止します。'
        );
      }
      if(/^int\b/.test(structuralBodyCode)){
        return invalid(
          'if分岐内の変数宣言は未対応',
          'for文内のif側・else側で変数を宣言する形は現在未対応です。for文全体を実行しません。'
        );
      }
      if(parseVariableUpdate(structuralBodyCode, true)) return { ok:true };
      if(/\+=|-=|\+\+|--/.test(structuralBodyCode)){
        return invalid(
          'if分岐内の更新文の形式を確認',
          '分岐内では単独の ++ / -- と、数値リテラルまたは変数を右辺とする += / -= を使用できます。for文全体を実行しません。'
        );
      }

      const looksLikePrintf = /^printf\b/.test(structuralBodyCode);
      const printfMatch = looksLikePrintf ? matchSimplePrintfStatement(trimmed) : null;
      if(looksLikePrintf && (!printfMatch || printfMatch[1].includes('%%'))){
        return invalid(
          'if分岐内のprintfは未対応',
          'for文内のif側・else側に、既存の単純printfとして安全に実行できない文があります。for文全体を実行しません。'
        );
      }

      const supportedSimpleStatement =
        /^break\s*;$/.test(structuralBodyCode) ||
        /^return\s+0\s*;$/.test(structuralBodyCode) ||
        /^[A-Za-z_]\w*\s*=\s*.+;$/.test(structuralBodyCode) ||
        printfMatch !== null ||
        (containsArrayElementSyntax(structuralBodyCode) && isSupportedArrayStatement(trimmed));
      if(!supportedSimpleStatement){
        return invalid(
          'if分岐内の文は未対応',
          'for文内のif側・else側に、現在実行できない文があります。for文全体を部分実行せず、初期化前に停止します。'
        );
      }
      return { ok:true };
    }


    for(let index = startIndex + 1; index < safeEndIndex; index++){
      const trimmed = executableLines[index].trim();
      const structuralBodyCode = codeOutsideStringAndLineComment(executableLines[index]).trim();
      if(structuralBodyCode === ''){
        bodyItems.push({ type:'simple', index });
        continue;
      }

      if(/^(?:do|while)\b/.test(structuralBodyCode)){
        const nested = inspectNestedLoop(index,{...options,integrated:true,containerEndIndex:safeEndIndex-1,
          mixedDepth:(options.mixedDepth || 1)+1,forDepth:forDepth});
        if(!nested.ok) return failure(nested.message,nested.title,nested.causeIndex);
        bodyItems.push({type:'loop',node:nested});
        index = nested.endIndex;
        continue;
      }
      if(/^if\b/.test(structuralBodyCode)){
        const ifNode = inspectSupportedIf(index, {
          ...options,
          containerEndIndex:safeEndIndex-1,
          integrated:options.integrated || false,
          forDepth:forDepth,
          allowArrayRead:true,
          validateSimpleStatement:validateIfSimpleStatement
        });
        if(!ifNode.ok){
          return failure(ifNode.message, ifNode.title, ifNode.causeIndex);
        }
        if(ifNode.endIndex >= safeEndIndex){
          return failure(
            'for文内のif文の終わりを外側forの本体内で確認できません。for文全体を実行しません。',
            'for文内ifの閉じ波かっこを確認',
            index
          );
        }
        bodyItems.push({ type:'if', node:ifNode });
        index = ifNode.endIndex;
        continue;
      }

      if(/^for\b/.test(structuralBodyCode)){
        if(forDepth >= MAX_FOR_NESTING_DEPTH){
          return failure(
            `for文の入れ子は最大${MAX_FOR_NESTING_DEPTH}階層まで対応しています。4階層目以降を含む外側のfor文全体は実行しません。`,
            `for文の入れ子は最大${MAX_FOR_NESTING_DEPTH}階層まで対応`,
            index
          );
        }

        const nestedForNode = inspectSupportedFor(index, {
          ...options,
          forDepth:forDepth + 1,
          mixedDepth:(options.mixedDepth || 1)+1,
          containerEndIndex:Math.max(index, safeEndIndex - 1)
        });
        if(!nestedForNode.ok){
          return failure(nestedForNode.message, nestedForNode.title, nestedForNode.causeIndex);
        }
        if(nestedForNode.endIndex >= safeEndIndex){
          return failure(
            '子for文の終わりを親for文の本体内で確認できません。外側のfor文全体を実行しません。',
            '入れ子forの閉じ波かっこを確認',
            index
          );
        }
        bodyItems.push({ type:'for', node:nestedForNode });
        index = nestedForNode.endIndex;
        continue;
      }

      if(hasMultipleStatementsOnOneLine(trimmed)){
        return failure('for文の本体に1行で複数の文が書かれています。本体を部分実行せず、この地点で停止します。', 'for文本体の改行を確認', index);
      }
      if(parseArrayPostfix(trimmed)){
        bodyItems.push({type:'simple',index});
        continue;
      }
      if(isScanfStatementCandidate(structuralBodyCode)){
        if(!parseScanfStatement(trimmed, true)){
          return failure(SCANF_FORMAT_HINT, 'scanfの形式を確認', index);
        }
        bodyItems.push({type:'simple',index});
        continue;
      }
      const nestedControl = unsupportedControlInfo(structuralBodyCode);
      if(nestedControl){
        return failure(`for文の本体内に${nestedControl.label}があります。現在のVisualizerでは、この制御構造をfor文内で実行できないため、for文全体を実行しません。`, 'for文内の制御構造は未対応', index);
      }
      if(/^do\b|^else\b/.test(structuralBodyCode) || bracesOutsideString(executableLines[index]).length > 0){
        return failure('for文の本体内に、現在のVisualizerでは実行できないブロック構造があります。for文全体を実行しません。', 'for文内のブロックは未対応', index);
      }
      if(/^int\b/.test(structuralBodyCode)){
        return failure('for文の本体内で変数を宣言する形は現在未対応です。for文全体を実行しません。', 'for文内の変数宣言は未対応', index);
      }
      const arrayStatement = inspectLoopArrayStatement(trimmed, structuralBodyCode, 'for');
      if(!arrayStatement.ok){
        return failure(arrayStatement.message, arrayStatement.title, index);
      }

      const variableUpdate = parseVariableUpdate(structuralBodyCode, true);
      if(/\+\+|--/.test(structuralBodyCode) && variableUpdate === null){
        return failure('for文の本体に、式中で副作用を利用する++ / --があります。現在のVisualizerでは単独更新文だけに対応しているため、for文全体を実行しません。', '式中の++・--は未対応', index);
      }

      const looksLikePrintf = /^printf\b/.test(structuralBodyCode);
      const printfMatch = looksLikePrintf ? matchSimplePrintfStatement(trimmed) : null;
      if(looksLikePrintf && (!printfMatch || printfMatch[1].includes('%%'))){
        return failure('for文の本体に、既存の単純printfとして安全に実行できない文があります。for文全体を実行しません。', 'for文本体のprintfは未対応', index);
      }

      const supportedSimpleStatement =
        /^break\s*;$/.test(structuralBodyCode) ||
        /^return\s+0\s*;$/.test(structuralBodyCode) ||
        variableUpdate !== null ||
        /^[A-Za-z_]\w*\s*=\s*.+;$/.test(structuralBodyCode) ||
        printfMatch !== null ||
        arrayStatement.matched;
      if(!supportedSimpleStatement){
        return failure('for文の本体に、現在のVisualizerでは実行できない文があります。本体を部分実行せず、この地点で停止します。', 'for文本体の文は未対応', index);
      }
      bodyItems.push({ type:'simple', index });
    }

    return {
      ok:true,
      ...header,
      forDepth,
      startIndex,
      bodyStartIndex:startIndex + 1,
      bodyEndIndex:safeEndIndex,
      bodyItems,
      endIndex:safeEndIndex
    };
  }

  function warnUnsupportedFor(startIndex, inspection){
    const lineNo = (inspection.causeIndex ?? startIndex) + 1;
    addAnalysis(analysis, lineNo, `${inspection.message} for文の初期化・条件・本体・更新は実行していません。`);
    addHint(hints, lineNo, inspection.title, inspection.message);
    warningLines.add(lineNo);
    addStep(startIndex + 1, 'このfor文は現在のVisualizerでは実行できないため、プログラムの実行を停止します。', false);

    for(let index = startIndex + 1; index <= inspection.endIndex && index < executionEndIndex; index++){
      const trimmed = executableLines[index].trim();
      if(trimmed === ''){
        processSimpleLine(lines[index], index, false, true);
      }else{
        addAnalysis(analysis, index + 1, '未対応のfor文に含まれるため、この行は実行されませんでした。');
        addSkippedLineWarnings(index, trimmed);
      }
    }
  }

  // 単独forは従来表示のままとし、入れ子forツリーだけにソース深度の表示名を付けます。
  function assignForExplanationLabels(rootNode){
    const hasNestedFor = rootNode.bodyItems.some(item => item.type === 'for');
    if(!hasNestedFor) return;

    function assign(node){
      node.explanationLabel = FOR_NESTING_LABELS[node.forDepth];
      for(const bodyItem of node.bodyItems){
        if(bodyItem.type === 'for') assign(bodyItem.node);
      }
    }

    assign(rootNode);
  }

  function forIterationState(node, iterationNumber){
    const unit = node.explanationLabel && node.forDepth > 1 ? '周目' : '回目';
    return `${iterationNumber}${unit}`;
  }

  function forExplanationPrefix(node, label, parentLocation = []){
    if(!node.explanationLabel){
      return `<strong>【${label}】</strong> `;
    }

    const location = [
      ...parentLocation.map(item => `${item.label}：${item.state}`),
      `${node.explanationLabel}：${label}`
    ];
    return `<strong>【${location.join('｜')}】</strong> `;
  }

  function forNormalEndMessage(node, parentLocation){
    if(node.explanationLabel && parentLocation.length > 0){
      const parent = parentLocation[parentLocation.length - 1];
      return `${node.explanationLabel}の繰り返しはここで終了します。${parent.label}の${parent.state}の続きに戻ります。`;
    }
    if(node.explanationLabel){
      return `${node.explanationLabel}の繰り返しはここで終了します。`;
    }
    return 'for文を終了します。';
  }

  // for文の実行中に生成された説明の範囲だけを記録し、実行後に表示用履歴を整えます。
  // 出力・変数・条件評価・本体実行・更新には触れず、説明配列とSTEP配列だけを編集します。
  function createForExplanationHistory(node, parentLocation){
    const iterationRecords = [];
    const firstLineNo = node.startIndex + 1;
    const lastLineNo = node.endIndex + 1;
    const nestedForRanges = node.bodyItems
      .filter(item => item.type === 'for')
      .map(item => ({
        firstLineNo:item.node.startIndex + 1,
        lastLineNo:item.node.endIndex + 1
      }));

    function belongsToNestedFor(lineNo){
      return nestedForRanges.some(range =>
        lineNo >= range.firstLineNo && lineNo <= range.lastLineNo
      );
    }

    function hasForHierarchyPrefix(text){
      return /^<strong>【(?:外側for|内側for|最奥for)：/.test(String(text));
    }

    function snapshot(){
      chargeRecording('metadataCharacters', (lastLineNo-firstLineNo+1)*24 + 64);
      const analysisLengths = {};
      for(let lineNo = firstLineNo; lineNo <= lastLineNo; lineNo++){
        analysisLengths[lineNo] = (analysis[lineNo] || []).length;
      }
      return { analysisLengths, stepLength:steps.length,
        arrayViews:arrayOrder.map(name => makeArrayView({name}, true)) };
    }

    function beginIteration(iterationNumber){
      return { iterationNumber, before:snapshot() };
    }

    function finishIteration(activeIteration){
      chargeRecording('metadataCharacters', 64);
      iterationRecords.push({
        iterationNumber:activeIteration.iterationNumber,
        before:activeIteration.before,
        after:snapshot()
      });
    }

    function iterationPrefix(iterationNumber){
      return forExplanationPrefix(node, forIterationState(node, iterationNumber), parentLocation);
    }

    function omissionText(firstOmitted, lastOmitted){
      const unit = node.explanationLabel && node.forDepth > 1 ? '周目' : '回目';
      const omissionPrefix = node.explanationLabel
        ? forExplanationPrefix(node, '省略', parentLocation)
        : '';
      return `${omissionPrefix}<span class="dim">…… ${firstOmitted}～${lastOmitted}${unit}の反復を省略しました ……</span>`;
    }

    function labeledSlice(items, startIndex, endIndex, iterationNumber, mapItem){
      return items
        .slice(startIndex, endIndex)
        .map(item => mapItem(item, iterationPrefix(iterationNumber)));
    }

    function finalize(){
      if(iterationRecords.length === 0) return;

      const shouldCompress = iterationRecords.length > MAX_FULL_FOR_EXPLANATION_ITERATIONS;
      const lastRecord = iterationRecords[iterationRecords.length - 1];
      const shownRecords = shouldCompress
        ? [
          ...iterationRecords.slice(0, LEADING_FOR_EXPLANATION_ITERATIONS),
          lastRecord
        ]
        : iterationRecords;
      const omittedFirst = LEADING_FOR_EXPLANATION_ITERATIONS + 1;
      const omittedLast = iterationRecords.length - 1;

      for(let lineNo = firstLineNo; lineNo <= lastLineNo; lineNo++){
        const originalEntries = analysis[lineNo] || [];
        const firstIterationStart = iterationRecords[0].before.analysisLengths[lineNo];
        const lastIterationEnd = lastRecord.after.analysisLengths[lineNo];
        const rebuiltEntries = originalEntries.slice(0, firstIterationStart);

        for(let recordIndex = 0; recordIndex < shownRecords.length; recordIndex++){
          const record = shownRecords[recordIndex];
          const rangeStart = record.before.analysisLengths[lineNo];
          const rangeEnd = record.after.analysisLengths[lineNo];
          rebuiltEntries.push(...labeledSlice(
            originalEntries,
            rangeStart,
            rangeEnd,
            record.iterationNumber,
            (entry, prefix) => belongsToNestedFor(lineNo) || hasForHierarchyPrefix(entry)
              ? entry
              : `${prefix}${entry}`
          ));

          if(shouldCompress && recordIndex === LEADING_FOR_EXPLANATION_ITERATIONS - 1){
            const omittedHasEntries = iterationRecords
              .slice(LEADING_FOR_EXPLANATION_ITERATIONS, -1)
              .some(omittedRecord =>
                omittedRecord.after.analysisLengths[lineNo] > omittedRecord.before.analysisLengths[lineNo]
              );
            if(omittedHasEntries){
              rebuiltEntries.push(omissionText(omittedFirst, omittedLast));
            }
          }
        }

        rebuiltEntries.push(...originalEntries.slice(lastIterationEnd));
        if(rebuiltEntries.length > 0) analysis[lineNo] = rebuiltEntries;
      }

      const originalSteps = [...steps];
      const firstStepIndex = iterationRecords[0].before.stepLength;
      const lastStepIndex = lastRecord.after.stepLength;
      const rebuiltSteps = originalSteps.slice(0, firstStepIndex);

      for(let recordIndex = 0; recordIndex < shownRecords.length; recordIndex++){
        const record = shownRecords[recordIndex];
        rebuiltSteps.push(...labeledSlice(
          originalSteps,
          record.before.stepLength,
          record.after.stepLength,
          record.iterationNumber,
          (item, prefix) => ({
            ...item,
            ...(item.arrayViews?.length ? {arrayLoopContext:item.arrayLoopContext || [
              ...parentLocation.map(location => ({...location})),
              {label:node.explanationLabel || 'for', state:forIterationState(node, record.iterationNumber)}
            ]} : {}),
            text:belongsToNestedFor(item.lineNo) || hasForHierarchyPrefix(item.text)
              ? item.text
              : `${prefix}${item.text}`
          })
        ));

        if(shouldCompress && recordIndex === LEADING_FOR_EXPLANATION_ITERATIONS - 1){
          // 最後に表示する反復の直前には、for更新と内側forも完了済みです。
          // 後続の実行結果を先読みせず、スカラーのpairも独立させます。
          const omittedState = originalSteps[lastRecord.before.stepLength - 1];
          rebuiltSteps.push({
            step:0,
            lineNo:firstLineNo,
            text:omissionText(omittedFirst, omittedLast),
            stepKind:'loop-omission',
            ...omittedInputRecords(originalSteps, record.after.stepLength, lastRecord.before.stepLength),
            omittedRange:{first:omittedFirst, last:omittedLast, kind:'for', sourceLine:firstLineNo},
            // 最終表示反復の開始直前＝省略区間終了時。強調を持ち越しません。
            ...(lastRecord.before.arrayViews.length ? {arrayViews:lastRecord.before.arrayViews} : {}),
            outputAtStep:omittedState.outputAtStep,
            variablesAtStep:copyOmittedScalarSnapshot(omittedState.variablesAtStep)
          });
        }
      }

      rebuiltSteps.push(...originalSteps.slice(lastStepIndex));
      steps.splice(0, steps.length, ...rebuiltSteps);
    }

    return { beginIteration, finishIteration, finalize };
  }

  function executeFor(node, parentLocation = []){
    if(!trace?.active) return runFor(node, parentLocation);
    const visit = trace.beginLoop('for', node);
    let result;
    try{
      result = runFor(node, parentLocation);
      return result;
    }finally{
      trace.endLoop(visit, result);
    }
  }

  function runFor(node, parentLocation){
    const lineNo = node.startIndex + 1;
    const explanationHistory = createForExplanationHistory(node, parentLocation);
    const initialization = executeAssignment(
      node.initialization.name,
      node.initialization.expression,
      lineNo,
      'for文の初期化'
    );
    if(!initialization.ok){
      addStep(lineNo, 'for文の初期化を実行できないため、プログラムの実行を停止します。');
      return {
        status:'execution-stopped',
        stopKind:'runtime-error',
        stopIndex:node.startIndex,
        reason:'for文の初期化で実行を停止したため、この行は実行されませんでした。'
      };
    }

    let iterationCount = 0;
    while(true){
      const activeIteration = explanationHistory.beginIteration(iterationCount + 1);
      const conditionResult = evaluateExpression(node.condition, variables, resolveArrayRead, variableTypes);
      if(!conditionResult.ok){
        const conditionErrorPrefix = forExplanationPrefix(node, '条件判定エラー', parentLocation);
        addAnalysis(analysis, lineNo, `${conditionErrorPrefix}for文の条件 <code>${escapeHtml(node.condition)}</code> を評価できませんでした。`);
        addHint(hints, lineNo, 'for文の条件を評価できません', escapeHtml(conditionResult.error));
        warningLines.add(lineNo);
        addStep(lineNo, `${conditionErrorPrefix}for文の条件を評価できないため、プログラムの実行を停止します。`);
        explanationHistory.finalize();
        return {
          status:'execution-stopped',
          stopKind:'runtime-error',
          stopIndex:node.startIndex,
          reason:'for文の条件評価で実行を停止したため、この行は実行されませんでした。'
        };
      }

      trace?.condition(conditionResult);
      const conditionMet = conditionResult.value !== 0;
      const conditionExplanation = conditionResult.comparison
        ? describeComparison(conditionResult)
        : `${escapeHtml(conditionResult.readable)} を計算した結果は ${conditionResult.value} です。C言語では0以外を条件成立、0を条件不成立として扱います。`;
      const enteredIterationTotal = forEnteredIterationTotals.get(node.startIndex) || 0;
      const nextEnteredIteration = enteredIterationTotal + 1;
      const nextLocalIteration = iterationCount + 1;
      const reachesSafetyLimit = conditionMet && enteredIterationTotal >= MAX_FOR_ITERATIONS;
      const normalEndMessage = forNormalEndMessage(node, parentLocation);
      const nextAction = reachesSafetyLimit
        ? (node.explanationLabel
          ? `条件が成立したため、本来は今回の呼び出しの${forIterationState(node, nextLocalIteration)}（可視化全体では累計${nextEnteredIteration}回目）の本体へ進む必要があります。`
          : `条件が成立したため、本来は${nextEnteredIteration}回目の本体へ進む必要があります。`)
        : (conditionMet
          ? '条件が成立したため、for文の本体へ進みます。'
          : `条件が成立しなかったため、${normalEndMessage}`);
      const conditionDisplayPrefix = !conditionMet
        ? forExplanationPrefix(node, iterationCount === 0 ? '最初の条件判定／終了判定' : '終了判定', parentLocation)
        : (reachesSafetyLimit
          ? forExplanationPrefix(
            node,
            `${node.explanationLabel ? forIterationState(node, nextLocalIteration) : `${nextEnteredIteration}回目`}へ進む条件判定`,
            parentLocation
          )
          : '');
      addAnalysis(analysis, lineNo, `${conditionDisplayPrefix}<strong>for文の条件：</strong> ${conditionExplanation}${nextAction}`);
      // LiteのSTEPへ、for条件の判定結果を文字列の再解析なしで渡します。
      // 反復ごとに判定を記録し、最後の不成立判定も独立したSTEPにします。
      const loopDecision = {
        kind:'for',
        ...expressionMetadata(conditionResult),
        condition:node.condition,
        iteration:nextLocalIteration,
        depth:node.forDepth,
        label:node.explanationLabel || 'FOR',
        ...(conditionResult.comparison?.conversionNote ? {conversionNote:conditionResult.comparison.conversionNote} : {}),
        comparison:conditionResult.comparison ? {
          left:{source:conditionResult.comparison.leftSource, display:conditionResult.comparison.leftDisplay},
          operator:conditionResult.comparison.operator,
          right:{source:conditionResult.comparison.rightSource, display:conditionResult.comparison.rightDisplay}
        } : null,
        evaluatedDisplay:displayScalarValue(conditionResult.value, conditionResult.type),
        result:conditionMet,
        nextAction:reachesSafetyLimit ? 'limit' : conditionMet ? 'body' : 'exit'
      };
      addStep(lineNo, `${conditionDisplayPrefix}for文の条件 ${escapeHtml(node.condition)} を判定しました。<br>${nextAction}`,
        true, resultArrayViews(conditionResult), null, null, loopDecision);

      if(!conditionMet){
        const endDisplayPrefix = forExplanationPrefix(
          node,
          node.explanationLabel ? '終了' : 'for終了',
          parentLocation
        );
        const endAnalysis = node.explanationLabel
          ? `最終条件が成立しなかったため、${normalEndMessage}`
          : '最終条件が成立しなかったため、for文の処理を終えて後続の処理へ進みます。';
        const endStep = node.explanationLabel
          ? normalEndMessage
          : 'for文の最終条件が成立しなかったため、for文を終了します。';
        addAnalysis(analysis, node.endIndex + 1, `${endDisplayPrefix}${endAnalysis}`);
        addStep(lineNo, `${endDisplayPrefix}${endStep}`);
        explanationHistory.finalize();
        return { status:'normal' };
      }

      // 500回目までは実行し、501回目の本体へ入る直前に停止します。
      if(reachesSafetyLimit){
        const safetyPrefix = forExplanationPrefix(node, '安全上限停止', parentLocation);
        const safetyMessage = node.explanationLabel
          ? `このfor文は可視化全体で本体を累計 ${MAX_FOR_ITERATIONS} 回実行済みです。次の本体へ入ると累計 ${nextEnteredIteration} 回目になるため、C Code Visualizerが安全のため停止しました。これはC言語自体の制限ではありません。for文の「条件」と「更新式」を確認してみましょう。<strong>変数の値は、終了条件へ近づいていますか？</strong>`
          : '無限ループ、または非常に多い反復の可能性があります。安全のため実行を停止しました。for文の「条件」と「更新式」を確認してみましょう。<strong>変数の値は、終了条件へ近づいていますか？</strong>';
        const safetyAnalysis = node.explanationLabel
          ? `このfor文は本体を可視化全体で累計 ${MAX_FOR_ITERATIONS} 回実行済みです。条件が成立し、次の本体へ入ると累計 ${nextEnteredIteration} 回目になるため、C Code Visualizerの安全上限として本体へ入る前に停止しました。500回はC言語自体の制限ではありません。`
          : `繰り返し回数が安全上限の ${MAX_FOR_ITERATIONS} 回に達したため、次の本体へ入らず停止しました。`;
        addAnalysis(analysis, lineNo, `${safetyPrefix}${safetyAnalysis}`);
        addHint(hints, lineNo, '繰り返し回数が安全上限に達しました', safetyMessage);
        warningLines.add(lineNo);
        const safetyStep = node.explanationLabel
          ? `このfor文は本体を可視化全体で累計 ${MAX_FOR_ITERATIONS} 回実行済みです。次の本体へ入ると累計 ${nextEnteredIteration} 回目になるため、C Code Visualizerの安全上限により、本体へ入る前にプログラム全体を停止します。`
          : `for文は ${MAX_FOR_ITERATIONS} 回反復しました。その本体へ入る前に、安全のためプログラムの実行を停止します。`;
        addStep(lineNo, `${safetyPrefix}${safetyStep}`);
        steps.at(-1).stepKind = 'safety-stop';
        const safetyEndPrefix = node.explanationLabel ? '' : safetyPrefix;
        addAnalysis(analysis, node.endIndex + 1, `${safetyEndPrefix}for文が安全上限で停止したため、ここでは通常の終了処理を行いません。`);
        explanationHistory.finalize();
        return {
          status:'execution-stopped',
          stopKind:'safety-limit',
          stopIndex:node.endIndex,
          reason:'for文が安全上限で停止したため、この行は実行されませんでした。'
        };
      }

      iterationCount++;
      forEnteredIterationTotals.set(node.startIndex, enteredIterationTotal + 1);
      trace?.body('body-enter', iterationCount, lineNo);
      for(const bodyItem of node.bodyItems){
        if(bodyItem.type === 'simple'){
          const index = bodyItem.index;
          // 空行とコメントは最初の反復で一度だけ説明し、同じ説明の大量重複を避けます。
          if(executableLines[index].trim() === '' && iterationCount > 1) continue;

          const bodyResult = processSimpleLine(lines[index], index, false, true, false, false, loopControlContext(node, 'for'));
          if(bodyResult?.status === 'break' && bodyResult.ownerLoopId === 'for:' + lineNo){
            const result = completeLoopBreak(node, bodyResult);
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return result;
          }
          if(bodyResult === 'program-ended'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return { status:'program-ended', stopIndex:index };
          }
          if(bodyResult === 'scanf-error'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return scanfControlStop(index);
          }
          if(bodyResult === 'execution-error'){
            const runtimeErrorPrefix = node.explanationLabel
              ? forExplanationPrefix(node, '実行時エラー', parentLocation)
              : '';
            if(runtimeErrorPrefix){
              addAnalysis(analysis, index + 1, `${runtimeErrorPrefix}for文の本体で実行時エラーが発生したため、プログラム全体を停止します。`);
            }
            addStep(index + 1, `${runtimeErrorPrefix}for文の本体で処理を継続できないため、プログラムの実行を停止します。`);
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return {
              status:'execution-stopped',
              stopKind:'runtime-error',
              stopIndex:index,
              reason:'for文の本体で実行を停止したため、この行は実行されませんでした。'
            };
          }
          if(bodyResult === 'array-error'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return {
              status:'execution-stopped',
              stopKind:'array-error',
              stopIndex:index,
              reason:'for文の本体で配列操作を継続できず、この行は実行されませんでした。'
            };
          }
          continue;
        }

        if(bodyItem.type === 'for'){
          const nestedForResult = executeFor(bodyItem.node, [
            ...parentLocation,
            {
              label:node.explanationLabel,
              state:forIterationState(node, iterationCount)
            }
          ]);
          if(nestedForResult.status !== 'normal'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return nestedForResult;
          }
          continue;
        }

        if(bodyItem.type === 'loop'){
          const nested = executeNestedLoop(bodyItem.node);
          if(nested.status !== 'normal'){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return nested;
          }
          continue;
        }

        const ifResult = executeIfNode(bodyItem.node, {
          insideFor:true,
          stopOnRuntimeError:true,
          loopControl:loopControlContext(node, 'for')
        });
        if(ifResult.status === 'break' && ifResult.ownerLoopId === 'for:' + lineNo){
          const result = completeLoopBreak(node, ifResult);
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return result;
        }
        if(ifResult.status === 'program-ended'){
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return ifResult;
        }
        if(ifResult.status === 'execution-stopped'){
          if(['waiting-input','input-error'].includes(ifResult.stopKind)){
            explanationHistory.finishIteration(activeIteration);
            explanationHistory.finalize();
            return ifResult;
          }
          addStep(ifResult.stopIndex + 1, 'for文の本体内のif文で処理を継続できないため、プログラムの実行を停止します。');
          explanationHistory.finishIteration(activeIteration);
          explanationHistory.finalize();
          return {
            status:'execution-stopped',
            stopKind:ifResult.stopKind || 'runtime-error',
            stopIndex:ifResult.stopIndex,
            reason:ifResult.reason
          };
        }
      }

      trace?.body('body-end', iterationCount, node.endIndex + 1);
      let updateResult;
      if(node.update.type === 'variable-update'){
        updateResult = executeVariableUpdate(node.update.value, lineNo, 'for文の更新');
      }else{
        updateResult = executeAssignment(
          node.update.name,
          node.update.expression,
          lineNo,
          'for文の更新'
        );
      }
      if(!updateResult.ok){
        const updateErrorPrefix = node.explanationLabel
          ? forExplanationPrefix(node, '更新エラー', parentLocation)
          : '';
        if(updateErrorPrefix){
          addAnalysis(analysis, lineNo, `${updateErrorPrefix}for文の更新式を評価できないため、プログラム全体を停止します。`);
        }
        addStep(lineNo, `${updateErrorPrefix}for文の更新を実行できないため、プログラムの実行を停止します。`);
        addAnalysis(analysis, node.endIndex + 1, 'for文の更新で実行を停止したため、後続の処理へは進みません。');
        explanationHistory.finishIteration(activeIteration);
        explanationHistory.finalize();
        return {
          status:'execution-stopped',
          stopKind:'runtime-error',
          stopIndex:node.endIndex,
          reason:'for文の更新で実行を停止したため、この行は実行されませんでした。'
        };
      }
      explanationHistory.finishIteration(activeIteration);
    }
  }

  // main関数の外側は説明だけを付け、実行処理には渡しません。
  for(let index = 0; index < lines.length; index++){
    if(mainRange?.closed && index > mainRange.startIndex && index < mainRange.endIndex) continue;

    if(mainRange && index === mainRange.startIndex){
      processSimpleLine(lines[index], index);
      if(!mainRange.closed){
        addAnalysis(analysis, index + 1, 'main関数の終わりを確認できないため、中のコードは実行しません。');
      }
      continue;
    }

    if(mainRange?.closed && index === mainRange.endIndex){
      addAnalysis(analysis, index + 1, 'main関数の処理範囲の終わりです。');
      continue;
    }

    const reason = mainRange?.closed
      ? 'main関数の外側なので、この行は実行対象にしません。'
      : 'main関数の処理範囲を確認できないため、この行は実行しません。';
    describeNonExecutableLine(lines[index], index, reason);
  }

  let programEndIndex = null;
  let scanfStopIndex = null;
  let executionStop = null;
  // The public direct engine API observes the same math gate as RUN routing.
  if(containsMathFunctionCandidate(code) || /^\s*#\s*include\s*<math\.h>/m.test(codeWithoutComments(code))){
    const catalog = typeof FunctionPreflight === 'undefined'
      ? null : FunctionPreflight.inspectFunctionStructure(code);
    const errors=catalog?.diagnostics.filter(d=>d.severity==='error') || [{line:1,message:'数学組込の事前検査を利用できません。'}];
    if(errors.length){
      for(const error of errors){
        const slot=normalized ? normalized.lineMap.indexOf(error.line)+1 || 1 : error.line;
        addHint(hints,slot,'数学組込の事前検査で停止',escapeHtml(error.message));
        warningLines.add(slot);
      }
      executionStop={index:normalized ? Math.max(0,normalized.lineMap.indexOf(errors[0].line)) : errors[0].line-1,stopKind:'runtime-error',reason:'数学組込を含むプログラムの事前検査に失敗したため、この行は実行されませんでした。'};
    }
  }
  const executionStartIndex = mainRange?.closed ? mainRange.startIndex + 1 : 0;
  const executionEndIndex = mainRange?.closed ? mainRange.endIndex : 0;

  recordingActive = true;
  try{
  for(let index = executionStartIndex; index < executionEndIndex; index++){
    recordingLine = index + 1;
    if(executionStop !== null) break;
    const trimmed = executableLines[index].trim();
    const structuralCode = codeOutsideStringAndLineComment(executableLines[index]).trim();

    if(/^for\b/.test(structuralCode)){
      const forNode = inspectSupportedFor(index);
      if(!forNode.ok){
        warnUnsupportedFor(index, forNode);
        executionStop = {
          index:forNode.endIndex,
          stopKind:'structural-rejection',
          reason:'未対応のfor文で実行を停止したため、この行は実行されませんでした。'
        };
        break;
      }

      assignForExplanationLabels(forNode);
      const forResult = executeFor(forNode);
      if(forResult.status === 'program-ended'){
        programEndIndex = forResult.stopIndex;
        break;
      }
      if(forResult.status === 'execution-stopped'){
        executionStop = {
          index:forResult.stopIndex,
          stopKind:forResult.stopKind,
          reason:forResult.reason
        };
        break;
      }

      index = forNode.endIndex;
      continue;
    }

    if(/^do\b/.test(structuralCode)){
      const node = inspectSupportedDoWhile(index);
      if(!node.ok){
        const cause = node.causeIndex ?? index;
        const message = node.message.replace(/(?<!do-)while文/g, 'do-while文');
        addHint(hints, cause + 1, 'do-whileの記述を確認', message);
        warningLines.add(cause + 1);
        addStep(cause + 1, 'do-whileを実行できないため、処理を停止します。');
        executionStop = {index:cause, stopKind:'structural-rejection', reason:message};
        break;
      }
      const outcome = executeDoWhile(node);
      if(outcome.status === 'program-ended'){
        programEndIndex = outcome.stopIndex;
        break;
      }
      if(outcome.status === 'execution-stopped'){
        executionStop = {index:outcome.stopIndex, stopKind:outcome.stopKind, reason:'do-while内で実行を停止しました。'};
        break;
      }
      index = node.endIndex;
      continue;
    }

    if(/^while\b/.test(structuralCode)){
      const whileNode = inspectSupportedWhile(index);
      if(!whileNode.ok){
        warnUnsupportedWhile(index, whileNode);
        executionStop = {
          index:whileNode.endIndex,
          stopKind:'structural-rejection',
          reason:'未対応のwhile文で実行を停止したため、この行は実行されませんでした。'
        };
        break;
      }

      const whileResult = executeWhile(whileNode);
      if(whileResult.status === 'program-ended'){
        programEndIndex = whileResult.stopIndex;
        break;
      }
      if(whileResult.status === 'execution-stopped'){
        executionStop = {
          index:whileResult.stopIndex,
          stopKind:whileResult.stopKind,
          reason:whileResult.reason
        };
        break;
      }

      index = whileNode.endIndex;
      continue;
    }

    const unsupportedControl = unsupportedControlInfo(structuralCode);
    if(unsupportedControl){
      const range = findUnsupportedControlRange(index);
      warnUnsupportedControl(index, range, unsupportedControl);
      index = range.endIndex;
      continue;
    }

    if(/^(?:}\s*)?else\b/.test(structuralCode)){
      const endIndex = Math.min(findElseControlledStatementEnd(index), executionEndIndex - 1);
      warnUnsupportedIf(index, endIndex, '対応するif文を確認', '対応するif文がないelseの処理は実行しません。');
      index = endIndex;
      continue;
    }

    if(!/^if\s*\(/.test(structuralCode)){
      const result = processSimpleLine(lines[index], index);
      if(result === 'expression-error'){
        executionStop={index,stopKind:'runtime-error',reason:'式を安全に評価できないため、この行は実行されませんでした。'};
        break;
      }
      if(result === 'program-ended'){
        programEndIndex = index;
        break;
      }
      if(result === 'scanf-error'){
        scanfStopIndex = index;
        break;
      }
      if(result === 'array-error'){
        executionStop = {
          index,
          stopKind:'array-error',
          reason:'配列に関する未対応または不正な処理で実行を停止したため、この行は実行されませんでした。'
        };
        break;
      }
      continue;
    }

    const headerMatch = structuralCode.match(/^if\s*\((.*)\)\s*\{$/);
    if(!headerMatch){
      let skippedIndex = index + 1;
      while(skippedIndex < lines.length && executableLines[skippedIndex].trim() === ''){
        skippedIndex++;
      }
      const nextStructuralCode = skippedIndex < lines.length
        ? codeOutsideStringAndLineComment(executableLines[skippedIndex]).trim()
        : '';
      if(nextStructuralCode === '{'){
        const detachedBlock = findIfBlock(skippedIndex);
        warnUnsupportedIf(index, detachedBlock.endIndex, '次の行に開き波かっこを書くif文は未対応', '開き波かっこを次の行に書くif文は現在未対応です。このif文の処理全体は実行しません。');
        index = detachedBlock.endIndex;
      }else{
        const controlledEndIndex = findControlledStatementEnd(index + 1);
        warnUnsupportedIf(index, controlledEndIndex, '波かっこなしif文は未対応', '波かっこを省略したif文は現在未対応です。直後の文も実行しません。');
        index = Math.min(controlledEndIndex, lines.length - 1);
      }
      continue;
    }

    const block = inspectSupportedIf(index);
    if(!block.ok){
      warnUnsupportedIf(index, block.endIndex, block.title, block.message, block.causeIndex);
      index = block.endIndex;
      continue;
    }

    const ifResult = executeIfNode(block, { insideFor:false, stopOnRuntimeError:false });
    if(expressionFailureIndex !== null){
      executionStop={index:expressionFailureIndex,stopKind:'runtime-error',reason:'式を安全に評価できないため、この行以降は実行されませんでした。'};
      break;
    }
    if(ifResult.status === 'program-ended'){
      programEndIndex = ifResult.stopIndex;
      break;
    }
    if(ifResult.status === 'execution-stopped'){
      executionStop = {index:ifResult.stopIndex,stopKind:ifResult.stopKind,reason:ifResult.reason};
      break;
    }
    index = block.endIndex;
  }

  }catch(error){
    if(!(error instanceof NormalRecordingFault)) throw error;
    recordingActive = false;
    for(let i=tentativeUndo.length-1;i>=0;i--) tentativeUndo[i]();
    tentativeUndo.length = 0;
    output = committedOutput;
    recordingUsed.outputCharacters = output.length;
    inputRequest = null;
    const last = steps[steps.length-1];
    recordingStop = {stopKind:'recording-budget',resource:error.resource,limit:error.limit,attempted:error.attempted,
      lineNo:error.lineNo,lastCompletedStep:steps.length,lastCompletedLineNo:last?.lineNo ?? null};
    const text = `総記録量の安全上限で停止しました（${NORMAL_RECORDING_LABELS[error.resource]}: 上限 ${error.limit}、要求 ${error.attempted}）。${sourceLine(error.lineNo)}行目の未確定処理は反映していません。最後に確定した処理は${last ? `${sourceLine(last.lineNo)}行目のSTEP` : 'ありません'}。後続は実行しません。C言語自体の制限ではありません。`;
    steps.push({step:steps.length+1,lineNo:error.lineNo,text,stepKind:'safety-stop',lastCompletedStep:steps.length});
    warningLines.add(error.lineNo);
    addHint(hints,error.lineNo,'総記録量の安全上限で停止',text);
    executionStop = {index:error.lineNo-1,stopKind:'recording-budget',reason:text};
    programEndIndex = null;
    scanfStopIndex = null;
  }
  recordingActive = false;

  if(programEndIndex !== null){
    for(let index = programEndIndex + 1; index < executionEndIndex; index++){
      addAnalysis(analysis, index + 1, 'プログラムが終了した後なので、この行は実行されませんでした。');
    }
  }

  if(scanfStopIndex !== null){
    for(let index = scanfStopIndex + 1; index < executionEndIndex; index++){
      addAnalysis(analysis, index + 1, 'scanfで実行を停止したため、この行は実行されませんでした。');
    }
  }

  if(executionStop?.stopKind === 'waiting-input') executionStop = null;
  if(executionStop !== null && !recordingStop){
    for(let index = executionStop.index + 1; index < executionEndIndex; index++){
      addAnalysis(analysis, index + 1, executionStop.reason);
    }
  }

  if(!hasMain){
    addHint(hints, null, 'main関数が見当たりません', '学習用の基本的なCプログラムでは、<code>int main(void)</code> などの開始地点を書くことが多いです。');
  }

  const missingReturnZero = !hasReturn && !hasReturnInMain;
  if(missingReturnZero){
    addHint(hints, null, 'return 0; が見当たりません', '学習用の基本形として、最後に <code>return 0;</code> を書く形も確認しておきましょう。');
  }

  if(mainRange && !mainRange.closed){
    addHint(hints, mainRange.openIndex + 1, 'main関数の終わりを確認', 'main関数を閉じる波かっこが見つからないため、コードの実行を停止しました。');
    warningLines.add(mainRange.openIndex + 1);
  }

  for(const index of extraClosingBraceIndices){
    addHint(hints, index + 1, '波かっこの数を確認', 'この閉じ波かっこ <code>}</code> に対応する開き波かっこがありません。');
    warningLines.add(index + 1);
  }
  for(const index of new Set(unclosedBraceIndices)){
    if(index === mainRange?.openIndex && !mainRange.closed) continue;
    addHint(hints, index + 1, '波かっこの数を確認', 'この行の開き波かっこ <code>{</code> に対応する閉じ波かっこを確認できません。');
    warningLines.add(index + 1);
  }

  const slotsBySource = normalized ? originalLines.map(()=>[]) : null;
  if(normalized) normalized.lineMap.forEach((line,index)=>slotsBySource[line-1].push(index+1));
  const previewHtml = originalLines.map((line, index) => {
    const lineNo = index + 1;
    const slots = slotsBySource?.[index] ?? [lineNo];
    const classes = [
      slots.some(slot=>executedLines.has(slot)) ? 'executed-line' : '',
      slots.some(slot=>warningLines.has(slot)) ? 'warning-highlight' : ''
    ].filter(Boolean).join(' ');
    const safeText = escapeHtml(line) || '&nbsp;';
    const lineAnalysis = slots.filter(slot=>!normalized || slots.length===1 || normalized.originalText[slot-1].trim())
      .flatMap(slot=>analysis[slot] || []);
    const analysisHtml = lineAnalysis.length
      ? `<div class="line-analysis">${lineAnalysis.map(text => `<div class="line-analysis-item">${text}</div>`).join('')}</div>`
      : `<div class="line-analysis line-analysis-empty">この行の説明はまだありません。</div>`;

    return `
      <div class="code-card ${classes}">
        <div class="code-line">
          <div class="code-line-number">${lineNo}</div>
          <div class="code-line-text">${safeText}</div>
        </div>
        ${analysisHtml}
      </div>
    `;
  }).join('');

  const scalarVariableHtml = variableOrder.map(name => {
    const value = scalarDisplay(name);
    return `<div class="variable-chip">${escapeHtml(name)} = ${escapeHtml(value)}</div>`;
  }).join('');

  function renderArrayCard(name, array, accesses = []){
    const hasUninitialized = array.values.some(value => value === UNINITIALIZED);
    const cells = array.values.map((value, index) => {
      const displayValue = value === UNINITIALIZED ? '—' : displayScalarValue(value, array.type);
      const valueLabel = value === UNINITIALIZED ? 'まだ値が入っていません' : `値 ${displayValue}`;
      const access = accesses.find(item => item.index === index) || null;
      const accessLabel = access?.mode === 'read'
        ? '参照'
        : access?.mode === 'write'
          ? '代入'
          : '';
      const accessClass = access ? ` array-cell-active array-cell-${access.mode}` : '';
      const accessAttributes = access
        ? ` data-source-index="${escapeHtml(access.sourceIndex)}" data-resolved-index="${access.resolvedIndex}"`
        : '';
      return `
        <div class="array-cell${accessClass}"${accessAttributes} aria-label="${escapeHtml(name)}[${index}]：${escapeHtml(valueLabel)}${accessLabel ? `、${accessLabel}` : ''}">
          ${accessLabel ? `<div class="array-access-label">${accessLabel}</div>` : ''}
          <div class="array-value">${escapeHtml(displayValue)}</div>
          <div class="array-index">[${index}]</div>
        </div>
      `;
    }).join('');
    const legend = hasUninitialized
      ? `<div class="array-legend">—：まだ値を入れていない要素</div>`
      : '';
    const variableAccess = accesses.find(access => access.indexKind === 'variable' || access.indexKind === 'expression');
    const resolution = variableAccess && Number.isInteger(variableAccess.resolvedIndex)
      ? `<div class="array-access-resolution"><code>${escapeHtml(name)}[${escapeHtml(variableAccess.sourceIndex)}]</code><span aria-hidden="true">→</span><code>${escapeHtml(name)}[${variableAccess.resolvedIndex}]</code></div>`
      : '';

    return `
      <section class="array-card" aria-label="配列 ${escapeHtml(name)}">
        <div class="array-card-header">
          <strong>配列 <code class="array-name">${escapeHtml(name)}</code></strong>
          <span class="array-type">${array.type}[${array.length}]</span>
        </div>
        ${resolution}
        <div class="array-scroll" tabindex="0" aria-label="配列 ${escapeHtml(name)} の要素一覧">
          <div class="array-row">${cells}</div>
        </div>
        ${legend}
      </section>
    `;
  }

  const arrayHtml = arrayOrder
    .map(name => renderArrayCard(name, arrays[name]))
    .join('');

  const variableHtml = scalarVariableHtml || arrayHtml
    ? `${scalarVariableHtml}${arrayHtml}`
    : `<div class="note">変数の状態はまだありません。</div>`;

  // 圧縮後もSTEP番号が連番になるよう、最終表示の直前に振り直します。
  steps.forEach((item, index) => {
    if(trace && item.stepKind !== 'safety-stop') trace.flow(item.step, index + 1, item.omittedRange);
    item.step = index + 1;
  });

  const stepHtml = steps.length
    ? steps.map(item => {
      const arrayViewsHtml = (item.arrayViews || [])
        // 従来DOMはアクセス一覧の契約を維持。Liteはbridgeで宣言も描画します。
        .filter(view => view && view.accesses.length)
        .map(view => renderArrayCard(view.name, view, view.accesses))
        .join('');
      return `
        <div class="step-card">
          <strong>STEP ${item.step}</strong> <span class="dim">${sourceLine(item.lineNo)}行目</span><br>${item.text}
          ${arrayViewsHtml ? `<div class="step-array-views">${arrayViewsHtml}</div>` : ''}
        </div>
      `;
    }).join('')
    : `<div class="note">まだ実行できるステップはありません。</div>`;

  document.getElementById('outputResult').textContent = output || '出力はまだありません。';
  document.getElementById('variableState').innerHTML = variableHtml;
  document.getElementById('stepResult').innerHTML = stepHtml;
  document.getElementById('codePreview').innerHTML = previewHtml;
  document.getElementById('hintResult').innerHTML = hints.length
    ? hints.join('') + `<div class="hint"><b>見方のコツ</b><br>このツールは答えを出すためではなく、<span class="highlight">変数の中身がいつ・なぜ変わるか</span>を見るためのものです。まずはSTEPと変数チップを対応させて読んでみましょう。</div>`
    : `<div class="hint"><b>大きなミスは見つかっていません。</b><br>次は、各STEPを自分の言葉で説明できるか試してみましょう。</div>`;

  // 従来のDOM出力と並行して、解析済みの実データをLite画面へ渡します。
  const hasWarnings = warningLines.size > 0 || !hasMain || !mainRange?.closed;
  const inputRequired = inputRequest !== null && !hasWarnings;
  // SymbolはJSON配列中でnullになるため、初期化状態を明示して境界でコピーします。
  function publicArrayView(view){
    return {
      name:view.name, type:view.type, length:view.length,
      values:view.values.map(value => value === UNINITIALIZED ? null : value),
      initialized:view.values.map(value => value !== UNINITIALIZED),
      accesses:(view.accesses || []).map(access => ({
        ...access,
        value:access.value === UNINITIALIZED || access.value === undefined ? null : access.value,
        initialized:access.value !== UNINITIALIZED && access.value !== undefined,
        ...(Object.prototype.hasOwnProperty.call(access, 'previousValue') ? {
          previousValue:access.previousValue === UNINITIALIZED ? null : access.previousValue,
          previousInitialized:access.previousValue !== UNINITIALIZED
        } : {})
      }))
    };
  }
  window.cVisualizerLiteResult = {
    steps:steps.map(item => ({ ...item,
      ...(item.arrayViews ? {arrayViews:item.arrayViews.filter(Boolean).map(publicArrayView)} : {})
    })),
    output,
    arrays:arrayOrder.map(name => publicArrayView({name, ...arrays[name]})),
    variables:variableOrder.map(name => [
      name, scalarDisplay(name)
    ]),
    variableTypes:{ ...variableTypes },
    learningHints:{ missingReturnZero },
    executionStop:recordingStop || (executionStop ? {stopKind:executionStop.stopKind,lineNo:executionStop.index+1}
      : scanfStopIndex !== null && !inputRequest ? {stopKind:'input-error',lineNo:scanfStopIndex+1} : null),
    recordingBudget:{limits:{...NORMAL_RECORDING_LIMITS},used:{...recordingUsed}},
    hasMain,
    hasWarnings,
    inputRequired,
    inputRequest:inputRequired ? inputRequest : null,
    diagnostics:(hints.diagnostics || []).map(item => {
      const detail = document.createElement('div');
      detail.innerHTML = item.message;
      return { ...item, message:detail.textContent };
    }),
    warningText:[...document.querySelectorAll('#hintResult .warning-line')]
      .map(item => {
        const title = item.querySelector('strong')?.textContent.trim() || '';
        const detail = item.textContent.slice(title.length).trim();
        return title && detail ? `${title}：${detail}` : (title || detail);
      })
  };
  const result=window.cVisualizerLiteResult;
  const traceRecord=trace?.finish(result,slotsBySource?.map(slots=>slots.length));
  if(normalized){
    const withSourceLocations=(entry,fields)=>({
      ...entry,
      ...Object.fromEntries(fields.filter(field=>Object.hasOwn(entry,field))
        .map(field=>[field,sourceLine(entry[field])]))
    });
    result.steps=result.steps.map(step=>({
      ...withSourceLocations(step,['lineNo']),
      ...(step.loopDecision && {loopDecision:withSourceLocations(step.loopDecision,['headerLineNo'])}),
      ...(step.branchDecision && {branchDecision:withSourceLocations(step.branchDecision,['chainStartLine'])}),
      ...(step.breakDecision && {breakDecision:{
        ...withSourceLocations(step.breakDecision,['headerLineNo','endLineNo','nextLineNo','breakLineNo']),
        conditions:step.breakDecision.conditions.map(condition=>withSourceLocations(condition,['lineNo']))
      }}),
      ...(step.omittedRange && {omittedRange:withSourceLocations(step.omittedRange,['sourceLine'])}),
      ...(step.omittedInputs && {omittedInputs:step.omittedInputs.map(input=>withSourceLocations(input,['lineNo']))})
    }));
    if(result.inputRequest) result.inputRequest=withSourceLocations(result.inputRequest,['lineNo']);
    if(result.executionStop) result.executionStop=withSourceLocations(result.executionStop,['lineNo','lastCompletedLineNo']);
    result.diagnostics=result.diagnostics.map(item=>withSourceLocations(item,['lineNo']));
  }
  return traceRecord;
}

initializeCodeEditor();
initializeScanfInput();
initializeScopeAccordion();
initializeBackToTop();
initializeResponsiveAutoGrow();
visualizeCode();
