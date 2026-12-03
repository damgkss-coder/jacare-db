const SUPPLIER_HOSTS = new Set(['tecnoplataformas.com', 'www.tecnoplataformas.com']);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'JACARE_SUPPLIER_PAGE') return;
  (async () => {
    try {
      const pageUrl = new URL(message.payload?.url || sender.tab?.url || '');
      if (!SUPPLIER_HOSTS.has(pageUrl.hostname)) throw new Error('Dominio de proveedor no autorizado.');
      const { url, token, autoSync = false } = await chrome.storage.local.get(['url', 'token', 'autoSync']);
      if (!url || !token) throw new Error('Configura primero la dirección y el token de JACARE.');
      if (message.automatic && !autoSync) throw new Error('Sincronización automática desactivada.');
      const text = String(message.payload?.text || '').trim().slice(0, 12000);
      if (text.length < 30) throw new Error('No se encontró suficiente contenido visible.');
      const key = 'supplier:last:' + pageUrl.pathname + pageUrl.search;
      const previous = await chrome.storage.local.get([key]);
      if (message.automatic && previous[key] === message.payload.fingerprint) {
        sendResponse({ ok: true, unchanged: true });
        return;
      }
      const response = await fetch(url.replace(/\/$/, '') + '/api/inbox/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ text, url: pageUrl.href, title: String(message.payload?.title || 'TecnoPlataformas').slice(0, 150) })
      });
      if (response.status === 401) throw new Error('Token de importación incorrecto.');
      if (!response.ok) throw new Error('JACARE respondió ' + response.status + '.');
      if (message.automatic) await chrome.storage.local.set({ [key]: message.payload.fingerprint });
      sendResponse({ ok: true, unchanged: false });
    } catch (error) {
      sendResponse({ ok: false, error: error.message || 'No se pudo enviar la página.' });
    }
  })();
  return true;
});
