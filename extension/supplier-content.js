(() => {
  if (window.__jacareSupplierSyncInstalled) return;
  window.__jacareSupplierSyncInstalled = true;
  const INTERVAL_MS = 60_000;
  const MAX_TEXT = 12_000;
  let busy = false;

  function fingerprint(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  function capture() {
    const text = String(document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);
    return {
      text,
      url: location.href,
      title: document.title,
      fingerprint: fingerprint(location.href + '\n' + text)
    };
  }

  async function sync() {
    if (busy || document.visibilityState === 'prerender') return;
    busy = true;
    try {
      const payload = capture();
      if (payload.text.length < 30) return;
      chrome.runtime.sendMessage({ type: 'JACARE_SUPPLIER_PAGE', automatic: true, payload }, () => void chrome.runtime.lastError);
    } finally {
      busy = false;
    }
  }

  // Primera lectura y posteriores revisiones mientras esta página permanezca abierta.
  setTimeout(sync, 8_000);
  setInterval(sync, INTERVAL_MS);
  // Las aplicaciones SPA pueden cambiar de ruta sin recargar la pestaña.
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(sync, 3_000);
    }
  }, 2_000);
})();
