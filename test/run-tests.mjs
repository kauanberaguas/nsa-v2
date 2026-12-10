// Testa parser.js e calc.js num Chromium real (DOMParser), usando as páginas salvas do NSA.
// Uso: node test/run-tests.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(dir, p), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
await page.addScriptTag({ content: read('../www/js/parser.js') });
await page.addScriptTag({ content: read('../www/js/calc.js') });

const result = await page.evaluate(({ b, f, h }) => {
  const P = window.NSAParser, C = window.NSACalc;
  const boletim = P.parseBoletim(b), faltas = P.parseFaltas(f), horario = P.parseHorario(h);
  return {
    logged: [P.isLoggedIn(b), P.isLoggedIn('<html><body>login</body></html>')],
    boletim, faltas, horario,
    mencoes: boletim.componentes.map((c) => ({ nome: c.nome, s: c.sinteses.join(','), sit: C.situacaoMencoes(c) })),
    dias: C.faltasPorDia(faltas, horario),
    sim: C.simular(faltas, horario, { 3: 1 }),
    postback: P.buildPostback(b, 'ctl00$ContentPlaceHolder1$gvMatriculas', 'exibir$0').toString().length,
    postbackHasVS: P.buildPostback(b, 'x', 'y').has('__VIEWSTATE'),
  };
}, { b: read('fixtures/boletim.html'), f: read('fixtures/faltas.html'), h: read('fixtures/horario.html') });

await browser.close();

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails++; };

console.log('Login');
ok(result.logged[0] === true && result.logged[1] === false, 'detecta página logada / não logada');

console.log('Boletim');
ok(result.boletim.aluno === 'Aluno Exemplo', 'nome do aluno');
ok(result.boletim.componentes.length === 15, '15 componentes (' + result.boletim.componentes.length + ')');
const lp = result.boletim.componentes[0];
ok(lp.nome === 'LÍNGUA PORTUGUESA' && lp.sinteses.join(',') === 'R,B,MB,', 'Português R,B,MB,- (' + lp.sinteses + ')');
ok(lp.ch === 80 && lp.aulas === 57 && lp.faltas === 8 && lp.freq === 85.96, 'CH/aulas/faltas/freq de Português');
ok(result.boletim.totais.permitidas === 211.5 && result.boletim.totais.freq === 83.33, 'totais do boletim');
ok(result.boletim.modulo === '2 SERIE', 'série selecionada');
ok(result.boletim.moduloAtual === '2 SERIE' && result.boletim.modulos.join(',') === '1 SERIE,2 SERIE,3 SERIE', 'série atual e lista de séries do combo');

console.log('Faltas');
ok(result.faltas.componentes.length === 15, '15 componentes');
const aps = result.faltas.componentes.find((c) => c.key === 'ANALISE E PROJETO DE SISTEMAS');
ok(aps && aps.faltas === 21 && aps.permitidas === 20 && aps.freqAtual === 73.75, 'APS 21 faltas / 20 permitidas / 73,75%');
ok(result.faltas.totais.ch === 1200 && result.faltas.totais.faltas === 229 && result.faltas.totais.permitidas === 300, 'totais de faltas');

console.log('Horário');
ok(result.horario.dias.length === 5 && result.horario.dias[2].diaSemana === 3, '5 dias, quarta = 3');
ok(result.horario.aulas.length === 6, '6 aulas por dia');
ok(result.horario.aulas[0].porDia[0][0].nome === 'Língua Inglesa' && result.horario.aulas[0].hora === '13h00', 'seg 1ª aula = Língua Inglesa 13h00');

console.log('Cálculo de média (I=1 R=2 B=3 MB=4, mínimo 2,0)');
for (const m of result.mencoes) {
  const s = m.sit;
  const extra = s.status === 'precisa' ? ` precisa ${s.precisaMencao}` : '';
  console.log(`       ${m.nome.padEnd(38)} ${m.s.padEnd(10)} soma=${s.soma} -> ${s.status}${extra}`);
}
const ds = result.mencoes.find((m) => m.nome === 'DESENVOLVIMENTO DE SISTEMAS').sit;
ok(ds.soma === 8 && ds.status === 'garantido', 'Desenv. Sistemas MB,B,I = 8 -> já garantido');

console.log('Faltas por dia da semana (regra por componente)');
for (const d of result.dias.dias) {
  console.log(`       ${d.nome.padEnd(14)} custo=${d.custoDia} aulas  pode faltar=${d.podeFaltar} (limite: ${d.limitante?.nome ?? '-'})  total=${d.podeFaltarTotal}  estourados=${d.estourados.map((e) => e.nome).join('; ') || '-'}  semDados=${d.semDados.join('; ') || '-'}`);
}
ok(result.dias.dias.every((d) => d.semDados.length === 0), 'todos os componentes do horário casam com a página de faltas');
const quarta = result.dias.dias.find((d) => d.diaSemana === 3);
ok(quarta && quarta.componentes.some((c) => c.key === 'ANALISE E PROJETO DE SISTEMAS' && c.encerrado), 'APS na quarta já tem todas as aulas dadas (encerrado)');
ok(result.dias.totalRestantes === 71, 'total restante = 300 - 229 = 71');

console.log('Simulador: faltar 1 quarta');
ok(result.sim.totalDepois > 229, 'total aumenta (' + result.sim.totalDepois + ')');

console.log('Postback');
ok(result.postback > 1000 && result.postbackHasVS, 'monta formulário com __VIEWSTATE');

console.log(fails ? `\n${fails} FALHA(S)` : '\nTudo certo.');
process.exit(fails ? 1 : 0);
