// "NSA de mentira" para testar o app: login com cookie + páginas salvas do NSA.
// Uso: node test/mock-nsa.js [porta]
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(require.main === module && process.argv[2]) || 8765;
const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const BOLETIM = fx('boletim.html');
// Versão do boletim antes de clicar em "EXIBIR BOLETIM" (sem a tabela de menções)
const BOLETIM_SEM_NOTAS = BOLETIM.replace(/<table[^>]*id="ctl00_ContentPlaceHolder1_gvNotas"[\s\S]*?<\/table>/, '');
// Boletim de outra série (simula escolher no combo "Selecione o Módulo/Série")
function boletimDaSerie(m) {
  let h = BOLETIM.replace('<option selected="selected" value="2 SERIE">', '<option value="2 SERIE">')
    .replace(`<option value="${m}">`, `<option selected="selected" value="${m}">`);
  if (m === '3 SERIE') h = h.replace(/>(MB|B|R|I)<\/a>/g, '>-</a>').replace(/<td>CURSANDO<\/td>/g, '<td>-</td>');
  return h;
}
const sessions = new Set();
const log = [];

function cookie(req) {
  const m = /ASP\.NET_SessionId=([^;]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function body(req) {
  return new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s)); });
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const send = (code, html, headers = {}) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...headers }); res.end(html); };
  log.push(req.method + ' ' + url);

  if (url === '/__control/expire') { sessions.clear(); return send(200, 'ok'); }
  if (url === '/__control/log') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(log)); }

  if (url === '/' || url === '/index.aspx') {
    return send(200, `<html><body><h1>NSA login (mock)</h1>
      <form method="post" action="/login"><input name="rm" id="rm"><input type="password" name="senha" id="senha">
      <label><input type="checkbox" id="robo"> Não sou um robô</label><button id="entrar">Entrar</button></form></body></html>`);
  }
  if (url === '/login' && req.method === 'POST') {
    await body(req);
    const id = 'sess' + Math.random().toString(36).slice(2);
    sessions.add(id);
    return send(302, '', { 'Set-Cookie': `ASP.NET_SessionId=${id}; path=/; HttpOnly`, Location: '/alunos/alunos_menu.aspx' });
  }
  if (url.startsWith('/alunos/')) {
    if (!sessions.has(cookie(req))) return send(302, '', { Location: '/' });
    if (url === '/alunos/alunos_menu.aspx') return send(200, '<html><body><span id="ctl00_lblNome">Aluno Exemplo</span> menu</body></html>');
    if (url === '/alunos/alunos_mencoes.aspx') {
      if (req.method === 'POST') {
        const p = new URLSearchParams(await body(req));
        log.push('  postback ' + p.get('__EVENTTARGET') + ' ' + p.get('__EVENTARGUMENT') + ' viewstate=' + (p.get('__VIEWSTATE') || '').length);
        if (p.get('__EVENTTARGET') === 'ctl00$ContentPlaceHolder1$gvMatriculas' && p.get('__VIEWSTATE')) return send(200, BOLETIM);
        if (p.get('__EVENTTARGET') === 'ctl00$ContentPlaceHolder1$ddListModulo' && p.get('__VIEWSTATE')) return send(200, boletimDaSerie(p.get('ctl00$ContentPlaceHolder1$ddListModulo')));
      }
      return send(200, BOLETIM_SEM_NOTAS);
    }
    if (url === '/alunos/alunos_faltas.aspx') return send(200, fx('faltas.html'));
    if (url === '/alunos/alunos_horario.aspx') return send(200, fx('horario.html'));
    return send(404, 'nao encontrado');
  }
  send(404, 'nao encontrado');
});

server.listen(PORT, '127.0.0.1', () => console.log('mock NSA em http://127.0.0.1:' + PORT));
module.exports = server;
