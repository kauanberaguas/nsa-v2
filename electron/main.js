/*
 * Processo principal do app de Windows (Electron).
 * - Janela do app (www/index.html)
 * - Janela de login do NSA (você digita RM/senha e marca o captcha)
 * - Requisições ao NSA com os cookies dessa sessão
 * - Fica na bandeja do sistema para atualizar sozinho
 * - Recebe os dados enviados pela extensão do navegador (porta local 47811)
 */
const { app, BrowserWindow, ipcMain, session, Tray, Menu, Notification, nativeImage, shell } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

const PARTITION = 'persist:nsa';

/* ---------------- segurança: só o site do NSA ---------------- */
// O app só conversa com o NSA (nsaetec.com.br). Nos testes automáticos, também com o
// servidor de mentira local (variável MINHAS_NOTAS_TESTE).
function enderecoPermitido(url) {
  let u;
  try { u = new URL(String(url)); } catch (e) { return false; }
  if (u.protocol === 'https:' && (u.hostname === 'nsaetec.com.br' || u.hostname.endsWith('.nsaetec.com.br'))) return true;
  return !!process.env.MINHAS_NOTAS_TESTE && u.protocol === 'http:' && u.hostname === '127.0.0.1';
}

// Cores da barra de título do Windows, iguais ao topo do app em cada tema
const CORES_TITULO = {
  escuro: { color: '#191a1d', symbolColor: '#e7e6e3' },
  claro: { color: '#ffffff', symbolColor: '#1d1d1f' },
};
const ALTURA_TITULO = 48;
const BARRA_INTEGRADA = process.platform === 'win32';
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'resources', 'icon.png');
const START_HIDDEN = process.argv.includes('--hidden');

let win = null;
let tray = null;
let quitting = false;
let avisouBandeja = false;

// O app se chamava "Minhas Notas": continua usando a pasta de dados antiga, se ela existir,
// para ninguém perder os dados salvos nem precisar entrar de novo.
{
  const pastaAntiga = path.join(app.getPath('appData'), 'Minhas Notas');
  if (fs.existsSync(pastaAntiga) && !fs.existsSync(app.getPath('userData'))) app.setPath('userData', pastaAntiga);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}

app.setAppUserModelId('br.kauan.minhasnotas');

/* ---------------- armazenamento (um JSON na pasta do usuário) ---------------- */
const storeFile = () => path.join(app.getPath('userData'), 'dados.json');
let store = null;
function loadStore() {
  if (store) return store;
  try { store = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch (e) { store = {}; }
  return store;
}
function saveStore() {
  const tmp = storeFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, storeFile());
}

/* ---------------- sessão do NSA ---------------- */
function negarPermissoes(ses) {
  // nenhuma página pode pedir câmera, microfone, localização etc.
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
}

function nsaSession() {
  const ses = session.fromPartition(PARTITION);
  // user-agent de Chrome comum (sem "Electron"), igual ao navegador
  const ua = ses.getUserAgent().replace(/\s?Electron\/\S+/, '').replace(/\s?(minhas-notas|boletim-de-bolso)\/\S+/i, '');
  ses.setUserAgent(ua);
  return ses;
}

/* ---------------- janelas ---------------- */
function createWindow() {
  const tema = ((loadStore()['nsa:cfg'] || {}).tema === 'claro') ? 'claro' : 'escuro';
  win = new BrowserWindow({
    ...(BARRA_INTEGRADA ? { titleBarStyle: 'hidden', titleBarOverlay: { ...CORES_TITULO[tema], height: ALTURA_TITULO } } : {}),
    width: 1180,
    height: 800,
    minWidth: 380,
    minHeight: 560,
    show: !START_HIDDEN,
    backgroundColor: tema === 'claro' ? '#f3f2ee' : '#111214',
    title: 'Boletim de Bolso',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // para o timer de atualização rodar com a janela escondida
    },
  });
  win.removeMenu();
  win.loadFile(path.join(ROOT, 'www', 'index.html'));

  // links externos (só https) abrem no navegador; a janela do app nunca sai do próprio app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });

  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!avisouBandeja && Notification.isSupported()) {
      avisouBandeja = true;
      new Notification({ title: 'Boletim de Bolso continua aberto', body: 'Ele fica na bandeja e atualiza sozinho. Para fechar de vez, clique com o botão direito no ícone e escolha Sair.', icon: ICON }).show();
    }
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Boletim de Bolso');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir', click: showWindow },
    { label: 'Atualizar agora', click: () => win && win.webContents.send('sync-now') },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

/* ---------------- login ---------------- */
let loginWin = null;
function openLogin(origin) {
  return new Promise((resolve) => {
    if (loginWin) { loginWin.focus(); return resolve({ ok: false, error: 'A janela de login já está aberta' }); }
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      resolve(r);
      if (loginWin && !loginWin.isDestroyed()) loginWin.close();
    };

    if (!enderecoPermitido(origin)) return resolve({ ok: false, error: 'Endereço do NSA inválido. Use https://nsaetec.com.br' });
    nsaSession();
    loginWin = new BrowserWindow({
      width: 560,
      height: 820,
      parent: win || undefined,
      title: 'Entrar no NSA',
      icon: ICON,
      autoHideMenuBar: true,
      webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    loginWin.removeMenu();
    loginWin.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });

    const check = (_e, url) => {
      if (/\/alunos\//i.test(url || '')) {
        try { finish({ ok: true, origin: new URL(url).origin }); } catch (e) { finish({ ok: true }); }
      }
    };
    loginWin.webContents.on('did-navigate', check);
    loginWin.webContents.on('did-navigate-in-page', check);
    loginWin.webContents.on('did-redirect-navigation', (e, url) => check(e, url));
    loginWin.on('closed', () => { loginWin = null; finish({ ok: false }); });

    loginWin.loadURL(origin).catch((err) => finish({ ok: false, error: 'Não consegui abrir o NSA (' + err.message + ')' }));
  });
}

