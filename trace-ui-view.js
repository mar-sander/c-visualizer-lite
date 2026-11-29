/* TRACE TABLE draws a committed, bounded projection. App owns the active view. */
const TraceTableView = (() => {
  'use strict';

  function el(tag, cls, text){
    const node = document.createElement(tag);
    if(cls) node.className=cls;
    if(text !== undefined) node.textContent=text;
    return node;
  }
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
        first.id+(accesses.length>1?' ×'+accesses.length:'')));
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

  function childDisclosure(view, child, parent, row, depth){
    const id = 'trace-inner-'+(++view.disclosureId);
    const parentValue = parent.control ? view.model.label(parent.control)+' = '+TraceNotebook.text(row.conditionAt[parent.control])
      : '反復 '+row.candidate;
    const title = el('span','',parentValue+' のときの内側ループ');
    const status = el('small','',row.candidate+'回目 · '+child.header+'行目');
    const body = el('div','trace-nest-content');
    body.id=id;
    body.hidden=true;
    const trigger=button('',()=>view.perform(()=>{
      if(!body.hidden){
        body.hidden=true;
        trigger.setAttribute('aria-expanded','false');
        return;
      }
      if(!body.childNodes.length){
        body.append(renderVisit(view,child,depth+1));
      }
      body.hidden=false;
      trigger.setAttribute('aria-expanded','true');
    }),'trace-disclosure');
    trigger.setAttribute('aria-expanded','false');
    trigger.setAttribute('aria-controls',id);
    const label = el('span','trace-disclosure-label');
    label.append(title,status);
    const chevron = el('span','trace-chevron');
    chevron.setAttribute('aria-hidden','true');
    trigger.append(label,chevron);
    const group=el('div','trace-disclosure-wrap');
    group.append(trigger,body);
    return group;
  }

  function renderVisit(view, visit, depth=0){
    const {model}=view;
    const section=el('section','trace-visit');
    section.dataset.visit=visit.id;
    section.dataset.depth=depth;
    const head=el('header','trace-visit-head');
    const top=el('div','trace-visit-caption');
    const close=model.exit(visit);
    top.append(el(depth?'h4':'h3','','LOOP '+digits(visit.number)),el('small','',visit.header+'行目'));
    head.append(top,el('code','trace-source',visit.code||'for (…)'));
    const slot=el('div','trace-page');
    section.append(head,slot);
    const n=visit.conditions.length;
    if(!n){
      slot.append(el('p','trace-notice',close.caption));
      return section;
    }
    if(visit.omitted){
      head.append(el('p','trace-notice','本体・ヘッダの観測順に表示。他 '+visit.omitted+' 列は省略しています。'));
    }
    const pagination=el('div','trace-pages');
    const amount=el('span','trace-page-range');
    const previous=button('← 前の行',()=>view.perform(()=>show(pageIndex-1)));
    const next=button('次の行 →',()=>view.perform(()=>show(pageIndex+1)));
    const last=button('最後へ',()=>view.perform(()=>show(Math.ceil(n/model.PAGE)-1)));
    let pageIndex = 0;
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
      const page=model.page(visit,index);
      if(!page.rows.length) return;
      pageIndex=index;
      const table=el('table','trace-grid');
      const accessible=el('caption','trace-sr-only','LOOP '+digits(visit.number)+' '+visit.header+'行目');
      const thead=el('thead');
      const headings=el('tr');
      headings.append(header(visit.control?model.label(visit.control):'反復',visit.control?'判定時':'判定順'),
        header('条件式'),header('判定'));
      for(const key of visit.arrayColumns) headings.append(header(key,'実際の参照・書込'));
      for(const id of visit.scalars) headings.append(header(model.label(id),'本体後'));
      thead.append(headings);
      const body=el('tbody');
      const children=el('div','trace-inner-list');
      for(const row of page.rows){
        const tr=el('tr');
        tr.dataset.seq=row.seq;
        tr.dataset.result=row.condition?'yes':'no';
        const key=el('th','trace-value',visit.control?TraceNotebook.text(row.conditionAt[visit.control]):String(row.candidate));
        key.scope='row';
        const condition=el('td','trace-condition',row.expression);
        if(row.expression!==row.originalExpression) condition.title=row.originalExpression;
        const decision=el('td','trace-decision');
        decision.append(el('span','trace-choice',row.condition?'YES':'NO'));
        if(row.next==='limit') decision.append(el('small','trace-cell-note','上限で停止'));
        else if(row.end==='break') decision.append(el('small','trace-cell-note','break'));
        tr.append(key,condition,decision);
        for(const key of visit.arrayColumns) tr.append(renderAccesses(view,visit,row,key));
        for(const id of visit.scalars){
          const cell=model.cell(row,id);
          tr.append(makeCell(cell.value,cell.note,cell.update));
        }
        body.append(tr);
        for(const child of row.children) children.append(childDisclosure(view,child,visit,row,depth));
      }
      table.append(accessible,thead,body);
      const scroll=el('div','trace-table-scroll');
      scroll.tabIndex=0;
      scroll.setAttribute('role','region');
      scroll.setAttribute('aria-label','LOOP '+digits(visit.number)+'の表をスクロール');
      scroll.append(table);
      slot.replaceChildren(scroll);
      if(children.childNodes.length) slot.append(children);
      amount.textContent=(page.start+1)+'–'+(page.start+page.rows.length)+' / '+n+' 行を表示';
      previous.disabled=index===0;
      next.disabled=last.disabled=page.start+page.rows.length>=n;
      if(!initial) focus(scroll);
    }

    show(0,true);
    const footer=el('footer','trace-exit');
    footer.append(el('strong','',close.checkpoint?'停止判定時':close.cells?'ループ終了時':'終了の記録'),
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
    section.append(footer);
    return section;
  }

  function render(record, sourceText, isCurrent, onFailure){
    const model=TraceNotebook.create(record,sourceText);
    if(!model?.roots.length) return null;

    const region=el('article','trace-notebook');
    region.setAttribute('role','region');
    region.setAttribute('aria-label','TRACE TABLE');
    region.tabIndex=-1;
    const view={model,disclosureId:0,
      isCurrent:()=>region.isConnected && isCurrent(region),
      perform(action){
        if(!view.isCurrent()) return;
        try{ action(); }catch(_error){ onFailure(); }
      }
    };
    const {execution,coverage}=model.info;
    if(execution.state!=='completed'){
      region.append(el('p','trace-notice trace-execution',executionLabel[execution.state]||execution.state));
    }
    if(!coverage.complete){
      region.append(el('p','trace-notice trace-cut','記録を途中で打切り。確認できるのは '+coverage.afterSeq+' 番目の観測までです。'));
    }
    const visits=el('div','trace-root-list');
    let current=0;
    const load=button('次のループを表示',()=>view.perform(appendVisits));
    function appendVisits(){
      for(const visit of model.roots.slice(current,current+3)){
        visits.append(renderVisit(view,visit));
        current++;
      }
      load.hidden=current>=model.roots.length;
    }
    appendVisits();
    region.append(visits,load);
    return region;
  }

  return Object.freeze({render,button,focus});
})();
