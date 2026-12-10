/*
 * content.js — roda nas páginas do NSA depois que você entrou (endereços com /alunos/).
 * Usa a sua própria sessão do navegador para ler boletim, faltas e horário, com o mesmo
 * código do app, e manda o resultado para o app Boletim de Bolso do seu computador.
 * Repete a cada hora enquanto alguma aba do NSA estiver aberta.
 */
(function () {
  'use strict';
  if (window.__minhasNotasConector) return;
  window.__minhasNotasConector = true;

  const Client = window.NSAClient;
  const INTERVALO_MS = 60 * 60 * 1000; // 1 hora
  const TRAVA_MS = 3 * 60 * 1000;      // evita duas abas buscando ao mesmo tempo

  // Mesmo formato de "ponte" que o app usa, mas com o fetch do navegador
  const bridge = {
    async http({ url, method = 'GET', body, headers }) {
      const res = await fetch(url, {
        method,
        body: body == null ? undefined : body,
        headers: headers || {},
        credentials: 'include',
        redirect: 'follow',
      });
      return { status: res.status, url: res.url || url, html: await res.text() };
    },
  };

  const guardar = (obj) => new Promise((r) => chrome.storage.local.set(obj, r));
  const ler = (chaves) => new Promise((r) => chrome.storage.local.get(chaves, r));

  async function sincronizar(forcar) {
    const st = await ler(['ultimoEnvio', 'emAndamento', 'cache']);
    const agora = Date.now();
    if (st.emAndamento && agora - st.emAndamento < TRAVA_MS) return { ok: false, erro: 'Já estou enviando em outra aba.' };
    if (!forcar && st.ultimoEnvio && agora - st.ultimoEnvio < INTERVALO_MS - 60000) return { ok: true, pulado: true };

    await guardar({ emAndamento: agora });
    let resultado;
    try {
      const dados = await Client.fetchAll(bridge, location.origin, st.cache || null);
      const resp = await chrome.runtime.sendMessage({ tipo: 'enviar', origin: location.origin, dados });
      resultado = resp && resp.ok
        ? { ok: true, materias: (dados.boletim && dados.boletim.componentes || []).length }
        : { ok: false, erro: (resp && resp.erro) || 'Não consegui falar com o app.' };
      await guardar({ cache: { boletins: dados.boletins, boletinsEm: dados.boletinsEm, faltas: dados.faltas } });
      if (resultado.ok) await guardar({ ultimoEnvio: Date.now() });
    } catch (e) {
      resultado = e && e.code === 'SESSION'
        ? { ok: false, erro: 'A sessão do NSA expirou. Entre de novo no site.' }
        : { ok: false, erro: 'Não consegui ler o NSA: ' + ((e && e.message) || e) };
    } finally {
      await guardar({ emAndamento: 0 });
    }
    await guardar({ status: { ...resultado, em: Date.now() } });
    return resultado;
  }

  // Botão "Enviar agora" do ícone da extensão
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg && msg.tipo === 'sincronizar') {
      sincronizar(true).then(sendResponse);
      return true;
    }
    return false;
  });

  // Ao abrir uma página do NSA já logado, e depois a cada hora
  setTimeout(() => sincronizar(false), 1500);
  setInterval(() => sincronizar(false), 5 * 60 * 1000);
})();
