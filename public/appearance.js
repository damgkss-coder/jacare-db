/* UI preferences only. Do not cache private records or change the session. */
(() => {
  const key = 'jacare.appearance.v1';
  const modes = ['system', 'light', 'dark'];
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const valid = value => modes.includes(value) ? value : 'system';
  let mode = 'system';
  try { mode = valid(localStorage.getItem(key)); } catch {}
  function apply() {
    const actual = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
    document.documentElement.dataset.appearance = actual;
    document.documentElement.dataset.appearancePreference = mode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', actual === 'dark' ? '#17201e' : '#f6f8f4');
    for (const control of document.querySelectorAll('select[data-appearance]')) control.value = mode;
  }
  apply();
  if (media.addEventListener) media.addEventListener('change', apply);
  else media.addListener(apply);
  document.addEventListener('change', event => {
    if (!event.target.matches('select[data-appearance]')) return;
    mode = valid(event.target.value);
    try { localStorage.setItem(key, mode); } catch {}
    apply();
  });
  window.addEventListener('storage', event => {
    if (event.key === key) { mode = valid(event.newValue); apply(); }
  });
  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('app');
    if (root) new MutationObserver(() => apply()).observe(root, {childList: true});
    apply();
  });
  document.addEventListener('click', event => {
    const toggle = event.target.closest('[data-mobile-menu]');
    const nav = document.querySelector('#app > header > nav');
    if (!nav) return;
    if (toggle) {
      const open = nav.classList.toggle('mobile-expanded');
      toggle.setAttribute('aria-expanded', String(open));
    } else if (nav.classList.contains('mobile-expanded') &&
        (event.target.closest('nav [data-action="nav"]') || !event.target.closest('nav'))) {
      nav.classList.remove('mobile-expanded');
      document.querySelector('[data-mobile-menu]')?.setAttribute('aria-expanded', 'false');
    }
  });
})();
