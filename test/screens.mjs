// Abre a interface com os dados das páginas salvas e tira prints (desktop e celular).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const out = process.argv[2] || path.join(dir, 'shots');
fs.mkdirSync(out, { recursive: true });
const read = (p) => fs.readFileSync(path.join(dir, p), 'utf8');

const browser = await chromium.launch();
const p0 = await browser.newPage();
await p0.setContent('<html></html>');
for (const f of ['parser.js', 'calc.js', 'nsa-client.js']) await p0.addScriptTag({ path: path.join(root, 'www/js', f) });
const data = await p0.evaluate(({ b, f, h }) => {
  const C = window.NSAClient;
  return { boletim: C.importHtml(b).dados, faltas: C.importHtml(f).dados, horario: C.importHtml(h).dados };
}, { b: read('fixtures/boletim.html'), f: read('fixtures/faltas.html'), h: read('fixtures/horario.html') });
data.syncedAt = Date.now() - 12 * 60000;
const s3 = JSON.parse(JSON.stringify(data.boletim));
s3.modulo = '3 SERIE';
s3.componentes.forEach((c) => { c.sinteses = [null, null, null, null]; c.final = null; c.aulas = null; c.faltas = null; c.freq = null; });
data.boletins = { '2 SERIE': data.boletim, '3 SERIE': s3 };
fs.writeFileSync(path.join(out, 'demo-data.json'), JSON.stringify(data));

const errors = [];
async function shoot(name, viewport, tab, extra) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(name + ': ' + m.text()); });
  await page.addInitScript((d) => { window.__NSA_DEMO__ = d; }, data);
  await page.goto('file://' + path.join(root, 'www/index.html'));
  await page.waitForTimeout(300);
  if (tab) await page.click(`#tabs button[data-tab="${tab}"]`);
  if (extra) await extra(page);
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
  await ctx.close();
}

const desk = { width: 1280, height: 860 };
const mob = { width: 390, height: 844 };
await shoot('1-inicio', desk, 'inicio');
await shoot('2-mencoes', desk, 'mencoes');
await shoot('3-faltas', desk, 'faltas', async (p) => {
  await p.click('[data-action="sim"][data-dia="3"][data-d="1"]');
  await p.click('[data-action="sim"][data-dia="5"][data-d="1"]');
  await p.click('[data-action="sim"][data-dia="5"][data-d="1"]');
});
await shoot('4-horario', desk, 'horario');
await shoot('2b-terceira', desk, 'mencoes', async (p) => { await p.click('[data-action="serie"][data-v="3 SERIE"]'); });
await shoot('5-ajustes', desk, 'ajustes');
await shoot('m1-inicio', mob, 'inicio');
await shoot('m2-faltas', mob, 'faltas');
await shoot('m3-horario', mob, 'horario');
await shoot('m4-mencoes', mob, 'mencoes');
// tela vazia (primeiro uso)
{
  const ctx = await browser.newContext({ viewport: desk });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('vazio: ' + e.message));
  await page.goto('file://' + path.join(root, 'www/index.html'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, '0-vazio.png') });
  await ctx.close();
}
await browser.close();
console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'sem erros de JS');
