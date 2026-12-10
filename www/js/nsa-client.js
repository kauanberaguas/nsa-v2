/*
 * nsa-client.js — busca as páginas do NSA usando a sessão já aberta (cookies do login).
 * Não faz login sozinho: o login (com o "Não sou um robô") é sempre feito por você.
 * Exposto como window.NSAClient.
 */
(function (root) {
  'use strict';
  const P = root.NSAParser;

  const PAGES = {
    boletim: '/alunos/alunos_mencoes.aspx',
    faltas: '/alunos/alunos_faltas.aspx',
    horario: '/alunos/alunos_horario.aspx',
  };

  class SessionExpired extends Error {
    constructor() { super('Sessão do NSA expirada'); this.code = 'SESSION'; }
  }
  class Offline extends Error {
    constructor(msg) { super(msg || 'Não foi possível falar com o NSA'); this.code = 'OFFLINE'; }
  }

  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

  async function request(bridge, opts) {
    let res;
    try {
      res = await bridge.http(opts);
    } catch (e) {
      throw new Offline(e && e.message);
    }
    if (!res || res.status >= 500) throw new Offline('O NSA respondeu com erro ' + (res && res.status));
    if (!P.isLoggedIn(res.html)) throw new SessionExpired();
    return res;
  }

  async function get(bridge, origin, path) {
    return request(bridge, { url: origin + path, method: 'GET' });
  }

  async function postback(bridge, url, html, target, arg) {
    const body = P.buildPostback(html, target, arg).toString();
    return request(bridge, { url, method: 'POST', body, headers: FORM });
  }

  /** Índice da matrícula atual na tabela "Histórico de matrícula" */
  function matriculaAtual(html) {
    const doc = P.toDoc(html);
    const t = doc.getElementById(P.ID.gvMatriculas);
    if (!t) return 0;
    const rows = Array.from(t.querySelectorAll('tr')).filter((tr) => tr.querySelector('td'));
    const i = rows.findIndex((tr) => tr.querySelector('input[type=checkbox][id$="ckbAtual"][checked]'));
    return i >= 0 ? i : 0;
  }

  const DIA_MS = 24 * 3600 * 1000;

  /**
   * Boletim da série atual + das outras séries do combo "Selecione o Módulo/Série"
   * (a 3ª série já mostra as matérias e a carga horária antes de começar).
   * As outras séries mudam pouco, então só são baixadas de novo uma vez por dia.
   */
  async function fetchBoletins(bridge, origin, cache) {
    const url = origin + PAGES.boletim;
    let res = await get(bridge, origin, PAGES.boletim);
    let b = P.parseBoletim(res.html);
    if (!b.temNotas) {
      // Precisa "clicar" em EXIBIR BOLETIM da matrícula atual
      res = await postback(bridge, url, res.html, 'ctl00$ContentPlaceHolder1$gvMatriculas', 'exibir$' + matriculaAtual(res.html));
      b = P.parseBoletim(res.html);
    }
    const boletins = {};
    if (b.modulo) boletins[b.modulo] = b;
    const outras = (b.modulos || []).filter((m) => m && m !== b.modulo);
    const fresco = cache && cache.boletins && cache.boletinsEm && Date.now() - cache.boletinsEm < DIA_MS;
    if (fresco && outras.every((m) => cache.boletins[m])) {
      for (const m of outras) boletins[m] = cache.boletins[m];
      return { boletim: b, boletins, boletinsEm: cache.boletinsEm };
    }
    for (const m of outras) {
      try {
        // Equivale a escolher a série no combo da página
        const body = P.buildPostback(res.html, 'ctl00$ContentPlaceHolder1$ddListModulo', '', {
          'ctl00$ContentPlaceHolder1$ddListModulo': m,
        }).toString();
        const r2 = await request(bridge, { url, method: 'POST', body, headers: FORM });
        const bo = P.parseBoletim(r2.html);
        if (bo.temNotas && bo.modulo === m) boletins[m] = bo;
        else if (cache && cache.boletins && cache.boletins[m]) boletins[m] = cache.boletins[m];
      } catch (e) {
        if (e.code === 'SESSION') throw e;
        if (cache && cache.boletins && cache.boletins[m]) boletins[m] = cache.boletins[m];
      }
    }
    return { boletim: b, boletins, boletinsEm: Date.now() };
  }

  /**
   * Diário de cada matéria (o mesmo que aparece ao clicar na matéria em "Aulas e Faltas").
   * Para não pesar no servidor da escola, só baixa de novo a matéria cujas aulas dadas ou
   * faltas mudaram, ou cujo diário salvo tem mais de 1 dia.
   */
  async function fetchDiario(bridge, url, baseHtml, f, anterior) {
    const diario = {};
    const lista = f.componentes || [];
    for (let i = 0; i < lista.length; i++) {
      const c = lista[i];
      const ant = anterior && anterior[c.key];
      const assinatura = `${c.aulasDadas}|${c.faltas}`;
      if (ant && ant.assinatura === assinatura && Date.now() - (ant.em || 0) < DIA_MS) { diario[c.key] = ant; continue; }
      const alvo = c.alvoDiario || { target: 'ctl00$ContentPlaceHolder1$gvFaltas', arg: 'comp$' + i };
      try {
        let r = await postback(bridge, url, baseHtml, alvo.target, alvo.arg);
        let pag = P.parseAulas(r.html);
        if (!pag.encontrado) { if (ant) diario[c.key] = ant; continue; }
        const aulas = pag.aulas.slice();
        const vistas = new Set([1]);
        for (let volta = 0; volta < 40; volta++) {
          const prox = pag.paginas.filter((p) => !vistas.has(p.n)).sort((a, b) => a.n - b.n)[0];
          if (!prox) break;
          vistas.add(prox.n);
          r = await postback(bridge, url, r.html, prox.target, prox.arg);
          pag = P.parseAulas(r.html);
          aulas.push(...pag.aulas);
        }
        diario[c.key] = { nome: c.nome, aulas, em: Date.now(), assinatura };
      } catch (e) {
        if (e.code === 'SESSION') throw e;
        if (ant) diario[c.key] = ant;
      }
    }
    return diario;
  }

  async function fetchFaltas(bridge, origin, moduloPreferido, cache) {
    const url = origin + PAGES.faltas;
    let res = await get(bridge, origin, PAGES.faltas);
    let f = P.parseFaltas(res.html);
    if (!f.componentes.length && moduloPreferido) {
      // Seleciona a série no combo e dispara o postback
      const body = P.buildPostback(res.html, 'ctl00$ContentPlaceHolder1$ddListModulo', '', {
        'ctl00$ContentPlaceHolder1$ddListModulo': moduloPreferido,
      }).toString();
      res = await request(bridge, { url, method: 'POST', body, headers: FORM });
      f = P.parseFaltas(res.html);
    }
    if (f.componentes.length) {
      const ant = cache && cache.faltas && cache.faltas.modulo === f.modulo ? cache.faltas.diario : null;
      try { f.diario = await fetchDiario(bridge, url, res.html, f, ant); } catch (e) {
        if (e.code === 'SESSION') throw e;
        if (ant) f.diario = ant;
      }
    }
    return f;
  }

  async function fetchHorario(bridge, origin) {
    const res = await get(bridge, origin, PAGES.horario);
    return P.parseHorario(res.html);
  }

  /** Busca tudo, uma página de cada vez (para não sobrecarregar o servidor da escola). */
  async function fetchAll(bridge, origin, cache) {
    origin = String(origin || '').replace(/\/+$/, '');
    const { boletim, boletins, boletinsEm } = await fetchBoletins(bridge, origin, cache);
    const faltas = await fetchFaltas(bridge, origin, boletim.modulo, cache);
    let horario = null;
    try { horario = await fetchHorario(bridge, origin); } catch (e) { if (e.code === 'SESSION') throw e; }
    return { boletim, boletins, boletinsEm, faltas, horario };
  }

  /** Importa páginas salvas com Ctrl+S (plano B se o login no app falhar). */
  function importHtml(html) {
    const doc = P.toDoc(html);
    if (doc.getElementById(P.ID.gvNotas)) {
      const b = P.parseBoletim(doc);
      const atual = !b.moduloAtual || !b.modulo || b.modulo === b.moduloAtual;
      return { tipo: atual ? 'boletim' : 'boletimOutro', dados: b };
    }
    if (doc.getElementById(P.ID.gvFaltas)) {
      // página de faltas salva com o diário de uma matéria aberto
      const a = P.parseAulas(doc);
      if (a.encontrado && a.componente && a.aulas.length) return { tipo: 'aulas', dados: a, faltas: P.parseFaltas(doc) };
      return { tipo: 'faltas', dados: P.parseFaltas(doc) };
    }
    if (doc.getElementById(P.ID.gvHorario)) return { tipo: 'horario', dados: P.parseHorario(doc) };
    return { tipo: null };
  }

  const api = { fetchAll, importHtml, SessionExpired, Offline, PAGES };
  root.NSAClient = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