/* ---------------- IPC ---------------- */
ipcMain.handle('nsa:login', (_e, origin) => openLogin(String(origin || 'https://nsaetec.com.br')));

ipcMain.handle('nsa:http', async (_e, { url, method = 'GET', body, headers }) => {
  if (!enderecoPermitido(url)) throw new Error('Endereço fora do NSA bloqueado');
  const ses = nsaSession();
  const res = await ses.fetch(url, {
    method,
    body: body == null ? undefined : body,
    headers: { 'Accept': 'text/html,application/xhtml+xml', ...(headers || {}) },
    credentials: 'include',
    redirect: 'follow',
  });
  const html = await res.text();
  return { status: res.status, url: res.url || url, html };
});

ipcMain.handle('nsa:logout', async () => {
  await session.fromPartition(PARTITION).clearStorageData();
  return true;
});

ipcMain.handle('store:get', (_e, key) => {
  const s = loadStore();
  return Object.prototype.hasOwnProperty.call(s, key) ? s[key] : null;
});
ipcMain.handle('store:set', (_e, key, value) => {
  loadStore()[key] = value;
  saveStore();
  return true;
});

ipcMain.handle('notify', (_e, title, body) => {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title: String(title), body: String(body || ''), icon: ICON });
  n.on('click', showWindow);
  n.show();
  return true;
});

ipcMain.handle('app:tema', (_e, tema) => {
  if (BARRA_INTEGRADA && win && !win.isDestroyed()) {
    try { win.setTitleBarOverlay({ ...(CORES_TITULO[tema] || CORES_TITULO.escuro), height: ALTURA_TITULO }); } catch (e) { /* versão sem suporte */ }
  }
  return true;
});

ipcMain.handle('app:autostart', (_e, enabled) => {
  app.setLoginItemSettings({ openAtLogin: !!enabled, args: ['--hidden'] });
  return true;
});

/* ---------------- dados vindos da extensão do navegador ---------------- */
// A extensão roda no seu Chrome/Opera, onde você faz o login normalmente, e manda
// os dados já lidos para cá. O servidor só escuta no próprio computador (127.0.0.1)
// e só aceita pedidos vindos de uma extensão.
const PORTA_EXTENSAO = 47811;
const LIMITE_BYTES = 8 * 1024 * 1024;

function origemDeExtensao(req) {
  const o = String(req.headers.origin || '');
  return /^(chrome|moz)-extension:\/\//.test(o) ? o : null;
}

function startReceiver() {
  const srv = http.createServer((req, res) => {
    const origem = origemDeExtensao(req);
    const responder = (status, obj) => {
      const h = { 'Content-Type': 'application/json; charset=utf-8' };
      if (origem) h['Access-Control-Allow-Origin'] = origem;
      res.writeHead(status, h);
      res.end(JSON.stringify(obj));
    };
    if (!origem) return responder(403, { ok: false, erro: 'Só aceito pedidos da extensão Boletim de Bolso.' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origem,
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      return res.end();
    }
    if (req.method === 'POST' && req.url === '/ping') return responder(200, { ok: true, app: 'boletim-de-bolso', versao: app.getVersion() });
    if (req.method !== 'POST' || req.url !== '/dados') return responder(404, { ok: false, erro: 'Caminho desconhecido' });
    if (!/application\/json/i.test(String(req.headers['content-type'] || ''))) return responder(415, { ok: false, erro: 'Formato inválido' });

    let total = 0;
    const partes = [];
    req.on('data', (c) => {
      total += c.length;
      if (total > LIMITE_BYTES) { responder(413, { ok: false, erro: 'Dados grandes demais' }); req.destroy(); return; }
      partes.push(c);
    });
    req.on('end', () => {
      if (total > LIMITE_BYTES) return;
      let pacote;
      try { pacote = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch (e) { return responder(400, { ok: false, erro: 'JSON inválido' }); }
      const d = pacote && pacote.dados;
      if (!d || !d.boletim || !Array.isArray(d.boletim.componentes)) return responder(400, { ok: false, erro: 'Dados incompletos' });
      if (!win || win.isDestroyed()) return responder(503, { ok: false, erro: 'O app ainda está abrindo' });
      win.webContents.send('dados-extensao', { origin: String(pacote.origin || ''), dados: d });
      responder(200, { ok: true });
    });
  });
  srv.on('error', (e) => console.error('Receptor da extensão não iniciou:', e.message));
  srv.listen(PORTA_EXTENSAO, '127.0.0.1');
}

/* ---------------- ciclo de vida ---------------- */
app.whenReady().then(() => {
  negarPermissoes(session.defaultSession);
  negarPermissoes(session.fromPartition(PARTITION));
  createWindow();
  createTray();
  startReceiver();
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { /* continua na bandeja */ });
app.on('activate', showWindow);
