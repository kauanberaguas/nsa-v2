/*
 * bridge-android.js — liga o app às funções nativas do Android (Capacitor).
 * Só é ativado quando o app roda dentro do APK. No Windows quem faz isso é o electron/preload.js.
 */
(function () {
  'use strict';
  const Cap = window.Capacitor;
  if (!Cap || !Cap.isNativePlatform || !Cap.isNativePlatform() || window.NSABridge) return;

  const { CapacitorHttp, CapacitorCookies, Preferences, App, LocalNotifications, InAppBrowser } = Cap.Plugins;

  // Segurança: o app só conversa com o NSA (nsaetec.com.br)
  function enderecoPermitido(url) {
    try {
      const u = new URL(String(url));
      return u.protocol === 'https:' && (u.hostname === 'nsaetec.com.br' || u.hostname.endsWith('.nsaetec.com.br'));
    } catch (e) { return false; }
  }

  let notifPermission = null;
  async function ensureNotifPermission() {
    if (notifPermission !== null) return notifPermission;
    try {
      const r = await LocalNotifications.requestPermissions();
      notifPermission = r.display === 'granted';
    } catch (e) { notifPermission = false; }
    return notifPermission;
  }

  window.NSABridge = {
    platform: 'android',
    canLogin: true,
    canBackground: false, // no Android a atualização acontece ao abrir/voltar para o app

    /** Abre o NSA numa janela dentro do app. Você faz o login (e o captcha); o app detecta quando entrou. */
    login(origin) {
      return new Promise(async (resolve) => {
        if (!enderecoPermitido(origin)) return resolve({ ok: false, error: 'Endereço do NSA inválido. Use https://nsaetec.com.br' });
        let done = false;
        const handles = [];
        const finish = async (result) => {
          if (done) return;
          done = true;
          for (const h of handles) { try { await h.remove(); } catch (e) { /* ignora */ } }
          resolve(result);
        };
        try {
          handles.push(await InAppBrowser.addListener('urlChangeEvent', async (ev) => {
            const url = ev && ev.url ? ev.url : '';
            if (/\/alunos\//i.test(url)) {
              // primeiro conclui o login, só depois fecha a janela
              // (senão o evento de fechar chega antes e vira "login cancelado")
              let o; try { o = new URL(url).origin; } catch (e) { o = undefined; }
              finish({ ok: true, origin: o });
              try { await InAppBrowser.close(); } catch (e) { /* ignora */ }
            }
          }));
          handles.push(await InAppBrowser.addListener('closeEvent', () => finish({ ok: false })));
          await InAppBrowser.openWebView({ url: origin, title: 'Entrar no NSA' });
        } catch (e) {
          finish({ ok: false, error: String(e && e.message || e) });
        }
      });
    },

    /** Requisição HTTP nativa — usa os mesmos cookies da janela de login (sem CORS). */
    async http({ url, method = 'GET', body, headers }) {
      if (!enderecoPermitido(url)) throw new Error('Endereço fora do NSA bloqueado');
      const opts = { url, method, headers: headers || {}, responseType: 'text', connectTimeout: 20000, readTimeout: 30000 };
      if (body != null) {
        // formulário do ASP.NET: manda como objeto para o Capacitor codificar
        opts.data = Object.fromEntries(new URLSearchParams(body));
      }
      const res = await CapacitorHttp.request(opts);
      const html = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
      return { status: res.status, url: res.url || url, html };
    },

    storage: {
      async get(key) {
        const { value } = await Preferences.get({ key });
        if (value == null) return null;
        try { return JSON.parse(value); } catch (e) { return null; }
      },
      async set(key, val) {
        await Preferences.set({ key, value: JSON.stringify(val) });
      },
    },

    async notify(title, body) {
      if (!(await ensureNotifPermission())) return;
      await LocalNotifications.schedule({
        notifications: [{ id: Math.floor(Date.now() % 2147483000), title, body }],
      });
    },

    async logout() {
      try { await CapacitorCookies.clearAllCookies(); } catch (e) { /* ignora */ }
    },

    onResume(cb) {
      App.addListener('resume', cb);
    },
  };
})();
