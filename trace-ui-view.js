/* TRACE TABLE draws a committed, bounded projection. App owns the active view. */
const TraceTableView = (() => {
  'use strict';

  function el(tag, cls, text){
    const node = document.createElement(tag);
    if(cls) node.className=cls;
    if(text !== undefined) node.textContent=text;
    return node;
  }
  const functionDisclosureStates=new WeakMap();
  const digits=n=>String(n).padStart(2,'0');
  const executionLabel={
    'waiting-input':'入力待ち', 'safety-stop':'安全停止',
    error:'エラー', diagnostic:'診断', 'warning-continued':'警告ありで実行'
  };

  function focus(node){
    if(!node) return;
    node.focus({preventScroll:true});
    const box=node.getBoundingClientRect();
    if(box.top<0 || box.bottom>innerHeight) node.scrollIntoView({block:'nearest'});
  }

  function button(text, action, cls='trace-button'){
    const node=el('button',cls,text);
    node.type='button';
    node.addEventListener('click',action);
    return node;
  }

  function makeCell(value,note,update){
    const state = el('span',value?.state==='value'?'trace-value':'trace-missing',TraceNotebook.text(value));
    const td = el('td','trace-cell');
    td.append(state);
    if(note) td.append(el('small','trace-cell-note',note));
    if(update) td.append(el('small','trace-cell-note','更新後 '+TraceNotebook.text(update)));
    return td;
  }

  function makeWhileCell(cell,time){
    if(cell.value===null){
      const td=el('td','trace-cell');
      td.append(el('small','trace-cell-note',cell.note));
      return td;
    }
    const td=makeCell(cell.value,cell.note);
    if(cell.transition){
      const {value,label}=cell.transition;
      const pair=el('span','trace-value');
      const visible=el('span','',TraceNotebook.text(cell.value)+' → ');
      const after=el('span',value.state==='value'?'':'trace-missing',TraceNotebook.text(value));
      pair.setAttribute('aria-hidden','true');
      pair.append(visible,after);
      const accessible=el('span','trace-sr-only','判定時 '+TraceNotebook.text(cell.value)+'、'+label+' '+TraceNotebook.text(value));
      td.firstElementChild.replaceWith(pair,accessible);
    }else if(cell.point || time==='判定時 → 本体後'){
      const phase=cell.point || '判定時と本体後 ';
      td.prepend(el('span','trace-sr-only',phase));
    }
    return td;
  }

  function whileDecisionNote(row){
    if(row.source.kind === 'do-while'){
      return row.end==='break' ? 'breakで終了' : row.next === 'limit' ? '後判定で上限停止' : row.condition ? '次の反復へ' : '本体実行後に終了';
    }
    if(!row.condition) return '本体未実行';
    if(row.next==='limit') return '上限で停止・本体未実行';
    if(row.end==='break') return 'break';
    if(row.end==='program-ended' || row.end==='return' || row.returnObserved) return 'return で終了';
    if(row.bodyEndSeq!==null) return '';
    return row.end==='incomplete' ? (row.iteration ? '本体終了は未収録' : '本体未収録') : '本体の途中で停止';
  }

  function renderAccesses(view, visit, row, key){
    const td = el('td','trace-cell trace-access-cell');
    const accesses = row.accesses.get(key) || [];
    if(!accesses.length){
      const known = !row.condition || row.next==='limit' || row.bodyEndSeq!==null;
      td.append(el('span','trace-missing',known?'— 未参照':'— 未収録'));
      return td;
    }
    const first=accesses[0], value=access=>TraceNotebook.text({state:'value',value:access.value});
    const identical = accesses.every(access => access.id===first.id && value(access)===value(first) &&
      access.mode===first.mode && access.order===first.order && access.phase===first.phase);
    const text = identical ? value(first) : accesses.slice(0,3).map(value).join(' → ');
    td.append(el('span','trace-value',text+(accesses.length>3&&!identical?' …':'')));
    if(identical){
      td.append(el('small','trace-cell-note',
        (first.order==='evaluation'?(first.mode==='write'?'書込 ':'読取 '):(first.mode==='write'?'記録上の書込 ':'記録上の読取 '))+
        first.id+(accesses.length>1?' ×'+accesses.length:'')+
        (visit.kind==='while' && first.phase==='本体内の条件'?'（本体内の条件）':'')));
      if(accesses.length===1) return td;
    }
    const detail = el('details','trace-access-detail');
    detail.append(el('summary','',''+accesses.length+'件の参照・書込'));
    const list = el('ol');
    function addBatch(from){
      if(!view.isCurrent()) return;
      for(const access of accesses.slice(from,from+20)){
        const mode=access.mode==='read'?'読取':'書込';
        list.append(el('li','',access.phase+' '+mode+' '+access.id+' = '+value(access)+
          '（'+(access.order==='evaluation'?'評価順':'記録順')+'、記録 '+access.seq+'）'));
      }
      if(from+20<accesses.length){
        const more=button('続きの記録',()=>{
          more.remove();
          addBatch(from+20);
        },'trace-button trace-button-small');
        list.after(more);
      }
    }
    detail.addEventListener('toggle',()=>{if(detail.open && !list.childNodes.length) addBatch(0);});
    detail.append(list);
    td.append(detail);
    return td;
  }

  function disclosure(view, label, content, open=false, onToggle){
    const body=el('div','trace-nest-content');
    body.id='trace-inner-'+(++view.disclosureId);
    const trigger=button('',()=>view.perform(()=>setOpen(body.hidden)),'trace-disclosure');
    trigger.setAttribute('aria-controls',body.id);
    const chevron=el('span','trace-chevron');
    chevron.setAttribute('aria-hidden','true');
    trigger.append(label,chevron);
    function setOpen(expanded){
      if(expanded && !body.childNodes.length) body.append(content());
      body.hidden=!expanded;
      trigger.setAttribute('aria-expanded',String(expanded));
      onToggle?.(expanded);
    }
    setOpen(open);
    const group=el('div','trace-disclosure-wrap');
    group.append(trigger,body);
    return group;
  }

  function childDisclosure(view, child, parent, row, depth){
    const parentValue = parent.control ? view.model.label(parent.control)+' = '+TraceNotebook.text(row.conditionAt[parent.control])
      : '反復 '+row.candidate;
    const label=el('span','trace-disclosure-label');
    label.append(el('span','',parentValue+' のときの内側ループ'),el('small','',row.candidate+'回目 · '+child.header+'行目'));
    return disclosure(view,label,()=>renderVisit(view,child,depth+1));
  }

  function functionDisclosure(view,visit,state){
    const label=el('span','trace-disclosure-label');
    const partial=!view.model.info.coverage.complete && !visit.exit;
    const iterations=(partial?'記録内 ':'')+visit.iterations+'回反復';
    const returned=visit.callReturn==null?'':'　戻り値 '+visit.callReturn;
    const heading=visit.kind==='do-while'?'DO-WHILE':visit.kind==='while'?'WHILE':'LOOP';
    const context=visit.call ? visit.callLabel+'・'+visit.call.id+'回目' : visit.callLabel;
    label.append(el('span','',heading+' '+digits(visit.number)+'　'+visit.header+'行目'),
      el('small','',context),el('small','',iterations+returned));
    return disclosure(view,label,()=>renderVisit(view,visit),state.open.has(visit.id),expanded=>{
      if(expanded) state.open.add(visit.id);
      else state.open.delete(visit.id);
    });
  }

  function renderVisit(view, visit, depth=0){
    const {model}=view;
    const postTest=visit.kind==='do-while';
    const isWhile=visit.kind==='while'||postTest;
    const heading=(postTest?'DO-WHILE ':isWhile?'WHILE ':'LOOP ')+digits(visit.number);
    const section=el('section','trace-visit');
    section.dataset.visit=visit.id;
    section.dataset.depth=depth;
    const head=el('header','trace-visit-head');
    const top=el('div','trace-visit-caption');
    const close=model.exit(visit);
    top.append(el(depth?'h4':'h3','',heading),el('small','',visit.header+'行目'));
    if(visit.call) head.append(el('p','trace-notice',visit.callLabel+'・'+visit.call.id+'回目（呼出元 '+visit.call.line+'行目）'));
    head.prepend(top);
    head.append(el('code','trace-source',visit.code|| (isWhile?'while (…)':'for (…)')));
    if(visit.initial){
      const initial=visit.initial.writes[0];
      head.append(el('p','trace-notice','初期化　'+model.label(initial.id)+' = '+TraceNotebook.text(initial.after)));
    }
    if(visit.referencesIncomplete) head.append(el('p','trace-notice','条件に現れる変数を確認できませんでした。'));
    const slot=el('div','trace-page');
    section.append(head,slot);
    const n=visit.conditions.length;
    if(!n){
      slot.append(el('p','trace-notice',close.caption));
      return section;
    }
    if(visit.omitted){
      const order=isWhile?'条件の参照、本体の書込み順に表示。':'本体・ヘッダの観測順に表示。';
      head.append(el('p','trace-notice',order+'他 '+visit.omitted+' 列は省略しています。'));
    }
    const pagination=el('div','trace-pages');
    const amount=el('span','trace-page-range');
    const previous=button('← 前の行',()=>view.perform(()=>show(pageIndex-1)));
    const next=button('次の行 →',()=>view.perform(()=>show(pageIndex+1)));
    const last=button('最後へ',()=>view.perform(()=>show(Math.ceil(n/model.PAGE)-1)));
    let pageIndex = 0;
    const canSummarize = view.partial && n>model.PAGE;
    let summarized = canSummarize;
    if(canSummarize){
      const toggle=button('取得した行を詳しく見る',()=>view.perform(()=>{
        summarized=!summarized;
        show(pageIndex,true);
        toggle.textContent=summarized?'取得した行を詳しく見る':'代表行に戻る';
        toggle.setAttribute('aria-expanded',String(!summarized));
      }));
      toggle.setAttribute('aria-expanded','false');
      head.append(toggle);
    }
    if(n>model.PAGE){
      amount.setAttribute('aria-live','polite');
      pagination.append(amount,previous,next,last);
      section.append(pagination);
    }

    function header(name, caption){
      const node=el('th','',name);
      node.scope='col';
      if(caption) node.append(el('small','trace-column-time',caption));
      return node;
    }

    function show(index, initial=false){
      if(summarized){
        draw(model.summary(visit),index,initial);
        return;
      }
      const page=model.page(visit,index);
      draw(page,index,initial);
    }

    function draw(page,index,initial){
      if(!page.rows.length) return;
      pageIndex=index;
      pagination.hidden=summarized;
      const table=el('table','trace-grid');
      const accessible=el('caption','trace-sr-only',heading+' '+visit.header+'行目');
      const thead=el('thead');
      const headings=el('tr');
      headings.append(isWhile ? header(postTest?'反復':'判定順') : header(visit.control?model.label(visit.control):'反復',visit.control?'判定時':'判定順'),
        header('条件式'),header('判定'));
      for(const key of visit.arrayColumns) headings.append(header(key,'実際の参照・書込'));
      for(const id of visit.scalars) headings.append(header(model.label(id),model.columnTime(visit,id)));
      thead.append(headings);
      const body=el('tbody');
      const children=el('div','trace-inner-list');
      for(const [rowIndex,row] of page.rows.entries()){
        if(summarized && rowIndex===page.beforeGap){
          const gap=el('tr','trace-summary-gap');
          const text=el('td','',`実際に取得した行のうち ${page.omitted} 行を表示省略`);
          text.colSpan=headings.children.length;
          gap.append(text);
          body.append(gap);
        }
        const tr=el('tr');
        tr.dataset.seq=row.seq;
        tr.dataset.result=row.condition===null?'not-evaluated':row.condition?'yes':'no';
        const key=el('th','trace-value',visit.control?TraceNotebook.text(row.conditionAt[visit.control]):String(row.candidate));
        key.scope='row';
        const condition=el('td','trace-condition',row.expression);
        if(row.expression!==row.originalExpression){
          condition.title=row.originalExpression;
          if(isWhile) condition.setAttribute('aria-label',row.originalExpression+'。評価結果 '+row.expression);
        }
        const decision=el('td','trace-decision');
        decision.append(el('span','trace-choice',row.condition===null?'—':row.condition?'YES':'NO'));
        if(isWhile){
          const note=whileDecisionNote(row);
          if(note) decision.append(el('small','trace-cell-note',note));
        }else if(row.next==='limit') decision.append(el('small','trace-cell-note','上限で停止'));
        else if(row.end==='break') decision.append(el('small','trace-cell-note','break'));
        if(visit.call && view.onStep && row.flow?.state==='visible'){
          const jump=button('STEP '+row.flow.step,()=>view.perform(()=>view.onStep(row.flow.step-1)), 'trace-button trace-button-small');
          decision.append(jump);
        }
        tr.append(key,condition,decision);
        for(const key of visit.arrayColumns) tr.append(renderAccesses(view,visit,row,key));
        for(const id of visit.scalars){
          const cell=model.cell(row,id);
          tr.append(isWhile ? makeWhileCell(cell,model.columnTime(visit,id)) : makeCell(cell.value,cell.note,cell.update));
        }
        body.append(tr);
        for(const child of row.children) children.append(childDisclosure(view,child,visit,row,depth));
      }
      table.append(accessible,thead,body);
      const scroll=el('div','trace-table-scroll');
      scroll.tabIndex=0;
      scroll.setAttribute('role','region');
      scroll.setAttribute('aria-label',heading+'の表をスクロール');
      scroll.append(table);
      slot.replaceChildren(scroll);
      if(children.childNodes.length) slot.append(children);
      if(!summarized){
        amount.textContent=(page.start+1)+'–'+(page.start+page.rows.length)+' / '+n+' 行を表示';
        previous.disabled=index===0;
        next.disabled=last.disabled=page.start+page.rows.length>=n;
      }
      if(!initial) focus(scroll);
    }

    show(0,true);
    const footer=el('footer','trace-exit');
    footer.append(el('strong','',close.label ?? (close.checkpoint?'停止判定時':close.cells?'ループ終了時':'終了の記録')),
      el('p','',close.caption));
    if(close.cells){
      const values = el('dl','trace-exit-values');
      for(const id of visit.columns){
        const item=el('div');
        item.append(el('dt','',model.label(id)),el('dd','',TraceNotebook.text(close.cells[id])));
        values.append(item);
      }
      if(values.childNodes.length) footer.append(values);
    }
    if(visit.callReturn!==null && visit.callReturn!==undefined){
      footer.append(el('p','','戻り値 '+visit.callReturn+(visit.callRestore===null?'':' → main の '+visit.callRestore)));
    }
    section.append(footer);
    return section;
  }

  function render(record, sourceText, isCurrent, onFailure, onStep, partial = false){
    const model=TraceNotebook.create(record,sourceText);
    if(!model?.roots.length) return null;

    const region=el('article','trace-notebook');
    region.setAttribute('role','region');
    region.setAttribute('aria-label','TRACE TABLE');
    region.tabIndex=-1;
    const view={model,onStep,partial,disclosureId:0,
      isCurrent:()=>region.isConnected && isCurrent(region),
      perform(action){
        if(!view.isCurrent()) return;
        try{ action(); }catch(_error){ onFailure(); }
      }
    };
    const {execution,coverage}=model.info;
    const executionState=execution.state ?? execution.status;
    if(executionState!=='completed'){
      region.append(el('p','trace-notice trace-execution',executionLabel[executionState]||executionState));
    }
    if(!coverage.complete){
      region.append(el('p','trace-notice trace-cut','記録を途中で打切り。確認できるのは '+coverage.afterSeq+' 番目の観測までです。'));
    }
    const visits=el('div','trace-root-list');
    let state;
    if(model.roots.some(visit=>visit.call)){
      if(!functionDisclosureStates.has(record)) functionDisclosureStates.set(record,{open:new Set(),visible:3});
      state=functionDisclosureStates.get(record);
    }
    let current=0;
    const load=button('次のループを表示',()=>view.perform(()=>appendVisits(current+3)));
    function appendVisits(end){
      for(const visit of model.roots.slice(current,end)){
        visits.append(visit.call ? functionDisclosure(view,visit,state) : renderVisit(view,visit));
        current++;
      }
      load.hidden=current>=model.roots.length;
      if(state) state.visible=current;
    }
    appendVisits(state?.visible ?? 3);
    region.append(visits,load);
    return region;
  }

  return Object.freeze({render,button,focus});
})();
