const $ = id => document.getElementById(id), status = (m, ok) => { $('status').textContent = m; $('status').className = ok ? 'ok' : 'err'; };
const load = () => chrome.storage.local.get(['url', 'token', 'autoSync']);
async function init() {
  const { url = '', token = '', autoSync = false } = await load();
  $('url').value = url; $('token').value = token; $('autoSync').checked = autoSync;
  if (!url || !token) $('cfg').open = true;
}
$('autoSync').addEventListener('change', async () => {
  await chrome.storage.local.set({ autoSync: $('autoSync').checked });
  status($('autoSync').checked ? 'Sincronización activada. Mantén abierta una página de TecnoPlataformas en Brave.' : 'Sincronización automática desactivada.', true);
});
$('save').addEventListener('click', async () => {
  try {
    const u = new URL($('url').value.trim());
    if (u.protocol !== 'https:') throw Error('La dirección debe empezar con https://');
    const token = $('token').value.trim();
    if (token.length < 32) throw Error('El token debe tener al menos 32 caracteres.');
    if (!await chrome.permissions.request({ origins: [u.origin + '/*'] })) throw Error('Hace falta permitir el acceso a tu app.');
    await chrome.storage.local.set({ url: u.origin, token });
    status('Configuración guardada.', true);
  } catch (e) { status(e.message, false); }
});
$('send').addEventListener('click', async () => {
  try {
    const { url, token } = await load();
    if (!url || !token) throw Error('Primero configura tu dirección y token.');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ text: (getSelection().toString().trim() || document.body.innerText || '').slice(0, 12000), url: location.href, title: document.title.slice(0, 150) })
    });
    if (!result?.text || result.text.length < 5) throw Error('La página no tiene texto visible.');
    const r = await fetch(url.replace(/\/$/, '') + '/api/inbox/push', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(result) });
    if (r.status === 401) throw Error('Token incorrecto.');
    if (!r.ok) throw Error('JACARE respondió ' + r.status + '.');
    status('Enviado. Ábrelo en Distribuidores → Bandeja.', true);
  } catch (e) { status(e.message, false); }
});
init();
