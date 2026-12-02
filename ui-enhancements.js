/* Presentation adapters: reuse v7 theme actions; preserve all learning keys. */
(() => {
  'use strict';
  const html = document.documentElement;
  const themes = [...document.querySelectorAll('[data-ui-theme]')];
  function syncTheme() {
    const selected = html.dataset.theme || 'auto';
    themes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.uiTheme === selected)));
  }
  themes.forEach(button => button.addEventListener('click', () => {
    // The original handler owns settings, storage and the canvas redraw.
    document.querySelector(`#set-theme button[data-value="${button.dataset.uiTheme}"]`)?.click();
    syncTheme();
  }));
  new MutationObserver(syncTheme).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  syncTheme();

  const main = document.getElementById('main');
  function syncSession() {
    const active = ['cards-play', 'quiz-play', 'write-play', 'travel-session'].some(id => {
      const node = document.getElementById(id);
      return node && !node.hidden && !node.closest('.view[hidden]');
    });
    html.classList.toggle('ui-in-session', active);
  }
  new MutationObserver(syncSession).observe(main, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  syncSession();

  // A split screen or layout change can resize the pad without a window resize.
  const pad = document.getElementById('write-pad');
  if (pad && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (typeof Write !== 'undefined' && typeof Practice !== 'undefined' && Practice.phase === 'write-play'
        && pad.clientWidth > 0 && (pad.clientWidth !== Write.size || (window.devicePixelRatio || 1) !== Write.dpr)) {
        Write.resize();
      }
    }).observe(pad);
  }
})();
