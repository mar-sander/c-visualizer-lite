/* L-TRACE3: 検証済み記録の共通取得・列候補・有界投影。 */
const LiteTraceProjection = (() => {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const normal = node ? require('./trace-core.js') : LiteTraceCore;
  const functions = node ? require('./function-trace.js') : LiteFunctionTrace;
  const normalTables = Object.freeze(['statements', 'loops']);
  const functionTables = Object.freeze(['statements', 'calls']);
  const functionLoopTables = Object.freeze([...functionTables,'loops']);
  const MAX_COLUMNS = 64;
  const MAX_PAGE_SIZE = 256;
  const MAX_ROWS = normal.LIMITS.events;
  const MAX_SEQ = MAX_ROWS + 1;
  const pageKeys = ['offset', 'limit'];
  const projectionKeys = ['table', 'columns', 'fromSeq', 'toSeq', 'limit'];

  function invalid(reason){
    throw new TypeError('Invalid TRACE projection: ' + reason);
  }

  function integer(value, min, max){
    return Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max;
  }

  function readerFor(record){
    if(normal.isRecord(record)) return normal;
    if(functions.isRecord(record)) return functions;
    invalid('use parseTrace for external records');
  }

  function identityOf({schema, route, runId, revision, codeGeneration, inputGeneration}){
    return Object.freeze({schema, route, runId, revision, codeGeneration, inputGeneration});
  }

  function getCurrentTrace(){
    if(node || typeof functionAssistAttempt === 'undefined' || !functionAssistAttempt) return null;
    const attempt = functionAssistAttempt;
    const normalRecord = getCurrentNormalTrace();
    const functionRecord = getCurrentFunctionTrace();
    if(functionAssistAttempt !== attempt || (normalRecord !== null && functionRecord !== null)) return null;

    const isNormal = attempt.status === 'NORMAL' && !attempt.functionPath;
    const isFunction = attempt.functionPath && attempt.route === 'P2' &&
      ['WAITING_FUNCTION', 'RESULT', 'RESULT_REUSABLE', 'ERROR'].includes(attempt.status);
    const record = isNormal ? normalRecord : isFunction ? functionRecord : null;
    if(!(isNormal ? normal.isRecord(record) : functions.isRecord(record)) ||
      record.coverage.reason === 'observer-fault' || record.codeGeneration !== attempt.editGeneration ||
      record.inputGeneration !== attempt.inputGeneration) return null;

    // 通常INPUTの再解析は新しい画面attemptに結び付き、既存の論理RUNを継承する。
    // 紐付けとrevisionは既存getter・セッションが確定する。
    if(record.runId !== attempt.runId && !(isNormal && record.revision > 0 && record.runId < attempt.runId)){
      return null;
    }
    return Object.freeze({identity: identityOf(record), record});
  }

  function schemaOf(source){
    // 版だけを呼出元へ戻す。先読みした木を旧readerの処理中に保持しない。
    const root = JSON.parse(source);
    return root && Object.hasOwn(root, 'schema') ? root.schema : undefined;
  }

  function parseTrace(source){
    const cap = normal.MAX_DOCUMENT_BYTES;
    if(typeof source !== 'string' || source.length > cap) invalid('UTF-8 document limit');

    // 既存記録器の先頭schemaを短く確認する。JSON全体の検証とUTF-8計測は旧readerが行う。
    const header = /^[ \t\r\n]*\{[ \t\r\n]*"schema"[ \t\r\n]*:[ \t\r\n]*"(lite-trace\/[123])"/
      .exec(source.slice(0, 160));
    if(header?.[1] === normal.SCHEMA) return normal.parse(source);
    if(header && [functions.SCHEMA,functions.LOOP_SCHEMA].includes(header[1])) return functions.parse(source);

    // キー順・エスケープが異なる外部文書でも、先読み前にUTF-8上限を検査する。
    if(normal.bytes(source) > cap) invalid('UTF-8 document limit');
    const schema = schemaOf(source);
    if(schema === normal.SCHEMA) return normal.parse(source);
    if([functions.SCHEMA,functions.LOOP_SCHEMA].includes(schema)) return functions.parse(source);
    invalid('unsupported record schema');
  }

  function tablesFor(reader,record){
    if(reader===normal) return normalTables;
    return record.schema===functions.LOOP_SCHEMA ? functionLoopTables : functionTables;
  }

  function describeTrace(record){
    const reader = readerFor(record);
    return Object.freeze({
      identity: identityOf(record),
      tables: tablesFor(reader,record),
      observed: Object.freeze({
        fromSeq: record.events.length ? 1 : null,
        toSeq: record.coverage.afterSeq,
        eventCount: record.events.length
      }),
      execution: reader===normal ? normal.displayExecution(record) : record.execution,
      coverage: record.coverage
    });
  }

  function readOptions(options, keys){
    const values = Object.create(null);
    if(options === undefined) return values;
    if(options === null || typeof options !== 'object' || Array.isArray(options)){
      invalid('options must be a plain object');
    }
    const prototype = Object.getPrototypeOf(options);
    if(prototype !== null && prototype !== Object.prototype) invalid('options must be a plain object');
    for(const key of Reflect.ownKeys(options)){
      if(!keys.includes(key)) invalid('unknown option');
      const descriptor = Object.getOwnPropertyDescriptor(options, key);
      if(!descriptor || !Object.hasOwn(descriptor, 'value')) invalid('option must be a data property');
      if(descriptor.value === undefined) invalid('explicit undefined option');
      values[key] = descriptor.value;
    }
    return values;
  }

  function listColumns(record, options){
    const reader = readerFor(record);
    const {offset = 0, limit = MAX_COLUMNS} = readOptions(options, pageKeys);
    if(!integer(offset, 0, Number.MAX_SAFE_INTEGER) || !integer(limit, 0, MAX_PAGE_SIZE)){
      invalid('column page');
    }
    let total = 0;
    const columns = [];
    for(const event of record.events){
      for(const write of event.writes || []){
        // 旧readerが absent を宣言・仮引数束縛の初回だけに限定する。
        if(write.before.state !== 'absent') continue;
        if(total >= offset && columns.length < limit){
          const separator = write.id.indexOf(':');
          const scope = write.id.slice(0, separator);
          const name = reader === normal ? write.name : write.id.slice(separator + 1);
          const column = {id: write.id, name, type: write.type, scope, firstSeq: event.seq, declarationSeq: event.seq};
          if(Object.hasOwn(write, 'index')){
            column.arrayName = name;
            column.index = write.index;
          }
          columns.push(Object.freeze(column));
        }
        total++;
      }
    }
    const end = Math.min(offset, total) + columns.length;
    return Object.freeze({
      identity: identityOf(record),
      coverage: record.coverage,
      complete: record.coverage.complete,
      offset, limit, total,
      nextOffset: limit > 0 && end < total ? end : null,
      columns: Object.freeze(columns)
    });
  }

  function columnId(id, isNormal){
    if(typeof id !== 'string') return false;
    if(isNormal) return id.length <= 525 && /^main:[A-Za-z_]\w*(?:\[(?:0|[1-9]\d{0,5})\])?$/.test(id);
    if(id.length > 261) return false;
    const match = /^(main|([A-Za-z_]\w*)#(?:[1-9]\d?|100)):([A-Za-z_]\w*)$/.exec(id);
    return !!match && match[2] !== 'main' && (match[2]?.length ?? 0) <= 128 && match[3].length <= 128;
  }

  function selectColumns(columns, isNormal){
    if(!Array.isArray(columns) || columns.length > MAX_COLUMNS || Reflect.ownKeys(columns).length !== columns.length + 1){
      invalid('columns');
    }
    const selected = new Set();
    for(let i = 0; i < columns.length; i++){
      const descriptor = Object.getOwnPropertyDescriptor(columns, i);
      if(!descriptor || !Object.hasOwn(descriptor, 'value') ||
        !columnId(descriptor.value, isNormal) || selected.has(descriptor.value)){
        invalid('columns');
      }
      selected.add(descriptor.value);
    }
    return [...selected];
  }

  function projectTrace(record, options){
    const reader = readerFor(record);
    const isNormal = reader === normal;
    const {
      table = 'statements', columns = [],
      fromSeq = 1, toSeq = isNormal ? MAX_ROWS : MAX_SEQ, limit = MAX_ROWS
    } = readOptions(options, projectionKeys);
    if(!tablesFor(reader,record).includes(table)) invalid('table for route');
    if(!integer(fromSeq, 1, MAX_SEQ) || !integer(toSeq, fromSeq, MAX_SEQ) || !integer(limit, 0, MAX_ROWS)){
      invalid('projection range');
    }
    const selected = selectColumns(columns, isNormal);
    // 旧projectが選択行を先に数えてから、セル上限を判定しprefixを再生する。
    const data = reader.project(record, {table, columns: selected, fromSeq, toSeq, limit});
    return Object.freeze({
      schema: 'lite-trace-projection/1',
      identity: identityOf(record),
      table, columns: Object.freeze(selected),
      range: data.range,
      execution: data.execution,
      coverage: data.coverage,
      data
    });
  }

  return Object.freeze({getCurrentTrace, parseTrace, describeTrace, listColumns, projectTrace,originalLine:normal.originalLine});
})();
if(typeof module === 'object' && module.exports) module.exports = LiteTraceProjection;
