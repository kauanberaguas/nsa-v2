/*
 * calc.js — cálculos de média (menções) e de faltas. Exposto como window.NSACalc.
 *
 * Regra de média (informada pelo aluno):
 *   I = 1, R = 2, B = 3, MB = 4; média final = soma dos 4 bimestres / 4.
 *   A "média mínima" para passar fica nas configurações (padrão 2,0 = R).
 */
(function (root) {
  'use strict';

  const VALOR = { I: 1, R: 2, B: 3, MB: 4 };
  const NOME = { 1: 'I', 2: 'R', 3: 'B', 4: 'MB' };
  const NAO_CONTA = new Set(['NA', 'AE']); // não avaliado / aproveitamento de estudos

  const DEFAULTS = {
    mediaMinima: 2.0,        // média >= isto = aprovado
    regraFrequencia: 'componente', // 'componente' | 'total'
    bimestres: 4,
  };

  function valor(m) {
    return m && Object.prototype.hasOwnProperty.call(VALOR, m) ? VALOR[m] : null;
  }

  /** Converte média numérica para a menção mais próxima (arredondando .5 para cima) */
  function mencaoDaMedia(media) {
    if (media == null) return null;
    const r = Math.min(4, Math.max(1, Math.floor(media + 0.5)));
    return NOME[r];
  }

  /**
   * Situação de um componente do boletim.
   * Retorna { media, parcial, faltam, status, precisa, cenarios, ... }
   *   status: 'aprovado' | 'reprovado' | 'garantido' | 'precisa' | 'impossivel' | 'sem-dados' | 'dispensado'
   */
  function situacaoMencoes(comp, cfg) {
    cfg = { ...DEFAULTS, ...(cfg || {}) };
    const T = Number(cfg.mediaMinima);
    const sint = (comp.sinteses || []).slice(0, cfg.bimestres);
    while (sint.length < cfg.bimestres) sint.push(null);

    if (sint.every((m) => m === 'AE')) return { status: 'dispensado', media: null, parcial: null };

    const contados = sint.filter((m) => !NAO_CONTA.has(m)); // posições que entram na média
    const N = contados.length;
    const lancadas = contados.map(valor).filter((v) => v != null);
    const soma = lancadas.reduce((a, b) => a + b, 0);
    const faltam = N - lancadas.length;
    const parcial = lancadas.length ? soma / lancadas.length : null;

    const base = { soma, lancadas: lancadas.length, faltam, parcial, minima: T, N };

    if (N === 0) return { ...base, status: 'sem-dados', media: null };

    if (faltam === 0) {
      const media = soma / N;
      return { ...base, media, mencaoEstimada: mencaoDaMedia(media), status: media + 1e-9 >= T ? 'aprovado' : 'reprovado' };
    }

    if (lancadas.length === 0) return { ...base, status: 'sem-dados', media: null };

    const precisaSoma = T * N - soma;          // quanto ainda precisa somar
    const precisaMedia = precisaSoma / faltam; // média necessária nos bimestres que faltam

    // Cenários para o próximo bimestre quando só falta 1
    let cenarios = null;
    if (faltam === 1) {
      cenarios = [1, 2, 3, 4].map((v) => {
        const media = (soma + v) / N;
        return { mencao: NOME[v], media, passa: media + 1e-9 >= T };
      });
    }

    if (precisaMedia <= 1 + 1e-9) {
      return { ...base, status: 'garantido', precisaMedia, cenarios, media: null };
    }
    if (precisaMedia > 4 + 1e-9) {
      return { ...base, status: 'impossivel', precisaMedia, cenarios, media: null };
    }
    const minimo = [1, 2, 3, 4].find((v) => v + 1e-9 >= precisaMedia);
    return { ...base, status: 'precisa', precisaMedia, precisaMencao: NOME[minimo], cenarios, media: null };
  }

  /* ------------------------------------------------------------------ */
  /*                               FALTAS                               */
  /* ------------------------------------------------------------------ */

  /** Situação de faltas por componente (página "Aulas e Faltas") */
  function situacaoFaltas(comp) {
    const restantes = comp.permitidas != null && comp.faltas != null ? comp.permitidas - comp.faltas : null;
    const aulasRestantes = comp.ch != null && comp.aulasDadas != null ? Math.max(0, comp.ch - comp.aulasDadas) : null;
    let status = 'ok';
    if (restantes != null) {
      if (restantes < 0) status = 'estourou';
      else if (comp.permitidas > 0 && restantes <= Math.max(2, comp.permitidas * 0.2)) status = 'atencao';
    }
    const encerrado = aulasRestantes === 0;
    return { restantes, aulasRestantes, status, encerrado };
  }

  /**
   * Quantas aulas de cada componente existem em cada dia da semana.
   * Retorna Map diaSemana(1=seg..5=sex) -> Map key -> {nome, aulas}
   */
  function aulasPorDia(horario) {
    const mapa = new Map();
    if (!horario || !horario.dias) return mapa;
    horario.dias.forEach((dia, col) => {
      const m = new Map();
      for (const linha of horario.aulas || []) {
        const comps = linha.porDia[col] || [];
        for (const c of comps) {
          const cur = m.get(c.key) || { nome: c.nome, key: c.key, aulas: 0 };
          cur.aulas += 1;
          m.set(c.key, cur);
        }
      }
      mapa.set(dia.diaSemana ?? col + 1, { nome: dia.nome, mapa: m });
    });
    return mapa;
  }

  /**
   * Para cada dia da semana: quantas vezes ainda dá para faltar o dia inteiro.
   */
  function faltasPorDia(faltas, horario, cfg) {
    cfg = { ...DEFAULTS, ...(cfg || {}) };
    const porKey = new Map((faltas?.componentes || []).map((c) => [c.key, c]));
    const totais = faltas?.totais || {};
    const totalRestantes = totais.permitidas != null && totais.faltas != null ? totais.permitidas - totais.faltas : null;

    const resultado = [];
    for (const [diaSemana, { nome, mapa }] of aulasPorDia(horario)) {
      const comps = [];
      const semDados = [];
      for (const { key, nome: nomeComp, aulas } of mapa.values()) {
        const f = porKey.get(key);
        if (!f) { semDados.push(nomeComp); continue; }
        const s = situacaoFaltas(f);
        comps.push({
          key, nome: f.nome, aulasNoDia: aulas,
          restantes: s.restantes, aulasRestantes: s.aulasRestantes, encerrado: s.encerrado,
          podeFaltar: s.restantes == null ? null : Math.floor(Math.max(0, s.restantes) / aulas),
          todas: s.restantes != null && s.aulasRestantes != null && s.restantes >= s.aulasRestantes,
        });
      }

      const ativos = comps.filter((c) => !c.encerrado);
      const custoDia = ativos.reduce((a, c) => a + c.aulasNoDia, 0);

      // Regra por componente: limitado pelo componente mais apertado do dia
      let podeFaltar = null, limitante = null;
      for (const c of ativos) {
        if (c.podeFaltar == null) continue;
        if (podeFaltar == null || c.podeFaltar < podeFaltar) { podeFaltar = c.podeFaltar; limitante = c; }
      }
      const todas = ativos.length > 0 && ativos.every((c) => c.todas);
      const estourados = ativos.filter((c) => c.restantes != null && c.restantes < 0);

      // Regra pelo total da série
      const podeFaltarTotal = totalRestantes != null && custoDia > 0 ? Math.floor(Math.max(0, totalRestantes) / custoDia) : null;

      resultado.push({
        diaSemana, nome,
        semAulas: ativos.length === 0,
        custoDia,
        podeFaltar, limitante, todas, estourados,
        podeFaltarTotal,
        escolhido: cfg.regraFrequencia === 'total' ? podeFaltarTotal : podeFaltar,
        componentes: comps.sort((a, b) => (a.podeFaltar ?? 99) - (b.podeFaltar ?? 99)),
        semDados,
      });
    }
    return { dias: resultado.sort((a, b) => a.diaSemana - b.diaSemana), totalRestantes };
  }

  /**
   * Simulador: "e se eu faltar 2 quartas e 1 sexta?"
   * plano: { [diaSemana]: quantidade }
   */
  function simular(faltas, horario, plano) {
    const dias = aulasPorDia(horario);
    const extra = new Map();
    for (const [diaStr, qtd] of Object.entries(plano || {})) {
      const d = dias.get(Number(diaStr));
      if (!d || !qtd) continue;
      for (const { key, aulas } of d.mapa.values()) extra.set(key, (extra.get(key) || 0) + aulas * qtd);
    }
    const comps = (faltas?.componentes || []).map((c) => {
      const s = situacaoFaltas(c);
      // não dá para faltar mais aulas do que as que ainda vão acontecer
      const add = Math.min(extra.get(c.key) || 0, s.aulasRestantes ?? Infinity);
      const novas = (c.faltas || 0) + add;
      return {
        nome: c.nome, key: c.key, faltasAtuais: c.faltas, extra: add, faltasDepois: novas,
        permitidas: c.permitidas,
        freqTotalDepois: c.ch ? (1 - novas / c.ch) * 100 : null,
        estoura: c.permitidas != null && novas > c.permitidas,
      };
    });
    const totalExtra = comps.reduce((a, c) => a + c.extra, 0);
    const t = faltas?.totais || {};
    return {
      componentes: comps,
      totalDepois: t.faltas != null ? t.faltas + totalExtra : null,
      totalPermitidas: t.permitidas ?? null,
      freqTotalDepois: t.ch ? (1 - (t.faltas + totalExtra) / t.ch) * 100 : null,
    };
  }

  /* ------------------------------------------------------------------ */
  /*                    O que mudou desde a última vez                   */
  /* ------------------------------------------------------------------ */
  function diferencas(antigo, novo) {
    const mudou = [];
    if (!antigo || !novo) return mudou;
    const oldB = new Map((antigo.boletim?.componentes || []).map((c) => [c.key, c]));
    for (const c of novo.boletim?.componentes || []) {
      const o = oldB.get(c.key);
      c.sinteses.forEach((m, i) => {
        const antes = o ? o.sinteses[i] : null;
        if (m && m !== antes) mudou.push({ tipo: 'mencao', texto: `${titulo(c.nome)}: ${m} no ${i + 1}º bimestre` + (antes ? ` (antes ${antes})` : '') });
      });
      if (c.final && (!o || c.final !== o.final)) mudou.push({ tipo: 'mencao', texto: `${titulo(c.nome)}: menção final ${c.final}` });
    }
    const oldF = new Map((antigo.faltas?.componentes || []).map((c) => [c.key, c]));
    for (const c of novo.faltas?.componentes || []) {
      const o = oldF.get(c.key);
      if (o && c.faltas != null && o.faltas != null && c.faltas > o.faltas) {
        const n = c.faltas - o.faltas;
        mudou.push({ tipo: 'falta', texto: `${titulo(c.nome)}: +${n} falta${n > 1 ? 's' : ''} (agora ${c.faltas} de ${c.permitidas})` });
      }
    }
    return mudou;
  }

  /** "LÍNGUA PORTUGUESA" -> "Língua Portuguesa" */
  function titulo(s) {
    const minus = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o']);
    return String(s || '').toLowerCase().split(' ').map((w, i) => {
      if (/^(i|ii|iii|iv|v|vi)$/i.test(w)) return w.toUpperCase();
      if (i > 0 && minus.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  /**
   * Desempenho geral: média de todas as menções (I=1, R=2, B=3, MB=4) de todas as matérias,
   * por bimestre e por série, na ordem 1º bim 1ª série, 2º bim 1ª série, ... 4º bim da última.
   * Cada menção lançada pesa igual; menções como NA e AE ficam de fora.
   */
  function desempenho(boletins, cfg) {
    const nb = (cfg && cfg.bimestres) || DEFAULTS.bimestres;
    const media = (vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null);
    const series = Object.keys(boletins || {}).sort().map((modulo) => {
      const comps = (boletins[modulo] && boletins[modulo].componentes) || [];
      const bimestres = Array.from({ length: nb }, (_, i) => {
        const vals = comps.map((c) => valor(c.sinteses && c.sinteses[i])).filter((v) => v != null);
        const contagem = { MB: 0, B: 0, R: 0, I: 0 };
        vals.forEach((v) => { contagem[NOME[v]]++; });
        return { bimestre: i + 1, media: media(vals), n: vals.length, contagem };
      });
      const todas = comps.flatMap((c) => (c.sinteses || []).slice(0, nb).map(valor)).filter((v) => v != null);
      return { modulo, bimestres, media: media(todas), n: todas.length, completo: bimestres.every((b) => b.n > 0) };
    }).filter((s) => s.n > 0);

    const pontos = [];
    for (const s of series) {
      for (const b of s.bimestres) {
        if (b.media == null) continue;
        const ant = pontos[pontos.length - 1];
        const p = { modulo: s.modulo, bimestre: b.bimestre, media: b.media, delta: ant ? b.media - ant.media : null };
        pontos.push(p);
        b.delta = p.delta;
      }
    }
    series.forEach((s, i) => { s.delta = i > 0 ? s.media - series[i - 1].media : null; });
    const ord = pontos.slice().sort((a, b) => b.media - a.media);
    return { series, pontos, melhor: ord[0] || null, pior: ord[ord.length - 1] || null };
  }

  const api = { VALOR, NOME, DEFAULTS, valor, mencaoDaMedia, situacaoMencoes, desempenho, situacaoFaltas, aulasPorDia, faltasPorDia, simular, diferencas, titulo };
  root.NSACalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
