/* 固定候補と単体HTMLで共用する、ガイドの限定ブラウザー回帰です。 */
async function runLiteGuideChecks(frame, width, full) {
  const w = frame.contentWindow;
  const d = w.document;
  const byId = id => d.getElementById(id);
  const query = selector => d.querySelector(selector);
  const dialog = byId('guide-dialog');
  const trigger = byId('guide-open');
  const panel = byId('guide-panel');
  const nav = byId('guide-nav');
  const picker = byId('guide-select');
  const cm = query('.CodeMirror')?.CodeMirror;
  const rows = [];
  const results = {};
  const topics = ['はじめに', '基本的な使い方', '各機能の使い方', '画面・表示の調整',
    '対応構文', '未対応構文・制限事項', 'マスクモード', 'リリースノート', '開発者の想い'];

  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const pause = ms => new Promise(resolve => w.setTimeout(resolve, ms));
  async function waitFor(condition) {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (condition()) return;
      await pause(20);
    }
    throw new Error('対象の表示が時間内に現れませんでした。');
  }
  async function test(name, check) {
    try {
      await check();
      rows.push({ name, pass: true });
    } catch (error) {
      rows.push({ name, pass: false, error: error.message });
    } finally {
      if (dialog.open) dialog.close();
    }
  }
  function select(index) {
    if (width <= 660) {
      picker.value = String(index);
      picker.dispatchEvent(new w.Event('change', { bubbles: true }));
    } else {
      nav.children[index].click();
    }
  }
  const snapshot = () => JSON.stringify({
    code: cm.getValue(), selections: cm.listSelections(), scroll: cm.getScrollInfo(),
    input: byId('scanfInput').value, flow: byId('flow-content').innerHTML,
    step: byId('step-slider').value,
    summary: byId('summary-variables').innerHTML,
    accordion: byId('scanf-accordion-toggle').getAttribute('aria-expanded'),
    size: [byId('workspace-width-resizer').getAttribute('aria-valuenow'),
      byId('workspace-height-resizer').getAttribute('aria-valuenow')],
    font: byId('editor-font-reset').textContent,
    light: byId('editor-light-toggle').getAttribute('aria-checked'),
    mask: byId('editor-mask-toggle')?.getAttribute('aria-pressed'),
    marks: cm.getAllMarks().map(mark => mark.find()),
    saved: { ...w.localStorage },
    pageScroll: w.scrollY
  });
  async function preserve() {
    const before = snapshot();
    trigger.click();
    assert(dialog.open, 'ガイドが開きません。');
    select(4);
    byId('guide-close').click();
    await waitFor(() => d.activeElement === trigger);
    assert(snapshot() === before, '学習状態・履歴・画面設定のいずれかが変化しました。');
  }
  function run(code) {
    cm.setValue(code);
    byId('visualize').click();
  }
  const currentResult = () => w.eval('hasCurrentResult() && !pendingRunSuccess && !resultReveal && !pendingInputInjection');

  await test('ヘッダー・モーダル・レスポンシブ', () => {
    assert(cm && trigger.nextElementSibling.id === 'history-open', 'ヘッダーの順序が異なります。');
    assert(byId('history-open').nextElementSibling.querySelector('#sample-select'), 'SAMPLEの位置が異なります。');
    assert(d.documentElement.scrollWidth <= width, 'ページが横にはみ出しました。');
    trigger.click();
    assert(dialog.matches(':modal'), 'モーダル表示されていません。');
    assert(d.activeElement.id === 'guide-close', '初期フォーカスが閉じるボタンにありません。');
    const rect = dialog.getBoundingClientRect();
    assert(rect.left >= 0 && rect.right <= width && rect.top >= 0 && rect.bottom <= w.innerHeight, '画面外にはみ出しました。');
    assert((w.getComputedStyle(nav).display !== 'none') === (width > 660), '画面幅に合う目次形式ではありません。');
    results.dialog = { width: rect.width, height: rect.height, viewport: [w.innerWidth, w.innerHeight] };
  });
  await test('9項目・選択状態・本文スクロール・SVG・表・アコーディオン', () => {
    trigger.click();
    const html = [];
    assert(nav.children.length === topics.length && picker.options.length === topics.length, '目次の項目数が違います。');
    assert(byId('guide-topic-title').textContent === topics[0], '初期項目が違います。');
    topics.forEach((title, index) => {
      select(index);
      assert(byId('guide-topic-title').textContent === title, '本文の切り替えに失敗しました。');
      assert(nav.children[index].getAttribute('aria-current') === 'true', '選択状態がありません。');
      assert(panel.scrollTop === 0, '本文の先頭に戻りませんでした。');
      assert(panel.scrollWidth <= panel.clientWidth + 1, '本文の横幅が崩れました。');
      html.push(byId('guide-content').innerHTML);
      if (index === 2) {
        panel.scrollTop = 100;
        assert(panel.scrollTop > 0, '長い本文をスクロールできません。');
      }
      if (index === 3) assert(panel.querySelectorAll('figure svg[aria-label]').length === 2, '図解が不足しています。');
      if (index === 4) {
        const details = [...panel.querySelectorAll('details')];
        assert(details.length === 7, '構文の分類が不足しています。');
        details[2].querySelector('summary').click();
        assert(details[2].open && details[2].querySelectorAll('tbody tr').length === 4, '入出力表を展開できません。');
        details[2].querySelector('summary').click();
        assert(!details[2].open, '入出力表を閉じられません。');
      }
    });
    const message = byId('guide-content');
    assert(message.querySelectorAll('p').length === 6, '開発者の想いの段落数が違います。');
    assert(message.textContent.includes('学ぶ者の可能性を折らない。') &&
      message.textContent.includes('挑む者の勇気をくじかない。') &&
      message.textContent.includes('C Code Visualizerが、あなたにとっての「思いやりの杖」でありますように。'),
      '開発者の想いの本文が違います。');
    results.html = html;
  });
  await test('背景クリック・フォーカス復帰・連続開閉', async () => {
    for (let index = 0; index < 4; index++) {
      trigger.click();
      dialog.dispatchEvent(new w.MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
      assert(!dialog.open, '背景クリックで閉じません。');
    }
    await waitFor(() => d.activeElement === trigger);
    assert(trigger.getAttribute('aria-expanded') === 'false', '展開状態が解除されませんでした。');
  });
  await test('リリースノートの日付・本文・スクロール', () => {
    trigger.click();
    select(7);
    const notes = [...panel.querySelectorAll('.release-note')];
    assert(notes.length >= 13, '公開履歴の項目が不足しています。');
    const starts = notes.map(entry => entry.querySelector('time').dateTime);
    assert(starts.includes('2026-12-10') && starts.every((date, index) => !index || starts[index - 1] > date),
      'リリースノートの日付が違います。');
    assert(notes.every(entry => entry.querySelector('h4')?.textContent && entry.querySelector('li')),
      'タイトルまたは変更内容がありません。');
    assert(notes.every(entry => [...entry.querySelectorAll('time')].every(time =>
      /^\d{4}\.\d{2}\.\d{2}$/.test(time.textContent))), '日付表記が違います。');
    assert(panel.scrollHeight > panel.clientHeight && panel.scrollWidth <= panel.clientWidth + 1,
      'リリースノートのスクロール領域が不正です。');
    panel.scrollTop = panel.scrollHeight;
    assert(panel.scrollTop > 0, '最新から過去の項目へスクロールできません。');
    assert(byId('guide-close').getBoundingClientRect().bottom <= dialog.getBoundingClientRect().bottom,
      '閉じるボタンにアクセスできません。');
  });
  await test('キャンセル操作と項目フォーカス', async () => {
    trigger.click();
    if (width > 660) {
      nav.children[1].focus();
      nav.children[1].click();
      assert(d.activeElement.id === 'guide-topic-title', '項目選択後に本文見出しへ移動しませんでした。');
    } else {
      picker.focus();
      select(1);
      assert(d.activeElement === picker, '選択欄のフォーカスを保持できません。');
    }
    dialog.dispatchEvent(new w.Event('cancel', { cancelable: true }));
    await waitFor(() => !dialog.open && d.activeElement === trigger);
  });
  await test('履歴・SAMPLE・学習サポートとの共存', () => {
    const samples = byId('sample-select').innerHTML;
    byId('history-open').click();
    assert(byId('history-dialog').open, '履歴が開きません。');
    trigger.click();
    assert(!dialog.open, '履歴とガイドが同時に開きました。');
    byId('history-close').click();
    byId('tips-open').click();
    assert(!byId('tips-menu').hidden, '学習サポートが開きません。');
    trigger.click();
    assert(dialog.open && byId('tips-menu').hidden, '学習サポートが重なりました。');
    assert(byId('sample-select').innerHTML === samples, 'SAMPLEの選択肢が変わりました。');
  });

  if (full) {
    await test('RUN前のCODE・フォント・Light・配置・エディターのスクロール', async () => {
      cm.setValue(Array.from({ length: 80 }, (_, index) => '// 行 ' + index).join('\n'));
      cm.setCursor({ line: 65, ch: 3 });
      cm.scrollIntoView({ line: 65, ch: 3 });
      byId('editor-font-increase').click();
      byId('editor-light-toggle').click();
      for (const [id, key] of [['workspace-width-resizer', 'ArrowRight'], ['workspace-height-resizer', 'ArrowDown']]) {
        byId(id).dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true }));
      }
      await pause(50);
      assert(cm.getScrollInfo().top > 0, 'エディターをスクロールできません。');
      await preserve();
    });
    await test('ガイド掲載例のRUN・RESULT・VARIABLES・STEP', async () => {
      trigger.click();
      select(1);
      const arithmetic = panel.querySelector('pre code').textContent;
      byId('guide-close').click();
      run(arithmetic);
      await waitFor(currentResult);
      assert(w.eval('finalState.output').trim() === '2 1', '掲載例の出力が違います。');
      await preserve();
      query('.result-flow-button').click();
      byId('step-next').click();
      await preserve();
    });
    await test('ガイド掲載scanf例の入力待ち・INPUT・結果の保持', async () => {
      trigger.click();
      select(1);
      const scan = panel.querySelectorAll('pre code')[1].textContent;
      byId('guide-close').click();
      run(scan);
      await waitFor(() => query('.waiting-state'));
      if (byId('scanf-accordion-toggle').getAttribute('aria-expanded') !== 'true') byId('scanf-accordion-toggle').click();
      byId('scanfInput').value = '7';
      byId('scanfInput').dispatchEvent(new w.Event('input', { bubbles: true }));
      await preserve();
      byId('input-submit').click();
      await waitFor(currentResult);
      assert(w.eval('finalState.output').trim() === '14', 'INPUT後の出力が違います。');
    });
    await test('TRACE TABLE・Function Assistの確認画面と実行結果', async () => {
      byId('scanfInput').value = '';
      byId('scanfInput').dispatchEvent(new w.Event('input', { bubbles: true }));
      run('#include <stdio.h>\nint main(void){\n    int i, sum = 0;\n    for(i = 0; i < 4; i++){\n        sum += i;\n    }\n    printf("%d", sum);\n    return 0;\n}');
      await waitFor(currentResult);
      query('.result-flow-button').click();
      await waitFor(() => query('.trace-next'));
      await preserve();
      run('#include <stdio.h>\nint sum(int a, int b);\nint main(void){\n    int s;\n    s = sum(3, 4);\n    printf("s = %d", s);\n    return 0;\n}\nint sum(int a, int b){\n    return a + b;\n}');
      await waitFor(() => query('.function-assist-accept'));
      await preserve();
      query('.function-assist-accept').click();
      await waitFor(currentResult);
      assert(w.eval('finalState.output').trim() === 's = 7', 'Function Assistの実行結果が違います。');
      await preserve();
    });
    await test('マスクの作成・保持・元の学習状態', async () => {
      byId('secret-code-open').click();
      byId('secret-code-input').value = 'getmask';
      byId('secret-code-form').requestSubmit();
      await waitFor(() => byId('editor-mask-toggle') && !byId('secret-code-dialog').open);
      byId('editor-mask-toggle').click();
      cm.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 8 });
      cm.getWrapperElement().dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
      await waitFor(() => query('[data-code-mask]'));
      await preserve();
      assert(query('[data-code-mask]'), 'マスクが消えました。');
    });
  }
  return { width, rows, results };
}
