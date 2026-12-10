/*
 * app.js — interface do "Boletim de Bolso".
 * Plataformas: Windows (Electron, window.NSABridge vem do preload), Android (bridge-android.js)
 * ou navegador comum (só mostra dados já salvos; usado nas prévias).
 */
(function () {
  'use strict';
  const C = window.NSACalc;
  const Client = window.NSAClient;

  /* ---------------- utilidades ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = C.titulo;
  const fmt = (n, d = 2) => (n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
  const fmt2 = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const DIA = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  const DIA_CURTO = ['', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const DIA_PLURAL = ['', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'];
  const nomeSerie = (m) => String(m || '').replace(/(\d+)\s*S[EÉ]RIE/i, '$1ª série').replace(/^./, (c) => c.toUpperCase());
  const hojeDia = () => { const d = new Date().getDay(); return d === 0 ? 7 : d; }; // 1=seg..7=dom
  const SEMANA_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const dataDe = (iso) => (iso ? new Date(iso + 'T12:00:00') : null);
  /** "2026-12-10" -> "qui, 10/12" */
  function dataCurta(iso, comAno) {
    const d = dataDe(iso);
    if (!d || Number.isNaN(d.getTime())) return '—';
    const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${SEMANA_CURTA[d.getDay()]}, ${dd}/${mm}${comAno ? '/' + d.getFullYear() : ''}`;
  }
  /** "há 3 dias", "hoje", "ontem" para uma data de aula */
  function haQuantoTempo(iso) {
    const d = dataDe(iso);
    if (!d) return '';
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    const dias = Math.round((hoje - d) / 86400000);
    if (dias <= 0) return 'hoje';
    if (dias === 1) return 'ontem';
    if (dias < 30) return `há ${dias} dias`;
    const meses = Math.round(dias / 30);
    return meses === 1 ? 'há 1 mês' : `há ${meses} meses`;
  }
  const porDataDesc = (a, b) => String(b.iso || '').localeCompare(String(a.iso || ''));

  function relTime(ts) {
    if (!ts) return 'nunca';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return 'agora mesmo';
    const m = Math.round(s / 60);
    if (m < 60) return `há ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `há ${h} h`;
    return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  /* ---------------- ponte com a plataforma ---------------- */
  function webBridge() {
    const mem = {};
    return {
      platform: 'web', canLogin: false, canBackground: false,
      storage: {
        async get(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : (mem[k] ?? null); } catch (e) { return mem[k] ?? null; } },
        async set(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem storage */ } },
      },
      async notify() {}, async logout() {},
    };
  }
  const bridge = window.NSABridge || webBridge();

  const DEFAULT_CFG = { ...C.DEFAULTS, intervalo: 60, origin: 'https://nsaetec.com.br', notificar: true, autostart: false, tema: 'escuro' };

  /* ---------------- tema claro / escuro ---------------- */
  function aplicarTema() {
    const tema = S.cfg.tema === 'claro' ? 'claro' : 'escuro';
    document.documentElement.dataset.tema = tema;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', tema === 'claro' ? '#f3f2ee' : '#111214');
    try { localStorage.setItem('minhasnotas:tema', tema); } catch (e) { /* sem storage */ }
    if (bridge.setTema) bridge.setTema(tema);
  }

  const S = {
    data: null, cfg: { ...DEFAULT_CFG }, log: [],
    session: 'unknown', // unknown | ok | expired | offline
    syncing: false, lastError: null, tab: 'inicio', sim: {}, dia: hojeDia(), notifiedExpired: false, serie: null,
    diarioSel: null, diarioFiltro: 'todas',
  };

  async function persist() {
    await bridge.storage.set('nsa:data', S.data);
    await bridge.storage.set('nsa:cfg', S.cfg);
    await bridge.storage.set('nsa:log', S.log);
  }

  /* ---------------- sincronização ---------------- */
  async function sync({ manual = false, force = false, afterLogin = false } = {}) {
    if (S.syncing) return;
    if (!bridge.http) {
      if (manual) toast('Use o app de Windows ou Android para entrar no NSA.');
      return;
    }
    if (S.session === 'expired' && !manual && !force) return; // não insiste sem login
    if (S.session === 'expired' && manual && !afterLogin) return login();

    S.syncing = true; renderChrome();
    try {
      const novo = await Client.fetchAll(bridge, S.cfg.origin, S.data);
      if (!novo.horario && S.data && S.data.horario) novo.horario = S.data.horario;
      const changes = C.diferencas(S.data, novo);
      S.data = { ...novo, syncedAt: Date.now() };
      S.session = 'ok'; S.lastError = null; S.notifiedExpired = false;
      if (changes.length) {
        S.log = [...changes.map((c) => ({ ...c, em: Date.now() })), ...S.log].slice(0, 80);
        if (S.cfg.notificar && !manual) {
          bridge.notify(changes.length === 1 ? 'Novidade no NSA' : `${changes.length} novidades no NSA`, changes.slice(0, 4).map((c) => c.texto).join('\n'));
        }
      }
      S.cfg.jaEntrou = true;
      await persist();
      if (manual) toast(changes.length ? `${changes.length} novidade(s) desde a última vez` : 'Dados atualizados');
    } catch (e) {
      if (e && e.code === 'SESSION') {
        S.session = 'expired';
        if (afterLogin) toast('Não consegui acessar as páginas depois do login. Tente entrar de novo.');
        else if (!S.notifiedExpired && !manual && S.cfg.notificar && S.data) {
          bridge.notify('Sessão do NSA expirou', 'Abra o Boletim de Bolso e entre de novo para continuar atualizando.');
        }
        S.notifiedExpired = true;
      } else {
        S.session = S.cfg.jaEntrou ? 'offline' : 'unknown';
        S.lastError = (e && e.message) || String(e);
        if (manual) toast('Não consegui falar com o NSA. Mostrando os dados salvos.');
      }
    } finally {
      S.syncing = false;
      render();
    }
  }

  async function login() {
    if (!bridge.canLogin) {
      toast('O login funciona no app de Windows ou Android.');
      return;
    }
    toast('Faça o login na janela do NSA. Quando você entrar, eu continuo daqui.');
    const r = await bridge.login(S.cfg.origin);
    if (!r || !r.ok) {
      if (r && r.error) toast('Erro ao abrir o NSA: ' + r.error);
      else toast(bridge.platform === 'electron' ? 'Login cancelado. Se a verificação de segurança falhar aqui, use a extensão do navegador (veja em Ajustes).' : 'Login cancelado');
      return;
    }
    if (r.origin) S.cfg.origin = r.origin;
    S.session = 'ok';
    await persist();
    await sync({ manual: true, afterLogin: true });
  }

  async function logout() {
    await bridge.logout();
    S.session = 'unknown';
    toast('Você saiu do NSA neste app. Os dados salvos continuam aqui.');
    render();
  }

  let timer = null;
  function schedule() {
    clearInterval(timer);
    const min = Math.max(15, Number(S.cfg.intervalo) || 60);
    timer = setInterval(() => {
      if (S.session === 'ok' || S.session === 'offline') sync({});
    }, min * 60000);
  }

  /* ---------------- dados enviados pela extensão do navegador ---------------- */
  async function receberExtensao(pacote) {
    const novo = pacote && pacote.dados;
    if (!novo || !novo.boletim || !Array.isArray(novo.boletim.componentes)) return;
    if (!novo.horario && S.data && S.data.horario) novo.horario = S.data.horario;
    if (!novo.faltas && S.data && S.data.faltas) novo.faltas = S.data.faltas;
    const changes = C.diferencas(S.data, novo);
    S.data = { ...novo, syncedAt: Date.now(), viaExtensao: true };
    if (pacote.origin && /^https:\/\/([a-z0-9-]+\.)*nsaetec\.com\.br$/i.test(pacote.origin)) S.cfg.origin = pacote.origin;
    if (changes.length) {
      S.log = [...changes.map((c) => ({ ...c, em: Date.now() })), ...S.log].slice(0, 80);
      if (S.cfg.notificar) {
        bridge.notify(changes.length === 1 ? 'Novidade no NSA' : `${changes.length} novidades no NSA`, changes.slice(0, 4).map((c) => c.texto).join('\n'));
      }
    }
    await persist();
    toast(changes.length ? `Recebido da extensão: ${changes.length} novidade(s)` : 'Dados recebidos da extensão do navegador');
    render();
  }

  /* ---------------- render: moldura ---------------- */
  function renderChrome() {
    const pill = $('#sessionPill');
    const map = {
      ok: ['ok', 'Conectado'], expired: ['warn', 'Sessão expirada'], offline: ['bad', 'NSA fora do ar'], unknown: ['', bridge.canLogin ? 'Desconectado' : 'Modo offline'],
    };
    let [cls, label] = map[S.session] || map.unknown;
    if (S.session !== 'ok' && S.data && S.data.viaExtensao) { cls = 'ok'; label = 'Via extensão'; }
    if (S.syncing) { cls = 'ok busy'; label = 'Atualizando…'; }
    pill.className = 'pill ' + cls;
    pill.textContent = label;
    pill.title = label;

    const btn = $('#btnSync');
    btn.classList.toggle('spin', S.syncing);
    btn.disabled = S.syncing;

    const b = S.data?.boletim || S.data?.faltas;
    $('#who').textContent = b && b.aluno
      ? `${b.aluno.split(' ')[0]} · ${b.modulo ? nomeSerie(b.modulo) + ' · ' : ''}atualizado ${relTime(S.data.syncedAt)}`
      : 'NSA · ETEC';

    const banner = $('#banner');
    banner.className = 'banner hidden';
    if (S.data && S.session === 'expired') {
      banner.className = 'banner';
      banner.innerHTML = `<span>Sua sessão no NSA expirou. Você está vendo os dados salvos ${esc(relTime(S.data.syncedAt))}.</span><button class="btn btn-sm" data-action="login">Entrar de novo</button>`;
    } else if (S.data && S.session === 'offline') {
      banner.className = 'banner bad';
      banner.innerHTML = `<span>Não consegui falar com o NSA (o site pode estar fora do ar). Mostrando os dados salvos ${esc(relTime(S.data.syncedAt))}.</span><button class="btn btn-sm btn-ghost" data-action="sync">Tentar de novo</button>`;
    }

    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  }

  function render() {
    renderChrome();
    const v = $('#view');
    if (!S.data && S.tab !== 'ajustes') { v.innerHTML = viewEmpty(); return; }
    const views = { inicio: viewInicio, mencoes: viewMencoes, faltas: viewFaltas, diario: viewDiario, horario: viewHorario, ajustes: viewAjustes };
    v.innerHTML = (views[S.tab] || viewInicio)();
  }

  /* ---------------- telas ---------------- */
  function viewEmpty() {
    const podeLogar = bridge.canLogin;
    return `
      <div class="empty">
        <div class="logo"><svg viewBox="0 0 32 32"><g transform="rotate(-9 16 13)"><rect x="10.5" y="4" width="11" height="13.5" rx="1.6" fill="var(--text)"/><rect x="12.3" y="6.3" width="6.6" height="1.5" rx=".75" fill="var(--surface)"/><rect x="12.3" y="9" width="4.6" height="1.5" rx=".75" fill="var(--surface)"/></g><path d="M7 15.5h18v7.2c0 .8-.4 1.4-1.1 1.7l-6.8 3.1a2.6 2.6 0 0 1-2.2 0l-6.8-3.1C7.4 24.1 7 23.5 7 22.7z" fill="var(--surface)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 18.3h12" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-dasharray="1.6 1.4" opacity=".8"/></svg></div>
        <h1>Suas notas e faltas, mesmo com o NSA fora do ar</h1>
        <p>Entre uma vez no NSA por aqui. O app guarda tudo neste aparelho e calcula quanto falta para passar e quantas vezes você ainda pode faltar.</p>
        <div class="actions">
          ${podeLogar ? '<button class="btn" data-action="login">Entrar no NSA</button>' : '<p class="muted">Abra pelo app de Windows ou Android para entrar no NSA.</p>'}
        </div>
        ${podeLogar ? `<ol class="steps">
          <li>Clique em <b>Entrar no NSA</b>. Abre a página normal do NSA.</li>
          <li>Faça o login como sempre (código da Etec, RM, senha e o "Não sou um robô").</li>
          <li>Pronto: o app detecta que você entrou, baixa boletim, faltas e horário e guarda tudo.</li>
          <li>Sua senha não é salva pelo app.</li>
          ${bridge.platform === 'electron' ? '<li>Se a verificação de segurança do NSA der erro nessa janela, use a <b>extensão do navegador</b>: instale no Chrome ou Opera, entre no NSA por lá e os dados chegam aqui sozinhos (detalhes em Ajustes).</li>' : ''}
        </ol>` : ''}
      </div>`;
  }

  function resumoMencoes() {
    const comps = S.data?.boletim?.componentes || [];
    return comps.map((c) => ({ c, s: C.situacaoMencoes(c, S.cfg) }));
  }

  function resumoFaltas() {
    const comps = S.data?.faltas?.componentes || [];
    return comps.map((c) => ({ c, s: C.situacaoFaltas(c) }));
  }

  function proximoDiaLetivo() {
    const dias = C.faltasPorDia(S.data?.faltas, S.data?.horario, S.cfg).dias;
    if (!dias.length) return null;
    const hoje = hojeDia();
    const agora = new Date().getHours();
    // depois das 18h, mostra o próximo dia
    for (let i = agora >= 18 ? 1 : 0; i < 8; i++) {
      const d = ((hoje - 1 + i) % 7) + 1;
      const found = dias.find((x) => x.diaSemana === d);
      if (found) return { ...found, quando: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : DIA[d] };
    }
    return null;
  }

  function viewInicio() {
    const f = S.data?.faltas;
    const t = f?.totais || {};
    const freq = t.freqTotal;
    const restam = t.permitidas != null && t.faltas != null ? t.permitidas - t.faltas : null;
    const usado = t.permitidas ? Math.min(100, (t.faltas / t.permitidas) * 100) : 0;
    const meterCls = usado > 90 ? 'bad' : usado > 70 ? 'warn' : '';

    const men = resumoMencoes();
    const ok = men.filter((x) => ['garantido', 'aprovado', 'dispensado'].includes(x.s.status)).length;
    const precisa = men.filter((x) => x.s.status === 'precisa');
    const ruim = men.filter((x) => ['impossivel', 'reprovado'].includes(x.s.status));

    const prox = proximoDiaLetivo();

    const alerts = [];
    for (const { c, s } of resumoFaltas()) {
      if (s.status === 'estourou') {
        alerts.push(['bad', `<b>${esc(T(c.nome))}</b>: ${c.faltas} faltas de ${c.permitidas} permitidas (frequência ${fmt(c.freqTotal)}%)${s.encerrado ? '. As aulas do ano já acabaram nessa matéria.' : '. Evite faltar nessa matéria.'}`]);
      } else if (s.status === 'atencao' && !s.encerrado && (s.aulasRestantes == null || s.restantes < s.aulasRestantes)) {
        alerts.push(['warn', `<b>${esc(T(c.nome))}</b>: só pode faltar mais ${s.restantes} aula${s.restantes === 1 ? '' : 's'}.`]);
      }
    }
    for (const { c, s } of ruim) alerts.push(['bad', `<b>${esc(T(c.nome))}</b>: ${s.status === 'impossivel' ? 'mesmo com MB não chega na média mínima' : 'média abaixo do mínimo'}.`]);
    for (const { c, s } of precisa) alerts.push(['warn', `<b>${esc(T(c.nome))}</b>: precisa de pelo menos <b>${s.faltam === 1 ? s.precisaMencao : fmt2(s.precisaMedia) + ' de média'}</b> ${s.faltam === 1 ? 'no último bimestre' : `nos ${s.faltam} bimestres que faltam`}.`]);

    const novidades = S.log.slice(0, 8);

    let proxHtml = '<p class="muted">Sem horário salvo.</p>';
    if (prox) {
      const n = prox.escolhido;
      let det = '';
      if (prox.semAulas) det = 'Nenhuma matéria desse dia tem aulas restantes.';
      else if (prox.todas && !prox.estourados.length) det = 'As matérias desse dia já estão fechando a carga horária.';
      else if (S.cfg.regraFrequencia === 'total') det = `Cada ${DIA[prox.diaSemana].toLowerCase()} custa ${prox.custoDia} aulas.`;
      else if (prox.limitante) det = `Quem limita: ${esc(T(prox.limitante.nome))} (restam ${Math.max(0, prox.limitante.restantes)} faltas, ${prox.limitante.aulasNoDia} aula${prox.limitante.aulasNoDia > 1 ? 's' : ''} no dia).`;
      proxHtml = `
        <div class="big ${prox.todas || n > 1 ? 'ok-t' : n === 0 ? 'bad-t' : 'warn-t'}">${prox.semAulas ? '—' : prox.todas && !prox.estourados.length ? 'Pode faltar' : n == null ? '?' : n === 0 ? 'Não falte' : `${n}×`}</div>
        <div>${prox.semAulas ? '' : prox.todas && !prox.estourados.length ? 'Faltar não passa do limite em nenhuma matéria do dia.' : n === 0 ? `Faltar ${prox.quando === 'Hoje' || prox.quando === 'Amanhã' ? prox.quando.toLowerCase() : 'na ' + DIA[prox.diaSemana].toLowerCase()} passa do limite.` : `Ainda dá para faltar ${n} ${n === 1 ? DIA[prox.diaSemana].toLowerCase() : DIA_PLURAL[prox.diaSemana]}.`}</div>
        <p class="muted small">${det}</p>`;
    }

    return `
      <div class="hero">
        <div class="card main">
          <h3>Frequência da série</h3>
          <div class="big">${fmt(freq)}%</div>
          <div>${t.faltas ?? '—'} faltas de ${t.permitidas ?? '—'} permitidas · <b class="${restam != null && restam < 20 ? 'warn-t' : 'ok-t'}">restam ${restam ?? '—'}</b></div>
          <div class="meter ${meterCls}"><span style="width:${usado.toFixed(1)}%"></span></div>
          <p class="muted small">Freq. atual (aulas dadas até hoje): ${fmt(t.freqAtual)}% · mínimo 75%</p>
        </div>
        <div class="card">
          <h3>${prox ? `${esc(prox.quando)} · ${DIA[prox.diaSemana]}` : 'Próximo dia'}</h3>
          ${proxHtml}
        </div>
      </div>

      <div class="grid cols-3" style="margin-top:14px">
        <div class="card"><h3>Menções</h3><div class="big ok-t">${ok}<span class="muted" style="font-size:18px"> / ${men.length}</span></div><div class="muted small">matérias já garantidas (média ≥ ${fmt(S.cfg.mediaMinima)})${mediaGeralInicio()}</div></div>
        <div class="card"><h3>Precisam de atenção</h3><div class="big ${precisa.length || ruim.length ? 'warn-t' : 'ok-t'}">${precisa.length + ruim.length}</div><div class="muted small">matérias que ainda dependem do último bimestre</div></div>
        <div class="card"><h3>Atualização</h3><div class="big" style="font-size:22px;margin-top:10px">${esc(relTime(S.data.syncedAt))}</div><div class="muted small">${S.data.viaExtensao ? 'recebido da extensão do navegador' : bridge.canBackground ? `atualiza sozinho a cada ${S.cfg.intervalo} min` : 'atualiza quando você abre o app'}</div></div>
      </div>

      <div class="section-title"><h2>Atenção</h2><span class="muted">${alerts.length ? '' : 'nada preocupante'}</span></div>
      <div class="alert-list">
        ${alerts.length ? alerts.map(([k, h]) => `<div class="alert ${k}"><span class="dot"></span><div>${h}</div></div>`).join('') : '<div class="alert ok"><span class="dot"></span><div>Tudo em ordem: nenhuma matéria passou do limite de faltas e todas as menções estão garantidas.</div></div>'}
      </div>

      ${ultimasAulasHtml(5, true)}

      <div class="section-title"><h2>Novidades</h2><span class="muted">${novidades.length ? '' : 'nenhuma ainda'}</span></div>
      <div class="alert-list">
        ${novidades.map((n) => `<div class="alert info"><span class="dot"></span><div>${esc(n.texto)} <span class="muted small">· ${esc(relTime(n.em))}</span></div></div>`).join('') || '<p class="muted small">Quando sair menção nova ou aparecer falta nova, aparece aqui (e chega notificação).</p>'}
      </div>`;
  }

  function mediaGeralInicio() {
    const D = C.desempenho(todosBoletins(), S.cfg);
    const atual = D.series.find((x) => x.modulo === S.data?.boletim?.modulo) || D.series[D.series.length - 1];
    if (!atual) return '';
    return `<br>Média geral da ${esc(nomeSerie(atual.modulo))}: <b class="txt">${fmt2(atual.media)}</b>`;
  }

  function chip(m, label) {
    const cls = m && ['MB', 'B', 'R', 'I'].includes(m) ? m : m ? '' : 'vazio';
    return `<span class="chip ${cls}">${esc(m || '–')}<small>${esc(label)}</small></span>`;
  }

  

  /* ---------------- desempenho geral (média de todas as matérias) ---------------- */
  function todosBoletins() {
    const todas = { ...(S.data?.boletins || {}) };
    const atual = S.data?.boletim;
    if (atual && atual.modulo) todas[atual.modulo] = atual;
    return todas;
  }

  const serieCurta = (m) => nomeSerie(m).replace(' série', '');

  function desempenhoHtml() {
    const D = C.desempenho(todosBoletins(), S.cfg);
    if (!D.series.length) return '';
    const nb = S.cfg.bimestres || 4;
    const linhas = D.series.map((sr) => `
      <tr>
        <td><b>${esc(serieCurta(sr.modulo))}<span class="hide-sm"> série</span></b></td>
        ${sr.bimestres.map((b) => `<td class="num">${b.media == null ? '<span class="muted">—</span>' : fmt2(b.media)}</td>`).join('')}
        <td class="num ano"><b>${fmt2(sr.media)}</b>${sr.completo ? '' : ' <span class="muted small hide-sm">parcial</span>'}</td>
      </tr>`).join('');
    return `
      <div class="section-title" style="margin-top:10px">
        <h2>Média geral</h2>
        <span class="muted">todas as matérias juntas</span>
      </div>
      <div class="card table-wrap" style="padding:4px 10px">
        <table class="tbl compacta">
          <thead><tr><th>Série</th>${Array.from({ length: nb }, (_, i) => `<th class="num">${i + 1}º bim</th>`).join('')}<th class="num">Ano</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>`;
  }

  function viewMencoes() {
    const atual = S.data.boletim;
    const todas = { ...(S.data.boletins || {}) };
    if (atual && atual.modulo) todas[atual.modulo] = atual;
    const series = Object.keys(todas).sort();
    const serie = S.serie && todas[S.serie] ? S.serie : atual?.modulo;
    const b = (serie && todas[serie]) || atual;
    const ehAtual = !atual || b === atual || b.modulo === atual.modulo;
    const naoComecou = b && b.componentes.length > 0 && b.componentes.every((c) => c.sinteses.every((m) => !m) && !c.final);
    const items = (b?.componentes || []).map((c) => ({ c, s: C.situacaoMencoes(c, S.cfg) }));
    const ordem = { impossivel: 0, reprovado: 1, precisa: 2, 'sem-dados': 3, garantido: 4, aprovado: 5, dispensado: 6 };
    items.sort((a, b) => (ordem[a.s.status] - ordem[b.s.status]) || ((b.s.precisaMedia || 0) - (a.s.precisaMedia || 0)) || a.c.nome.localeCompare(b.c.nome));
    const min = S.cfg.mediaMinima;

    const cards = items.map(({ c, s }) => {
      let st = ['', ''], txt = '';
      switch (s.status) {
        case 'garantido': st = ['ok', 'Já passou']; txt = s.faltam === 1 ? `Mesmo tirando I no ${s.lancadas + 1}º bimestre, a média fica ≥ ${fmt(min)}.` : 'Mesmo com I em todos os bimestres que faltam, a média fica acima do mínimo.'; break;
        case 'precisa': st = ['warn', `Precisa de ${s.faltam === 1 ? s.precisaMencao : fmt2(s.precisaMedia)}`]; txt = s.faltam === 1 ? `Precisa de pelo menos <b>${s.precisaMencao}</b> no ${s.lancadas + 1}º bimestre.` : `Precisa de média <b>${fmt2(s.precisaMedia)}</b> nos ${s.faltam} bimestres que faltam.`; break;
        case 'impossivel': st = ['bad', 'Não alcança']; txt = 'Mesmo com MB no que falta, não chega na média mínima. Vale conversar com o professor sobre recuperação.'; break;
        case 'aprovado': st = ['ok', `Média ${fmt2(s.media)}`]; txt = `Média final ${fmt2(s.media)} (≈ ${s.mencaoEstimada}).`; break;
        case 'reprovado': st = ['bad', `Média ${fmt2(s.media)}`]; txt = `Média final ${fmt2(s.media)}, abaixo de ${fmt(min)}.`; break;
        case 'dispensado': st = ['ok', 'Aproveitamento']; txt = 'Aproveitamento de estudos.'; break;
        default: st = ['', naoComecou ? 'Não começou' : 'Sem menções']; txt = naoComecou ? '' : 'Ainda não há menções lançadas.';
      }
      const limite = c.ch ? Math.floor(c.ch * 0.25) : null;
      const chLine = c.ch ? `<span class="muted small">Carga horária ${c.ch} aulas · pode faltar até ${limite} (25%)${!naoComecou && c.faltas != null ? ` · ${c.faltas} faltas até o conselho` : ''}</span>` : '';
      const parcial = s.parcial != null && s.faltam > 0 ? `<span class="muted small">Média até agora ${fmt2(s.parcial)} (≈ ${C.mencaoDaMedia(s.parcial)})</span>` : '';
      const scen = s.cenarios ? `<div class="scen"><span class="muted">Se tirar no ${s.lancadas + 1}º:</span>${s.cenarios.map((x) => `<span class="s ${x.passa ? 'pass' : 'fail'}">${x.mencao} → ${fmt2(x.media)}</span>`).join('')}</div>` : '';
      return `
        <div class="card subj">
          <div class="subj-head">
            <div class="subj-name">${esc(T(c.nome))}</div>
            <span class="status ${st[0]}">${esc(st[1])}</span>
          </div>
          <div class="chips">
            ${c.sinteses.map((m, i) => chip(m, `${i + 1}º bim`)).join('')}
            ${c.final ? chip(c.final, 'final') : ''}
          </div>
          ${txt ? `<div>${txt}</div>` : ''}
          ${parcial}
          ${scen}
          ${chLine}
        </div>`;
    }).join('');

    const seletor = series.length > 1 ? `<div class="seg">${series.map((m) => `<button data-action="serie" data-v="${esc(m)}" class="${m === b?.modulo ? 'on' : ''}">${esc(nomeSerie(m))}${atual && m === atual.modulo ? ' (atual)' : ''}</button>`).join('')}</div>` : '';
    const chTotal = (b?.componentes || []).reduce((a, c) => a + (c.ch || 0), 0);
    const aviso = naoComecou
      ? `<div class="alert info" style="margin-bottom:14px"><span class="dot"></span><div>A ${esc(nomeSerie(b.modulo))} ainda não começou. Estas são as matérias e a carga horária previstas: ${b.componentes.length} matérias, ${chTotal} aulas no total, limite de ${Math.floor(chTotal * 0.25)} faltas (25%).</div></div>`
      : !ehAtual ? `<div class="alert info" style="margin-bottom:14px"><span class="dot"></span><div>Você está vendo a ${esc(nomeSerie(b.modulo))}. A série atual é a ${esc(nomeSerie(atual.modulo))}.</div></div>` : '';
    return `
      ${desempenhoHtml()}
      <div class="section-title">
        <h2>Menções ${b?.modulo ? '· ' + esc(nomeSerie(b.modulo)) : ''}</h2>
        ${seletor}
      </div>
      <p class="muted small" style="margin:-4px 2px 12px">I = 1 · R = 2 · B = 3 · MB = 4 · média = soma ÷ 4 · mínimo ${fmt(min)}</p>
      ${aviso}
      ${items.length ? `<div class="grid cols-2">${cards}</div>` : '<p class="muted">Boletim ainda não carregado.</p>'}
      <p class="muted small" style="margin-top:16px">A menção final de verdade é decidida no Conselho de Classe. Aqui é a conta da média com os valores I=1, R=2, B=3, MB=4. Dá para mudar o mínimo em Ajustes.</p>`;
  }

  function viewFaltas() {
    const f = S.data.faltas;
    const pd = C.faltasPorDia(f, S.data.horario, S.cfg);
    const regra = S.cfg.regraFrequencia;
    const hoje = hojeDia();

    const dayCards = pd.dias.map((d) => {
      const n = d.escolhido;
      let det = '', cls = n === 0 ? 'bad-t' : n === 1 ? 'warn-t' : 'ok-t', big = n == null ? '?' : String(n);
      if (d.semAulas) { big = '—'; cls = 'muted'; det = 'Sem aulas restantes nesse dia.'; }
      else if (d.todas && !d.estourados.length) { big = 'Todas'; cls = 'ok-t'; det = 'Dá para faltar em todas as aulas que ainda restam nesse dia sem passar do limite.'; }
      else if (regra === 'componente') {
        det = d.limitante ? `Limite: <b>${esc(T(d.limitante.nome))}</b> · restam ${Math.max(0, d.limitante.restantes)} faltas, ${d.limitante.aulasNoDia} aula${d.limitante.aulasNoDia > 1 ? 's' : ''}/dia` : '';
      } else {
        det = `Cada ${DIA[d.diaSemana].toLowerCase()} custa ${d.custoDia} aulas.`;
        if (d.podeFaltar != null && d.podeFaltar < d.podeFaltarTotal) det += ` <span class="warn-t">Por matéria, só ${d.podeFaltar} (${esc(T(d.limitante.nome))}).</span>`;
      }
      if (d.estourados.length) det += `<br><span class="bad-t">Já passou do limite: ${d.estourados.map((e) => esc(T(e.nome))).join(', ')}</span>`;
      return `
        <div class="card day-card ${d.diaSemana === hoje ? 'today' : ''}">
          <h3>${DIA[d.diaSemana]}${d.diaSemana === hoje ? '<span class="tag accent">hoje</span>' : ''}</h3>
          <div class="n ${cls}">${big}<span class="muted" style="font-size:14px;font-weight:500"> ${d.semAulas || big === 'Todas' ? '' : n === 1 ? 'vez' : 'vezes'}</span></div>
          <div class="muted small">${det}</div>
        </div>`;
    }).join('');

    const rows = resumoFaltas().sort((a, b) => (a.s.restantes ?? 99) - (b.s.restantes ?? 99)).map(({ c, s }) => {
      const usado = c.permitidas ? Math.min(100, (c.faltas / c.permitidas) * 100) : 0;
      const mcls = s.status === 'estourou' ? 'bad' : s.status === 'atencao' ? 'warn' : '';
      return `<tr class="clicavel" data-action="abrir-diario" data-k="${esc(c.key)}" title="Ver o diário de ${esc(T(c.nome))}">
        <td>${esc(T(c.nome))}${s.encerrado ? '<span class="tag">encerrada</span>' : ''}</td>
        <td class="num">${c.faltas ?? '—'}<span class="muted"> / ${c.permitidas ?? '—'}</span></td>
        <td class="num ${s.status === 'estourou' ? 'bad-t' : s.status === 'atencao' ? 'warn-t' : 'ok-t'}"><b>${s.restantes ?? '—'}</b></td>
        <td class="num hide-sm-col">${fmt(c.freqAtual)}%</td>
        <td class="num">${fmt(c.freqTotal)}%</td>
        <td class="bar hide-sm-col"><div class="meter ${mcls}" style="margin:0"><span style="width:${usado.toFixed(1)}%"></span></div></td>
      </tr>`;
    }).join('');

    const t = f.totais || {};

    // simulador
    const sim = C.simular(f, S.data.horario, S.sim);
    const estoura = sim.componentes.filter((c) => c.estoura && c.extra > 0);
    const qtdSim = Object.values(S.sim).reduce((a, b) => a + b, 0);
    const simDays = pd.dias.map((d) => `
      <div class="sim-day">
        <span>${DIA[d.diaSemana]}</span>
        <div class="stepper"><button data-action="sim" data-dia="${d.diaSemana}" data-d="-1">−</button><b>${S.sim[d.diaSemana] || 0}</b><button data-action="sim" data-dia="${d.diaSemana}" data-d="1">+</button></div>
      </div>`).join('');
    const simOut = !qtdSim ? '<p class="muted small">Escolha quantos dias de cada tipo você quer faltar.</p>' : `
      <div class="alert-list" style="margin-top:12px">
        <div class="alert ${sim.totalDepois > sim.totalPermitidas ? 'bad' : 'info'}"><span class="dot"></span><div>Total da série: ${sim.totalDepois} faltas de ${sim.totalPermitidas} · frequência ${fmt(sim.freqTotalDepois)}%</div></div>
        ${estoura.length ? estoura.map((c) => `<div class="alert bad"><span class="dot"></span><div><b>${esc(T(c.nome))}</b> passaria do limite: ${c.faltasDepois} de ${c.permitidas} (${fmt(c.freqTotalDepois)}%)</div></div>`).join('') : '<div class="alert ok"><span class="dot"></span><div>Nenhuma matéria passaria do limite com essas faltas.</div></div>'}
      </div>`;

    return `
      <div class="section-title" style="margin-top:10px">
        <h2>Quantas vezes ainda posso faltar</h2>
        <div class="seg">
          <button data-action="regra" data-v="componente" class="${regra === 'componente' ? 'on' : ''}">Por matéria</button>
          <button data-action="regra" data-v="total" class="${regra === 'total' ? 'on' : ''}">Total da série</button>
        </div>
      </div>
      ${S.data.horario ? `<div class="grid days">${dayCards}</div>` : '<p class="muted">Sem horário salvo: não dá para calcular por dia da semana.</p>'}
      <p class="muted small">${regra === 'componente' ? '"Por matéria" é o mais seguro: considera a matéria mais apertada daquele dia (o NSA mostra "Faltas permitidas" por matéria).' : '"Total da série" usa o total de faltas permitidas da série inteira.'} Matérias com todas as aulas já dadas ficam de fora.</p>

      <div class="section-title"><h2>Por matéria</h2><span class="muted">${t.faltas ?? '—'} de ${t.permitidas ?? '—'} faltas · freq. total ${fmt(t.freqTotal)}% · toque numa matéria para ver o diário</span></div>
      <div class="card table-wrap" style="padding:6px 10px">
        <table class="tbl">
          <thead><tr><th>Matéria</th><th class="num">Faltas / limite</th><th class="num">Restam</th><th class="num hide-sm-col">Freq. atual</th><th class="num">Freq. total</th><th class="hide-sm-col">Uso do limite</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>

      ${S.data.horario ? `
      <div class="section-title"><h2>Simulador</h2><button class="btn btn-ghost btn-sm" data-action="simreset">Limpar</button></div>
      <div class="card">
        <div class="sim-days">${simDays}</div>
        ${simOut}
      </div>` : ''}`;
  }

  /* ---------------- diário ---------------- */
  function diarioDados() {
    const f = S.data?.faltas;
    const dia = f?.diario || {};
    return (f?.componentes || []).map((c) => {
      const d = dia[c.key] || null;
      const aulas = (d?.aulas || []).slice().sort(porDataDesc);
      return { c, d, aulas, ultAula: aulas[0] || null, ultFalta: aulas.find((a) => a.faltas > 0) || null };
    });
  }

  function ultimasAulasHtml(qtd, noInicio) {
    const todas = diarioDados().flatMap((x) => x.aulas.map((a) => ({ ...a, c: x.c }))).sort(porDataDesc).slice(0, qtd);
    if (!todas.length) return noInicio ? '' : '';
    return `
      <div class="section-title"><h2>Últimas aulas lançadas</h2>${noInicio ? '<button class="link" data-action="ir-diario">ver diário completo</button>' : ''}</div>
      <div class="card lista-aulas">
        ${todas.map((a) => `
          <button class="aula-linha ${a.faltas > 0 ? 'com-falta' : ''}" data-action="abrir-diario" data-k="${esc(a.c.key)}">
            <span class="quando">${esc(dataCurta(a.iso))}</span>
            <span class="oque"><b>${esc(T(a.c.nome))}</b><span>${esc(a.conteudo || 'Sem conteúdo registrado')}</span></span>
            <span class="marca">${a.faltas > 0 ? `<span class="falta-tag">${fmt(a.faltas)} falta${a.faltas > 1 ? 's' : ''}</span>` : `<span class="muted small">${fmt(a.aulasDadas)} aula${a.aulasDadas > 1 ? 's' : ''}</span>`}</span>
          </button>`).join('')}
      </div>`;
  }

  function viewDiario() {
    const f = S.data?.faltas;
    if (!f || !f.componentes?.length) return '<p class="muted" style="margin-top:20px">Ainda não há dados de faltas salvos.</p>';
    if (S.diarioSel) return viewDiarioMateria(S.diarioSel);
    const itens = diarioDados();
    const temAlgum = itens.some((x) => x.d);
    const ordem = itens.slice().sort((a, b) => String(b.ultAula?.iso || '').localeCompare(String(a.ultAula?.iso || '')) || a.c.nome.localeCompare(b.c.nome));
    const cards = ordem.map(({ c, d, aulas, ultAula, ultFalta }) => {
      const usado = c.permitidas ? Math.min(100, (c.faltas / c.permitidas) * 100) : 0;
      const mcls = c.faltas > c.permitidas ? 'bad' : usado > 75 ? 'warn' : '';
      return `
        <button class="card materia" data-action="abrir-diario" data-k="${esc(c.key)}">
          <span class="materia-nome">${esc(T(c.nome))}</span>
          <span class="materia-info">
            <span><span class="muted">Última aula</span> ${ultAula ? `${esc(dataCurta(ultAula.iso))} <span class="muted">· ${esc(haQuantoTempo(ultAula.iso))}</span>` : `<span class="muted">${d ? 'nenhuma' : 'não baixada'}</span>`}</span>
            <span><span class="muted">Última falta</span> ${ultFalta ? `<span class="bad-t">${esc(dataCurta(ultFalta.iso))}</span>` : `<span class="muted">${d ? 'nenhuma' : '—'}</span>`}</span>
          </span>
          <span class="materia-pe">
            <span class="num">${c.faltas ?? '—'}<span class="muted"> / ${c.permitidas ?? '—'} faltas</span></span>
            <span class="muted small">${aulas.length ? aulas.length + ' registro' + (aulas.length > 1 ? 's' : '') : ''}</span>
          </span>
          <span class="meter fino ${mcls}"><span style="width:${usado.toFixed(1)}%"></span></span>
        </button>`;
    }).join('');
    return `
      <div class="section-title" style="margin-top:10px">
        <h2>Diário de classe</h2>
        <span class="muted">${f.modulo ? esc(nomeSerie(f.modulo)) + ' · ' : ''}${temAlgum ? 'salvo neste aparelho, abre mesmo com o NSA fora do ar' : 'o diário vem na próxima atualização'}</span>
      </div>
      ${ultimasAulasHtml(8, false)}
      <div class="section-title"><h2>Matérias</h2><span class="muted">ordenadas pela aula mais recente</span></div>
      <div class="grid cols-3 materias">${cards}</div>`;
  }

  function viewDiarioMateria(k) {
    const item = diarioDados().find((x) => x.c.key === k);
    if (!item) { S.diarioSel = null; return viewDiario(); }
    const { c, d, aulas, ultAula, ultFalta } = item;
    const s = C.situacaoFaltas(c, S.cfg);
    const restam = s && s.restantes != null ? s.restantes : (c.permitidas != null && c.faltas != null ? c.permitidas - c.faltas : null);
    const profs = [...new Set(aulas.map((a) => a.professor).filter(Boolean))];
    const umProf = profs.length <= 1;
    const comFalta = aulas.filter((a) => a.faltas > 0);
    const lista = S.diarioFiltro === 'faltas' ? comFalta : aulas;

    let mesAtual = '';
    const linhas = lista.map((a) => {
      const dt = dataDe(a.iso);
      const mes = dt ? `${MESES[dt.getMonth()].replace(/^./, (x) => x.toUpperCase())} de ${dt.getFullYear()}` : '';
      let sep = '';
      if (mes && mes !== mesAtual) { mesAtual = mes; sep = `<tr class="mes"><td colspan="${umProf ? 4 : 5}">${esc(mes)}</td></tr>`; }
      return `${sep}<tr class="${a.faltas > 0 ? 'com-falta' : ''}">
        <td class="d"><b>${esc(dataCurta(a.iso).split(', ')[1] || a.data)}</b><span>${esc(dataCurta(a.iso).split(', ')[0])}</span></td>
        <td class="c">${esc(a.conteudo || '—')}</td>
        ${umProf ? '' : `<td class="p">${esc(T(a.professor || ''))}</td>`}
        <td class="num a" data-rotulo="aulas">${fmt(a.aulasDadas)}</td>
        <td class="num f" data-rotulo="faltas">${a.faltas > 0 ? `<span class="falta-tag">${fmt(a.faltas)}</span>` : '<span class="muted">0</span>'}</td>
      </tr>`;
    }).join('');

    return `
      <div class="voltar-linha"><button class="link" data-action="fechar-diario">← Todas as matérias</button></div>
      <div class="materia-topo">
        <h2>${esc(T(c.nome))}</h2>
        <p class="muted small">${umProf && profs[0] ? 'Professor(a): ' + esc(T(profs[0])) + ' · ' : ''}${d ? 'diário baixado ' + esc(relTime(d.em)) : 'diário ainda não baixado'}</p>
      </div>
      <div class="stats">
        <div><span>Aulas dadas</span><b>${c.aulasDadas ?? '—'}<small> / ${c.ch ?? '—'}</small></b></div>
        <div><span>Faltas</span><b class="${c.faltas > c.permitidas ? 'bad-t' : ''}">${c.faltas ?? '—'}<small> / ${c.permitidas ?? '—'}</small></b></div>
        <div><span>Ainda pode faltar</span><b class="${restam != null && restam <= 0 ? 'bad-t' : restam != null && restam <= 4 ? 'warn-t' : 'ok-t'}">${restam == null ? '—' : Math.max(0, restam)}${restam != null && restam < 0 ? `<small> passou ${-restam}</small>` : ''}</b></div>
        <div><span>Frequência</span><b>${fmt(c.freqTotal)}%</b></div>
        <div><span>Última aula</span><b class="menor">${ultAula ? esc(dataCurta(ultAula.iso)) : '—'}</b></div>
        <div><span>Última falta</span><b class="menor ${ultFalta ? 'bad-t' : ''}">${ultFalta ? esc(dataCurta(ultFalta.iso)) : 'nenhuma'}</b></div>
      </div>
      ${!d ? `<div class="alert info" style="margin-top:14px"><span class="dot"></span><div>O diário desta matéria ainda não foi baixado. Ele vem junto na próxima atualização.</div></div>` : `
      <div class="section-title">
        <h2>Aulas</h2>
        <div class="seg">
          <button data-action="diario-filtro" data-v="todas" class="${S.diarioFiltro !== 'faltas' ? 'on' : ''}">Todas (${aulas.length})</button>
          <button data-action="diario-filtro" data-v="faltas" class="${S.diarioFiltro === 'faltas' ? 'on' : ''}">Com falta (${comFalta.length})</button>
        </div>
      </div>
      <div class="card table-wrap" style="padding:4px 10px">
        ${lista.length ? `<table class="tbl diario">
          <thead><tr><th>Data</th><th>Conteúdo</th>${umProf ? '' : '<th>Professor</th>'}<th class="num">Aulas</th><th class="num">Faltas</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table>` : '<p class="muted small" style="padding:10px 4px">Nenhuma falta registrada nesta matéria.</p>'}
      </div>`}`;
  }

  function viewHorario() {
    const h = S.data.horario;
    if (!h || !h.dias.length) return '<p class="muted" style="margin-top:20px">Horário ainda não carregado.</p>';
    const hoje = hojeDia();
    const head = h.dias.map((d) => `<th class="${d.diaSemana === hoje ? 'today' : ''}">${esc(d.nome)}</th>`).join('');
    const body = h.aulas.map((a) => `<tr>
      <td class="slot">${esc(a.ordem)}<br>${esc(a.hora || '')}</td>
      ${a.porDia.map((comps, i) => `<td>${comps.length ? comps.map((c) => `<div class="cls ${h.dias[i].diaSemana === hoje ? 'today' : ''}"><b>${esc(c.nome)}</b><span>${esc(c.professor || '')}</span></div>`).join('') : '<div class="cls" style="opacity:.35"></div>'}</td>`).join('')}
    </tr>`).join('');

    const idx = Math.max(0, h.dias.findIndex((d) => d.diaSemana === S.dia));
    const pick = h.dias.map((d, i) => `<button data-action="dia" data-i="${d.diaSemana}" class="${i === idx ? 'on' : ''}">${DIA_CURTO[d.diaSemana] || esc(d.nome)}</button>`).join('');
    const list = h.aulas.map((a) => {
      const comps = a.porDia[idx] || [];
      return `<div class="row"><div class="t">${esc(a.hora || a.ordem)}</div>${comps.length ? comps.map((c) => `<div class="cls"><b>${esc(c.nome)}</b><span>${esc(c.professor || '')}</span></div>`).join('') : '<div class="cls" style="opacity:.4"><span>sem aula</span></div>'}</div>`;
    }).join('');

    return `
      <div class="section-title" style="margin-top:10px"><h2>Horário</h2><span class="muted">${h.dias[0]?.data ? 'semana de ' + esc(h.dias[0].data) : ''}</span></div>
      <table class="tt"><thead><tr><th class="slot"></th>${head}</tr></thead><tbody>${body}</tbody></table>
      <div class="day-pick">${pick}</div>
      <div class="day-list">${list}</div>`;
  }

  function viewAjustes() {
    const c = S.cfg;
    const isElectron = bridge.platform === 'electron';
    const opt = (v, cur, label) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
    return `
      <div class="section-title" style="margin-top:10px"><h2>Conta do NSA</h2></div>
      <div class="card">
        <div class="form-row">
          <div class="lbl"><b>Endereço do NSA</b><span>O mesmo que você usa no navegador.</span></div>
          <input type="text" data-cfg="origin" value="${esc(c.origin)}">
        </div>
        <div class="form-row">
          <div class="lbl"><b>Sessão</b><span>${S.session === 'ok' ? 'Conectado.' : 'Desconectado.'} Sua senha nunca é salva: o login é feito direto no site do NSA.</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${bridge.canLogin ? '<button class="btn btn-sm" data-action="login">Entrar no NSA</button><button class="btn btn-ghost btn-sm" data-action="logout">Sair</button>' : '<span class="muted small">Disponível no app de Windows/Android.</span>'}
          </div>
        </div>
        ${bridge.platform === 'electron' ? `<div class="form-row">
          <div class="lbl"><b>Extensão do navegador</b><span>Para quando o login por aqui falhar na verificação de segurança. Instale a extensão "Boletim de Bolso" no Chrome ou Opera (arquivo da página de Releases no GitHub), entre no NSA pelo navegador e deixe este app aberto: os dados chegam aqui sozinhos e são reenviados a cada hora enquanto a aba do NSA estiver aberta.</span></div>
          <span class="muted small">${S.data && S.data.viaExtensao ? 'Recebendo dados da extensão.' : 'Nenhum dado recebido ainda.'}</span>
        </div>` : ''}
      </div>

      <div class="section-title"><h2>Aparência</h2></div>
      <div class="card">
        <div class="form-row">
          <div class="lbl"><b>Tema</b><span>Também dá para trocar pelo botão no topo.</span></div>
          <div class="seg">
            <button data-action="tema" data-v="escuro" class="${c.tema !== 'claro' ? 'on' : ''}">Escuro</button>
            <button data-action="tema" data-v="claro" class="${c.tema === 'claro' ? 'on' : ''}">Claro</button>
          </div>
        </div>
      </div>

      <div class="section-title"><h2>Cálculos</h2></div>
      <div class="card">
        <div class="form-row">
          <div class="lbl"><b>Média mínima para passar</b><span>Com I=1, R=2, B=3, MB=4. Use 1,5 se a escola arredonda a média.</span></div>
          <select data-cfg="mediaMinima" data-num="1">
            ${[1.5, 1.75, 2, 2.25, 2.5, 3].map((v) => opt(v, c.mediaMinima, fmt(v) + (v === 2 ? ' (R)' : v === 3 ? ' (B)' : ''))).join('')}
          </select>
        </div>
        <div class="form-row">
          <div class="lbl"><b>Regra de faltas</b><span>"Por matéria" usa o limite de cada componente; "Total" usa o limite somado da série.</span></div>
          <select data-cfg="regraFrequencia">
            ${opt('componente', c.regraFrequencia, 'Por matéria (mais seguro)')}${opt('total', c.regraFrequencia, 'Total da série')}
          </select>
        </div>
      </div>

      <div class="section-title"><h2>Atualização</h2></div>
      <div class="card">
        <div class="form-row">
          <div class="lbl"><b>Atualizar a cada</b><span>${bridge.canBackground ? 'Enquanto o app estiver aberto ou na bandeja do Windows.' : 'No Android, atualiza ao abrir ou voltar para o app.'}</span></div>
          <select data-cfg="intervalo" data-num="1">
            ${[30, 60, 120, 240].map((v) => opt(v, c.intervalo, v < 60 ? v + ' min' : v / 60 + ' h')).join('')}
          </select>
        </div>
        <div class="form-row">
          <div class="lbl"><b>Notificações</b><span>Menção nova, falta nova e sessão expirada.</span></div>
          <label class="switch"><input type="checkbox" data-cfg="notificar" ${c.notificar ? 'checked' : ''}><span></span></label>
        </div>
        ${isElectron ? `<div class="form-row">
          <div class="lbl"><b>Iniciar com o Windows</b><span>Abre minimizado na bandeja e já atualiza.</span></div>
          <label class="switch"><input type="checkbox" data-cfg="autostart" ${c.autostart ? 'checked' : ''}><span></span></label>
        </div>` : ''}
      </div>

      <div class="section-title"><h2>Dados</h2></div>
      <div class="card">
        <div class="form-row">
          <div class="lbl"><b>Apagar dados salvos</b><span>Remove boletim, faltas, horário e novidades deste aparelho.</span></div>
          <button class="btn btn-danger btn-sm" data-action="wipe">Apagar</button>
        </div>
        <div class="form-row"><div class="lbl"><span>Boletim de Bolso 1.5 · ${esc(bridge.platform)} · os dados ficam só neste aparelho.</span></div></div>
      </div>`;
  }

  /* ---------------- eventos ---------------- */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 4200);
  }

  document.addEventListener('click', async (e) => {
    const tab = e.target.closest('#tabs button');
    if (tab) { S.tab = tab.dataset.tab; if (S.tab === 'diario') S.diarioSel = null; render(); window.scrollTo(0, 0); return; }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const a = el.dataset.action;
    if (a === 'login') return login();
    if (a === 'logout') return logout();
    if (a === 'sync') return sync({ manual: true });
    if (a === 'regra') { S.cfg.regraFrequencia = el.dataset.v; await persist(); return render(); }
    if (a === 'dia') { S.dia = Number(el.dataset.i); return render(); }
    if (a === 'serie') { S.serie = el.dataset.v; return render(); }
    if (a === 'sim') {
      const d = el.dataset.dia;
      S.sim[d] = Math.max(0, (S.sim[d] || 0) + Number(el.dataset.d));
      return render();
    }
    if (a === 'simreset') { S.sim = {}; return render(); }
    if (a === 'abrir-diario') { S.tab = 'diario'; S.diarioSel = el.dataset.k; S.diarioFiltro = 'todas'; render(); window.scrollTo(0, 0); return; }
    if (a === 'fechar-diario') { S.diarioSel = null; render(); window.scrollTo(0, 0); return; }
    if (a === 'tab') { S.tab = el.dataset.v; render(); window.scrollTo(0, 0); return; }
    if (a === 'ir-diario') { S.tab = 'diario'; S.diarioSel = null; render(); window.scrollTo(0, 0); return; }
    if (a === 'diario-filtro') { S.diarioFiltro = el.dataset.v; return render(); }
    if (a === 'tema' || a === 'alternar-tema') {
      S.cfg.tema = a === 'tema' ? el.dataset.v : (S.cfg.tema === 'claro' ? 'escuro' : 'claro');
      aplicarTema(); await persist(); return render();
    }
    if (a === 'wipe') {
      if (!confirm('Apagar todos os dados salvos neste aparelho?')) return;
      S.data = null; S.log = []; await persist(); toast('Dados apagados'); return render();
    }
  });

  $('#btnSync').addEventListener('click', () => {
    if (!bridge.http) return toast('Use o app de Windows ou Android para entrar no NSA.');
    if (S.session === 'unknown' && !S.cfg.jaEntrou) return login();
    sync({ manual: true });
  });

  document.addEventListener('change', async (e) => {
    const el = e.target;
    const k = el.dataset.cfg;
    if (!k) return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.dataset.num) v = Number(v);
    if (k === 'origin') {
      v = String(v).trim().replace(/\/+$/, '') || DEFAULT_CFG.origin;
      let ok = false;
      try { const u = new URL(v); ok = u.protocol === 'https:' && /(^|\.)nsaetec\.com\.br$/i.test(u.hostname); } catch (err) { ok = false; }
      if (!ok) { toast('Use um endereço do NSA, como https://nsaetec.com.br'); el.value = S.cfg.origin; return; }
    }
    S.cfg[k] = v;
    if (k === 'intervalo') schedule();
    if (k === 'autostart' && bridge.setAutostart) bridge.setAutostart(!!v);
    await persist();
    render();
  });

  /* ---------------- início ---------------- */
  (async function init() {
    try {
      const [data, cfg, log] = await Promise.all([bridge.storage.get('nsa:data'), bridge.storage.get('nsa:cfg'), bridge.storage.get('nsa:log')]);
      if (data) S.data = data;
      if (cfg) S.cfg = { ...DEFAULT_CFG, ...cfg };
      if (Array.isArray(log)) S.log = log;
    } catch (e) { /* começa vazio */ }
    if (window.__NSA_DEMO__ && !S.data) S.data = window.__NSA_DEMO__; // usado só na prévia
    if (bridge.platform === 'electron' && bridge.os === 'win32') document.documentElement.classList.add('janela-win');
    aplicarTema();
    render();
    schedule();
    setInterval(renderChrome, 60000); // atualiza o "há X min"
    if (bridge.onSyncNow) bridge.onSyncNow(() => sync({ manual: false, force: true }));
    if (bridge.onDadosExtensao) bridge.onDadosExtensao((p) => receberExtensao(p));
    if (bridge.onResume) bridge.onResume(() => {
      if (!S.data || Date.now() - (S.data.syncedAt || 0) > 10 * 60000) sync({ force: true });
    });
    // Ao abrir: tenta usar a sessão que ficou salva (cookies) sem pedir login
    if (bridge.http && S.cfg.jaEntrou) sync({ force: true });
  })();
})();
