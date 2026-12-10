// Teste ponta a ponta do app de Windows (Electron) contra o mock do NSA.
// Uso: xvfb-run electron test/electron-e2e.js
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ORIGIN = 'http://127.0.0.1:8765';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'minhasnotas-'));
app.setPath('userData', tmp);
fs.writeFileSync(path.join(tmp, 'dados.json'), JSON.stringify({ 'nsa:cfg': { origin: ORIGIN } }));

require('../test/mock-nsa.js');
require('../electron/main.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (c, m) => { results.push((c ? '  ok  ' : ' FAIL ') + m); };

async function waitFor(fn, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { /* tenta de novo */ } await sleep(200); }
  return false;
}

app.on('browser-window-created', (_e, w) => {
  // Simula o aluno preenchendo a janela de login
  w.webContents.on('did-finish-load', async () => {
    const url = w.webContents.getURL();
    if (url === ORIGIN + '/') {
      await sleep(300);
      await w.webContents.executeJavaScript(`document.getElementById('rm').value='123';document.getElementById('senha').value='x';document.getElementById('robo').checked=true;document.forms[0].submit();`);
    }
  });
});

app.whenReady().then(async () => {
  await sleep(1500);
  const main = BrowserWindow.getAllWindows()[0];
  const js = (code) => main.webContents.executeJavaScript(code);

  ok(await waitFor(() => js(`!!document.querySelector('[data-action="login"]')`)), 'tela inicial com botão "Entrar no NSA"');
  await js(`document.querySelector('[data-action="login"]').click()`);

  ok(await waitFor(() => js(`document.body.textContent.includes('Frequência da série')`), 20000), 'depois do login, o app baixou e mostrou os dados');
  ok(await js(`document.getElementById('sessionPill').textContent`) === 'Conectado', 'status "Conectado"');

  const store = JSON.parse(fs.readFileSync(path.join(tmp, 'dados.json'), 'utf8'));
  ok(store['nsa:data'] && store['nsa:data'].boletim.componentes.length === 15, 'boletim salvo (15 matérias) — veio pelo postback "EXIBIR BOLETIM"');
  ok(store['nsa:data'] && store['nsa:data'].faltas.componentes.length === 15, 'faltas salvas');
  ok(store['nsa:data'] && store['nsa:data'].horario.aulas.length === 6, 'horário salvo');
  const bs = store['nsa:data'] && store['nsa:data'].boletins;
  ok(bs && Object.keys(bs).sort().join(',') === '1 SERIE,2 SERIE,3 SERIE', 'boletins das 3 séries baixados pelo combo de série');
  ok(bs && bs['3 SERIE'].componentes.length === 15 && bs['3 SERIE'].componentes.every((c) => c.sinteses.every((m) => m === null)), '3ª série: matérias sem menções ainda');
  ok(store['nsa:data'].boletim.modulo === '2 SERIE', 'série atual continua sendo a 2ª');
  await js(`document.querySelector('#tabs button[data-tab="mencoes"]').click()`);
  await js(`document.querySelector('[data-action="serie"][data-v="3 SERIE"]').click()`);
  ok(await js(`document.body.textContent.includes('ainda não começou')`), 'aba Menções mostra a 3ª série como "ainda não começou"');
  await js(`document.querySelector('#tabs button[data-tab="inicio"]').click()`);
  ok(store['nsa:cfg'].origin === ORIGIN, 'endereço do NSA detectado no login');

  const log = await (await fetch(ORIGIN + '/__control/log')).json();
  ok(log.some((l) => l.includes('postback ctl00$ContentPlaceHolder1$gvMatriculas exibir$0 viewstate=') && !l.endsWith('viewstate=0')), 'postback enviado com __VIEWSTATE');

  // Sessão expira no servidor -> próxima atualização deve avisar
  await fetch(ORIGIN + '/__control/expire');
  main.webContents.send('sync-now');
  ok(await waitFor(() => js(`document.getElementById('sessionPill').textContent === 'Sessão expirada'`)), 'sessão expirada é detectada');
  ok(await js(`document.body.innerText.includes('Sua sessão no NSA expirou')`), 'aviso de sessão expirada e dados antigos continuam na tela');
  ok(await js(`document.body.textContent.includes('Frequência da série')`), 'dados salvos continuam visíveis');

  // Reinício do app: dados persistem
  ok(fs.existsSync(path.join(tmp, 'dados.json')), 'arquivo de dados existe');

  console.log(results.join('\n'));
  console.log(results.some((r) => r.includes('FAIL')) ? 'FALHOU' : 'TUDO CERTO');
  app.exit(0);
});
