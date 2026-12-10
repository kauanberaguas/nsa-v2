/*
 * parser.js — lê as páginas HTML do NSA (ASP.NET WebForms) e devolve objetos simples.
 * Funciona no navegador (DOMParser). Exposto como window.NSAParser.
 */
(function (root) {
  'use strict';

  const ID = {
    nome: 'ctl00_lblNome',
    curso: 'ctl00_ddlCursos',
    gvNotas: 'ctl00_ContentPlaceHolder1_gvNotas',
    gvMatriculas: 'ctl00_ContentPlaceHolder1_gvMatriculas',
    gvFaltas: 'ctl00_ContentPlaceHolder1_gvFaltas',
    gvHorario: 'ctl00_ContentPlaceHolder1_gvHorario',
    ddModulo: 'ctl00_ContentPlaceHolder1_ddListModulo',
  };

  function toDoc(htmlOrDoc) {
    if (typeof htmlOrDoc !== 'string') return htmlOrDoc;
    return new DOMParser().parseFromString(htmlOrDoc, 'text/html');
  }

  function txt(el) {
    return el ? el.textContent.replace(/ /g, ' ').replace(/\s+/g, ' ').trim() : '';
  }

  /** "73,75" -> 73.75 ; "80,19%" -> 80.19 ; "" -> null */
  function num(s) {
    if (s == null) return null;
    const clean = String(s).replace('%', '').replace(/\./g, '').replace(',', '.').trim();
    if (clean === '' || clean === '-') return null;
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  }

  /** Chave para comparar nomes entre páginas ("Língua Inglesa" == "LÍNGUA INGLESA") */
  function key(name) {
    return String(name || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toUpperCase().replace(/\s+/g, ' ').trim();
  }

  function mencao(s) {
    const t = String(s || '').trim().toUpperCase();
    if (t === '' || t === '-') return null;
    return t; // MB, B, R, I, NA, AE ...
  }

  function selectedOption(doc, id) {
    const sel = doc.getElementById(id);
    if (!sel) return null;
    const opt = sel.querySelector('option[selected]') || sel.options?.[sel.selectedIndex];
    return opt ? txt(opt) : null;
  }

  function optionValues(doc, id) {
    const sel = doc.getElementById(id);
    if (!sel) return [];
    return Array.from(sel.querySelectorAll('option')).map((o) => o.getAttribute('value') ?? txt(o)).filter(Boolean);
  }

  /** Série da matrícula atual (linha marcada como "ATUAL" no histórico de matrícula) */
  function moduloAtual(doc) {
    const t = doc.getElementById(ID.gvMatriculas);
    if (!t) return null;
    const heads = Array.from(t.querySelectorAll('tr th')).map((th) => key(txt(th)));
    const col = heads.findIndex((h) => h.startsWith('MODULO'));
    const rows = Array.from(t.querySelectorAll('tr')).filter((tr) => tr.querySelector('td'));
    const row = rows.find((tr) => tr.querySelector('input[type=checkbox][id$="ckbAtual"][checked]')) || rows[0];
    if (!row || col < 0) return null;
    return txt(row.querySelectorAll('td')[col]) || null;
  }

  function dataRows(table) {
    // ASP.NET GridView: primeira <tr> é o cabeçalho (th)
    return Array.from(table.querySelectorAll('tr')).filter((tr) => tr.querySelector('td') && !tr.querySelector('th'));
  }

  /** A página é de alguém logado? (quando a sessão expira o NSA volta para o login) */
  function isLoggedIn(htmlOrDoc) {
    const doc = toDoc(htmlOrDoc);
    return !!doc.getElementById(ID.nome);
  }

  function parseCommon(doc) {
    return {
      aluno: txt(doc.getElementById(ID.nome)) || null,
      curso: selectedOption(doc, ID.curso),
    };
  }

  /* ---------------- Diário da matéria (clicar na matéria em Aulas e Faltas) ---------------- */
  /** "10/12/2026" -> "2026-12-10" */
  function isoData(s) {
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || ''));
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
  }

  /**
   * Lê a tabela "Aulas do componente". Procura pela tabela cujos títulos têm "Data" e
   * "Conteúdo", então não depende do id interno. Também devolve os links de página
   * (quando a matéria tem muitas aulas e o NSA divide em páginas).
   */
  function parseAulas(htmlOrDoc) {
    const doc = toDoc(htmlOrDoc);
    const out = { encontrado: false, componente: null, aulas: [], paginas: [] };
    const lbl = txt(doc.getElementById('ctl00_ContentPlaceHolder1_lblComponente'));
    if (lbl) out.componente = lbl.replace(/^.*?componente\s*:\s*/i, '').trim() || null;

    for (const table of doc.querySelectorAll('table')) {
      if (table.id === ID.gvFaltas) continue;
      const rows = Array.from(table.rows || []);
      const head = rows.find((tr) => tr.querySelector('th'));
      if (!head) continue;
      const cols = Array.from(head.cells).map((c) => key(txt(c)));
      const iData = cols.findIndex((h) => h.startsWith('DATA'));
      const iCont = cols.findIndex((h) => h.includes('CONTEUDO'));
      if (iData < 0 || iCont < 0) continue;
      const iProf = cols.findIndex((h) => h.startsWith('PROFESSOR'));
      const iAulas = cols.findIndex((h) => h.startsWith('AULAS'));
      const iFaltas = cols.findIndex((h) => h.startsWith('FALTA'));
      out.encontrado = true;

      for (const tr of rows) {
        if (tr === head || tr.querySelector('table')) continue; // cabeçalho e linha de páginas
        const td = tr.cells;
        if (td.length < cols.length) continue;
        const data = txt(td[iData]);
        if (!/\d{1,2}\/\d{1,2}\/\d{4}/.test(data)) continue;
        out.aulas.push({
          data,
          iso: isoData(data),
          conteudo: txt(td[iCont]),
          professor: iProf >= 0 ? txt(td[iProf]).replace(/\s*\(\s*\)\s*$/, '') : null,
          aulasDadas: iAulas >= 0 ? num(txt(td[iAulas])) : null,
          faltas: iFaltas >= 0 ? num(txt(td[iFaltas])) : null,
        });
      }
      // links de página do GridView: __doPostBack('...','Page$2')
      for (const a of table.querySelectorAll('a[href*="Page$"]')) {
        const m = /__doPostBack\(\s*['"]([^'"]+)['"]\s*,\s*['"](Page\$(\d+))['"]/.exec(a.getAttribute('href').replace(/&#39;/g, "'"));
        if (m) out.paginas.push({ target: m[1], arg: m[2], n: Number(m[3]) });
      }
      break;
    }
    return out;
  }

  /* ---------------- Boletim (alunos_mencoes.aspx) ---------------- */
  function parseBoletim(htmlOrDoc) {
    const doc = toDoc(htmlOrDoc);
    const table = doc.getElementById(ID.gvNotas);
    const out = {
      ...parseCommon(doc),
      modulo: selectedOption(doc, ID.ddModulo),
      moduloAtual: moduloAtual(doc),
      modulos: optionValues(doc, ID.ddModulo),
      temNotas: !!table,
      componentes: [],
      totais: null,
    };
    if (!table) return out;

    // Descobre as colunas pelo cabeçalho, para aguentar pequenas mudanças de layout
    const headers = Array.from(table.querySelectorAll('tr th')).map((th) => key(txt(th)));
    const col = (pred, fallback) => {
      const i = headers.findIndex(pred);
      return i >= 0 ? i : fallback;
    };
    const c = {
      nome: col((h) => h.startsWith('COMPONENTE'), 0),
      s1: col((h) => h.startsWith('1'), 1),
      s2: col((h) => h.startsWith('2'), 2),
      s3: col((h) => h.startsWith('3'), 3),
      s4: col((h) => h.startsWith('4'), 4),
      final: col((h) => h === 'FINAL', 5),
      conselho: col((h) => h.startsWith('ANALISE'), 6),
      ch: col((h) => h === 'CH', 9),
      aulas: col((h) => h === 'AULAS', 10),
      faltas: col((h) => h === 'FALTAS', 11),
      faltasComp: col((h) => h.startsWith('FALTAS COMP'), 12),
      freq: col((h) => h.startsWith('FREQ'), 13),
      situacao: col((h) => h.startsWith('SITUA'), 14),
    };

    for (const tr of dataRows(table)) {
      const td = tr.querySelectorAll('td');
      if (td.length < 6) continue;
      const g = (i) => (td[i] ? txt(td[i]) : '');
      const nome = g(c.nome);
      if (!nome) continue;
      out.componentes.push({
        nome,
        key: key(nome),
        sinteses: [mencao(g(c.s1)), mencao(g(c.s2)), mencao(g(c.s3)), mencao(g(c.s4))],
        final: mencao(g(c.final)),
        conselho: mencao(g(c.conselho)),
        ch: num(g(c.ch)),
        aulas: num(g(c.aulas)),
        faltas: num(g(c.faltas)),
        faltasComp: num(g(c.faltasComp)),
        freq: num(g(c.freq)),
        situacao: g(c.situacao) || null,
      });
    }

    const span = (id) => txt(doc.getElementById('ctl00_ContentPlaceHolder1_' + id));
    out.totais = {
      aulasDadas: num(span('lblAdadas')),
      faltas: num(span('lblFaltas')),
      faltasComp: num(span('lblFaltasC')),
      permitidas: num(span('lblPermitidas')),
      freq: num(span('lblFreq')),
      situacao: span('lblSituacao') || null,
    };
    return out;
  }

  /* ---------------- Aulas e Faltas (alunos_faltas.aspx) ---------------- */
  function parseFaltas(htmlOrDoc) {
    const doc = toDoc(htmlOrDoc);
    const table = doc.getElementById(ID.gvFaltas);
    const out = {
      ...parseCommon(doc),
      modulo: selectedOption(doc, ID.ddModulo),
      componentes: [],
      totais: null,
    };
    if (!table) return out;

    for (const tr of dataRows(table)) {
      const td = tr.querySelectorAll('td');
      if (td.length < 8) continue;
      const nome = txt(td[0]);
      if (!nome) continue;
      // link que abre o diário da matéria: __doPostBack('...gvFaltas','comp$N')
      const a = td[0].querySelector('a[href*="__doPostBack"]');
      const m = a && /__doPostBack\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]/.exec(a.getAttribute('href').replace(/&#39;/g, "'"));
      out.componentes.push({
        nome,
        key: key(nome),
        alvoDiario: m ? { target: m[1], arg: m[2] } : null,
        grupo: txt(td[1]) || null,
        ch: num(txt(td[2])),
        aulasDadas: num(txt(td[3])),
        faltas: num(txt(td[4])),
        permitidas: num(txt(td[5])),
        freqAtual: num(txt(td[6])),
        freqTotal: num(txt(td[7])),
      });
    }

    const span = (id) => txt(doc.getElementById('ctl00_ContentPlaceHolder1_' + id));
    out.totais = {
      ch: num(span('lblCH')),
      aulasDadas: num(span('lblAdadas')),
      faltas: num(span('lblFaltas')),
      permitidas: num(span('lblPermitidas')),
      freqAtual: num(span('lblFreqa')),
      freqTotal: num(span('lblFreqm')),
    };
    return out;
  }

  /* ---------------- Horário (alunos_horario.aspx) ---------------- */
  const DIAS = ['SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO', 'DOMINGO'];

  function parseHorario(htmlOrDoc) {
    const doc = toDoc(htmlOrDoc);
    const table = doc.getElementById(ID.gvHorario);
    const out = { ...parseCommon(doc), dias: [], aulas: [] };
    if (!table) return out;

    // Cabeçalho: "Aula" | "Segunda-Feira<br>07/12/2026" | ...
    const ths = Array.from(table.querySelectorAll('tr th')).slice(1);
    out.dias = ths.map((th) => {
      const k = key(txt(th));
      const idx = DIAS.findIndex((d) => k.startsWith(d));
      const data = (txt(th).match(/\d{2}\/\d{2}\/\d{4}/) || [null])[0];
      return { nome: txt(th).replace(/\d{2}\/\d{2}\/\d{4}/, '').trim(), diaSemana: idx >= 0 ? idx + 1 : null, data };
    });

    for (const tr of dataRows(table)) {
      const tds = Array.from(tr.querySelectorAll('td'));
      if (tds.length < 2) continue;
      const first = tds[0];
      const ordemEl = first.querySelector('[id$="lblOrdem"]');
      const horaEl = first.querySelector('[id$="lblHora"]');
      const ordem = txt(ordemEl) || txt(first);
      const hora = txt(horaEl) || null;

      const porDia = tds.slice(1).map((td) => {
        // Uma célula pode ter mais de um componente (divisão em grupos A/B)
        const links = Array.from(td.querySelectorAll('a'));
        const profs = Array.from(td.querySelectorAll('[id*="lblProf"]')).map(txt);
        const comps = links.map((a, i) => ({
          nome: txt(a),
          key: key(txt(a)),
          professor: profs[i] || null,
          // a legenda do NSA usa cores para Grupo A / Grupo B / Não letivo
          cor: (a.getAttribute('style') || '').match(/color:\s*([^;]+)/i)?.[1]?.trim() || null,
        })).filter((c) => c.nome);
        return comps;
      });
      out.aulas.push({ ordem, hora, porDia });
    }
    return out;
  }

  /* ---------------- Formulários WebForms (postback) ---------------- */
  /**
   * Monta o corpo de um postback do ASP.NET a partir da página atual.
   * Necessário, por exemplo, para clicar em "EXIBIR BOLETIM" ou trocar a série.
   */
  function buildPostback(htmlOrDoc, eventTarget, eventArgument, overrides) {
    const doc = toDoc(htmlOrDoc);
    const form = doc.getElementById('aspnetForm') || doc.forms[0];
    const params = new URLSearchParams();
    if (!form) return params;
    for (const el of form.querySelectorAll('input, select, textarea')) {
      const name = el.getAttribute('name');
      if (!name || el.hasAttribute('disabled')) continue;
      const type = (el.getAttribute('type') || '').toLowerCase();
      if (['submit', 'button', 'image', 'file', 'reset'].includes(type)) continue;
      if ((type === 'checkbox' || type === 'radio') && !el.hasAttribute('checked')) continue;
      let value;
      if (el.tagName === 'SELECT') {
        const opt = el.querySelector('option[selected]') || el.querySelector('option');
        value = opt ? (opt.getAttribute('value') ?? txt(opt)) : '';
      } else if (el.tagName === 'TEXTAREA') {
        value = el.textContent;
      } else {
        value = el.getAttribute('value') ?? (type === 'checkbox' ? 'on' : '');
      }
      params.set(name, value);
    }
    params.set('__EVENTTARGET', eventTarget || '');
    params.set('__EVENTARGUMENT', eventArgument || '');
    for (const [k, v] of Object.entries(overrides || {})) params.set(k, v);
    return params;
  }

  const api = { parseBoletim, parseFaltas, parseHorario, parseAulas, isLoggedIn, buildPostback, key, num, toDoc, ID };
  root.NSAParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
