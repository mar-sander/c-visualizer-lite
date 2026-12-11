/* RUN/INPUT操作と製品のTABLEを、独立した実ブラウザーのページで確認します。 */
async function runLiteGuideChecks(frame, width) {
  const w=frame.contentWindow, d=w.document;
  const query=selector=>d.querySelector(selector);
  const button=id=>d.getElementById(id);
  const editor=query('.CodeMirror').CodeMirror;
  const rows=[];
  const assert=(condition,message)=>{if(!condition) throw new Error(message);};
  const wait=async (condition, phase)=>{
    for(let n=0;n<180;n++){
      if(condition()) return;
      await new Promise(resolve=>w.setTimeout(resolve,20));
    }
    throw new Error('Timeout: '+phase);
  };
  const state=()=>w.cVisualizerLiteResult;
  const complete=()=>w.eval('hasCurrentResult() && !pendingRunSuccess && !pendingInputInjection && !resultReveal');
  const latestTrace=()=>w.eval('LiteTraceProjection.getCurrentTrace()?.record');
  function setInput(value){
    const field=button('scanfInput');
    field.value=value;
    field.dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  const stepInputs=()=>state().steps.filter(step=>step.scanfInput).map(step=>step.scanfInput.inputLineIndex);
  try{
    editor.setValue(LiteDo1Fixtures.reciprocal);
    const initialHistory=w.eval('historyEntries.length');
    button('visualize').click();
    await wait(()=>state()?.inputRequest?.ordinal===1 && query('.waiting-state'),'最初の待機');
    for(const [input,ordinal] of [['0',2],['0\n0',3],['0\n0\n4',null]]){
      setInput(input);
      button('input-submit').click();
      if(ordinal){
        await wait(()=>state()?.inputRequest?.ordinal===ordinal && query('.waiting-state') &&
          w.eval('!pendingInputInjection'),'再入力 '+ordinal);
        assert(w.eval('historyEntries.length')===initialHistory,'途中で履歴を登録した');
        assert(stepInputs().length===ordinal-1,'入力STEPが重複した');
        const record=latestTrace();
        const count=record?.events.filter(event=>event.kind==='loop-condition').length;
        assert(count===ordinal-1,'入力待ちのTRACE判定数 '+count+' / '+(ordinal-1));
      }else await wait(complete,'RESULT');
    }
    assert(state().output==='n を入力：n を入力：n を入力：4 の逆数は0.250000\n','最終出力が不一致');
    assert(JSON.stringify(stepInputs())==='[0,1,2]','入力行の対応が不一致');
    assert(query('.result-value')?.textContent.includes('0.250000'),'RESULT表示が不一致');
    assert(query('.result-value')?.querySelectorAll('.input-notation').length===3,
      '入力表示の個数が不一致');
    assert(w.eval('historyEntries.length')===initialHistory+1,'完了履歴の数が不一致');
    rows.push({name:'RUNとINPUTで0→0→4、出力・入力・履歴',pass:true});

    query('.result-flow-button').click();
    await wait(()=>query('.trace-visit'),'TRACE TABLE');
    assert(query('.trace-visit h3').textContent.includes('DO-WHILE'),'後判定ループ名が違います');
    const traceRows=[...d.querySelectorAll('.trace-visit tbody tr')];
    assert(traceRows.map(row=>row.dataset.result).join(',')==='yes,yes,no','TRACE判定の順序が不一致');
    assert(traceRows.map(row=>row.querySelector('td:last-child .trace-value').textContent.trim()).join(',')==='0,0,4',
      'TRACEの後判定時の変数値が不一致');
    assert(traceRows.every(row=>row.querySelector('.trace-condition').textContent==='n == 0'),'TRACE条件式が不一致');
    query('.trace-next').click();
    const count=state().steps.length;
    let castSeen=false, postSeen=false;
    for(let n=0;n<count;n++){
      castSeen ||= button('flow-content').textContent.includes('明示変換：int 4 → float');
      postSeen ||= Boolean(query('.while-decision-card')?.textContent.includes('後判定'));
      button('step-next').click();
    }
    assert(castSeen&&postSeen,'STEPに型変換と後判定がない');
    rows.push({name:'TRACEの反復、STEP後判定、float変換',pass:true});
  }catch(error){rows.push({name:'do-while UI',pass:false,error:error.message});}
  return {width,rows,results:{}};
}
