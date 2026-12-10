const $ = (id) => document.getElementById(id);
const NSA_URLS = ['https://nsaetec.com.br/*', 'https://*.nsaetec.com.br/*'];

function quando(ms) {
  if (!ms) return '—';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `há ${h} h` : new Date(ms).toLocaleString('pt-BR');
}

function marcar(el, texto, cls) {
  el.textContent = texto;
  el.className = cls || '';
}

async function abaDoNsa() {
  const tabs = await chrome.tabs.query({ url: NSA_URLS });
  return tabs.find((t) => /\/alunos\//i.test(t.url || '')) || tabs[0] || null;
}

async function atualizarTela() {
  const ping = await chrome.runtime.sendMessage({ tipo: 'ping' });
  marcar($('app'), ping && ping.ok ? 'aberto' : 'fechado', ping && ping.ok ? 'ok' : 'ruim');

  const aba = await abaDoNsa();
  if (!aba) marcar($('aba'), 'nenhuma aberta', 'aviso');
  else if (/\/alunos\//i.test(aba.url || '')) marcar($('aba'), 'logado', 'ok');
  else marcar($('aba'), 'falta entrar', 'aviso');

  const { status } = await chrome.storage.local.get('status');
  if (status) {
    marcar($('ultimo'), quando(status.em), status.ok ? 'ok' : 'ruim');
    if (!status.ok && status.erro) marcar($('msg'), status.erro, 'ruim');
  }
  return { ping, aba };
}

$('enviar').addEventListener('click', async () => {
  const btn = $('enviar');
  btn.disabled = true;
  marcar($('msg'), 'Enviando…');
  try {
    const aba = await abaDoNsa();
    if (!aba || !/\/alunos\//i.test(aba.url || '')) {
      marcar($('msg'), 'Abrindo o NSA. Faça o login e os dados serão enviados sozinhos.', 'aviso');
      if (aba) await chrome.tabs.update(aba.id, { active: true });
      else await chrome.tabs.create({ url: 'https://nsaetec.com.br/' });
      return;
    }
    const r = await chrome.tabs.sendMessage(aba.id, { tipo: 'sincronizar' });
    if (r && r.ok) marcar($('msg'), `Enviado! ${r.materias || ''} matérias.`, 'ok');
    else marcar($('msg'), (r && r.erro) || 'Não consegui enviar.', 'ruim');
  } catch (e) {
    marcar($('msg'), 'Recarregue a aba do NSA (F5) e tente de novo.', 'aviso');
  } finally {
    btn.disabled = false;
    atualizarTela();
  }
});

atualizarTela();
