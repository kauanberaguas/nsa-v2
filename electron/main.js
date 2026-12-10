/*
 * Processo principal do app de Windows (Electron).
 * - Janela do app (www/index.html)
 * - Janela de login do NSA (você digita RM/senha e marca o captcha)
 * - Requisições ao NSA com os cookies dessa sessão
 * - Fica na bandeja do sistema para atualizar sozinho
 */
const { app, BrowserWindow, ipcMain, session, Tray, Menu, Notification, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const PARTITION = 'persist:nsa';
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'resources', 'icon.png');
const START_HIDDEN = process.argv.includes('--hidden');

let win = null;
let tray = null;
let quitting = false;
let avisouBandeja = false;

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
function nsaSession() {
  const ses = session.fromPartition(PARTITION);
  // user-agent de Chrome comum (sem "Electron"), igual ao navegador
  const ua = ses.getUserAgent().replace(/\s?Electron\/\S+/, '').replace(/\s?minhas-notas\/\S+/i, '');
  ses.setUserAgent(ua);
  return ses;
}

/* ---------------- janelas ---------------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 380,
    minHeight: 560,
    show: !START_HIDDEN,
    backgroundColor: '#0e1118',
    title: 'Minhas Notas',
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

  // links externos abrem no navegador
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!avisouBandeja && Notification.isSupported()) {
      avisouBandeja = true;
      new Notification({ title: 'Minhas Notas continua aberto', body: 'Ele fica na bandeja e atualiza sozinho. Para fechar de vez, clique com o botão direito no ícone e escolha Sair.', icon: ICON }).show();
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
  tray.setToolTip('Minhas Notas');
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
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('URL inválida');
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

ipcMain.handle('app:autostart', (_e, enabled) => {
  app.setLoginItemSettings({ openAtLogin: !!enabled, args: ['--hidden'] });
  return true;
});

/* ---------------- ciclo de vida ---------------- */
app.whenReady().then(() => {
  createWindow();
  createTray();
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { /* continua na bandeja */ });
app.on('activate', showWindow);
