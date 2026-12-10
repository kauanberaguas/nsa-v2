/*
 * background.js — entrega ao app Boletim de Bolso (no seu computador) os dados que a
 * aba do NSA leu. O app escuta só em 127.0.0.1:47811, ou seja, nada sai do seu PC.
 */
const APP = 'http://127.0.0.1:47811';

async function pingApp() {
  try {
    const r = await fetch(APP + '/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json();
    return { ok: !!(j && j.ok), versao: j && j.versao };
  } catch (e) {
    return { ok: false };
  }
}

async function enviarAoApp(pacote) {
  try {
    const r = await fetch(APP + '/dados', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pacote),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return { ok: false, erro: j.erro || 'O app recusou os dados (' + r.status + ')' };
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: 'O app Boletim de Bolso não está aberto neste computador.' };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.tipo) return false;
  if (msg.tipo === 'ping') {
    pingApp().then(sendResponse);
    return true;
  }
  if (msg.tipo === 'enviar') {
    enviarAoApp({ origin: msg.origin, dados: msg.dados }).then(sendResponse);
    return true;
  }
  return false;
});
