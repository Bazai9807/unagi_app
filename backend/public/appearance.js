// Run before first paint. This preference belongs to the cabinet, not the storefront.
(() => {
  const key = 'unagi.business.appearance';
  const root = document.documentElement;
  function apply(value) {
    const dark = value === 'graphite';
    root.dataset.appearance = dark ? 'graphite' : 'light';
    const button = document.getElementById('appearance-toggle');
    if (!button) return;
    button.title = dark ? 'Включить светлую тему' : 'Включить графитовую тему';
    button.setAttribute('aria-label', button.title);
  }
  try {
    apply(localStorage.getItem(key));
  } catch {
    apply('light');
  }
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.appearance);
    document.getElementById('appearance-toggle').addEventListener('click', () => {
      apply(root.dataset.appearance === 'graphite' ? 'light' : 'graphite');
      try {
        localStorage.setItem(key, root.dataset.appearance);
      } catch {
        // Keep the choice for this page even when browser storage is blocked.
      }
    });
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
