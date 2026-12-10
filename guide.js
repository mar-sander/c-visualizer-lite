(() => {
  'use strict';

  const trigger = document.getElementById('guide-open');
  const dialog = document.getElementById('guide-dialog');
  const closeButton = document.getElementById('guide-close');
  const nav = document.getElementById('guide-nav');
  const picker = document.getElementById('guide-select');
  const panel = document.getElementById('guide-panel');
  const title = document.getElementById('guide-topic-title');
  const content = document.getElementById('guide-content');

  function showTopic(index, focusHeading = false) {
    const topic = liteGuideTopics[index];
    title.textContent = topic.title;
    // HTMLは納品ソースに固定したガイド原稿に由来します。
    const template = document.createElement('template');
    template.innerHTML = topic.html;
    content.replaceChildren(template.content);
    panel.scrollTop = 0;
    picker.value = String(index);
    for (const [position, button] of Array.from(nav.children).entries()) {
      if (position === index) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    if (focusHeading) title.focus({ preventScroll: true });
  }

  for (const [index, topic] of liteGuideTopics.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = topic.title;
    button.setAttribute('aria-controls', panel.id);
    button.addEventListener('click', event => showTopic(index, event.detail === 0));
    nav.append(button);
    picker.add(new Option(topic.title, String(index)));
  }
  picker.addEventListener('change', () => showTopic(Number(picker.value)));

  trigger.addEventListener('click', () => {
    if (document.querySelector('dialog[open]')) return;
    showTopic(0);
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    closeButton.focus({ preventScroll: true });
  });
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right ||
        event.clientY < top || event.clientY > bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
  });
})();
