// Génère les tickets de la chasse À L'AVANCE : codes, feuilles à imprimer (PDF), liste maître.
//
//   node scripts/generate-papers.mjs --out ./papiers [--url chasse.exemple.fr] [--seed fichier.txt] [--no-pdf]
//
// Produit dans le dossier --out :
//   papiers-seed.txt                    UNE ligne à coller dans la variable PAPERS_SEED de l'hébergeur
//   tickets-avec-legende.pdf / .html    80 tickets, 21 par A4 (4 feuilles), avec « école · niveau » sur chaque ticket
//   tickets-sans-legende.pdf / .html    les mêmes sans la légende (les élèves ne voient pas le niveau sur le papier)
//   liste-maitre.csv                    les 80 papiers (code, école, niveau, points) + une colonne « emplacement » à remplir
//
// ⚠️ Ces fichiers contiennent les VRAIS codes : ne les commitez jamais (le dossier « papiers/ » est ignoré par git).
// Pour refaire les feuilles avec une autre adresse SANS changer les codes : --seed papiers-seed.txt --url nouvelle-adresse
import fs from 'node:fs';
import path from 'node:path';
import { LEVELS, SCHOOLS, levelInfo, schoolInfo } from '../server/config.js';
import { formatCode } from '../server/codes.js';
import { PapersError, fingerprint, formatSeed, generatePapers, parseSeed } from '../server/papers.js';

/* ---------- arguments ---------- */
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);

if (flag('help') || flag('h')) {
  console.log('Usage : node scripts/generate-papers.mjs --out <dossier> [--url <adresse>] [--seed <fichier>] [--no-pdf]');
  process.exit(0);
}

const outDir = path.resolve(opt('out') ?? 'papiers');
const url = (opt('url') ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const root = path.join(import.meta.dirname, '..');

let papers;
const seedFile = opt('seed');
try {
  papers = seedFile ? parseSeed(fs.readFileSync(seedFile, 'utf8')) : generatePapers();
} catch (err) {
  if (err instanceof PapersError || err.code === 'ENOENT') {
    console.error(`✗ ${err.message}`);
    process.exit(1);
  }
  throw err;
}
const fp = fingerprint(papers);

/* ---------- mise en page ---------- */
const levelOrder = new Map(LEVELS.map((l) => [l.key, l.rank]));
const bySchool = SCHOOLS.map((school) => ({
  school,
  papers: papers
    .filter((p) => p.school === school.key)
    .sort((a, b) => levelOrder.get(a.level) - levelOrder.get(b.level) || a.points - b.points || a.code.localeCompare(b.code)),
}));

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const font = fs.readFileSync(path.join(root, 'public/fonts/bricolage-grotesque.woff2')).toString('base64');

const CSS = `
@font-face { font-family: 'Bricolage Grotesque'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 200 800; }
@page { size: A4; margin: 9mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #000; font-family: 'Bricolage Grotesque', system-ui, sans-serif; }
.block { break-after: page; }
.block:last-child { break-after: auto; }
.meta { margin: 0 0 1.5mm; font-size: 7pt; color: #555; }
.sheet { display: grid; grid-template-columns: repeat(3, 63mm); justify-content: start; }
.slip { display: grid; grid-template-rows: auto 1fr auto; width: 63mm; height: 38mm; padding: 3mm 3.5mm 2.5mm; border: 0.3mm dashed #333; overflow: hidden; break-inside: avoid; }
.top { display: flex; align-items: center; justify-content: space-between; font-size: 8pt; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
.pts { padding: 0.6mm 2.6mm; border: 0.5mm solid #000; border-radius: 99mm; font-size: 12pt; letter-spacing: 0; }
.code { align-self: center; font-family: ui-monospace, 'DejaVu Sans Mono', Menlo, Consolas, monospace; font-size: 17pt; font-weight: 800; letter-spacing: 0.08em; text-align: center; }
.foot { display: grid; gap: 0.5mm; font-size: 6.5pt; font-weight: 600; color: #333; white-space: nowrap; }
.foot .legend { font-size: 7.5pt; font-weight: 800; color: #000; }
.foot b { color: #000; }
`;

function renderHtml({ legend }) {
  const how = url ? `<b>${escapeHtml(url)}</b>` : 'Tape ce code dans l’appli';
  const blocks = bySchool
    .map(({ school, papers: list }) => {
      const slips = list
        .map(
          (p) => `
    <div class="slip">
      <div class="top"><span>Chasse au CFA</span><span class="pts">${p.points} pts</span></div>
      <div class="code">${formatCode(p.code)}</div>
      <div class="foot">${legend ? `<span class="legend">${escapeHtml(schoolInfo(p.school).short)} · ${escapeHtml(levelInfo(p.level).label)}</span>` : ''}<span>${how}</span></div>
    </div>`,
        )
        .join('');
      return `<section class="block"><p class="meta">Chasse au CFA · ${escapeHtml(school.name)} · ${list.length} papiers · empreinte ${fp}</p><div class="sheet">${slips}</div></section>`;
    })
    .join('\n');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Chasse au CFA — tickets${legend ? ' (avec légende)' : ' (sans légende)'}</title><style>${CSS}</style></head><body>${blocks}</body></html>`;
}

function renderCsv() {
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['code', 'ecole', 'niveau', 'points', 'emplacement_de_la_cachette']];
  for (const { school, papers: list } of bySchool) {
    for (const p of list) lines.push([formatCode(p.code), school.name, levelInfo(p.level).label, p.points, '']);
  }
  return `﻿${lines.map((l) => l.map(cell).join(';')).join('\r\n')}\r\n`;
}

/* ---------- écriture ---------- */
fs.mkdirSync(outDir, { recursive: true });
const write = (name, content) => {
  const file = path.join(outDir, name);
  fs.writeFileSync(file, content, { mode: 0o600 });
  return file;
};

write('papiers-seed.txt', `${formatSeed(papers)}\n`);
write('liste-maitre.csv', renderCsv());
const htmlWith = write('tickets-avec-legende.html', renderHtml({ legend: true }));
const htmlWithout = write('tickets-sans-legende.html', renderHtml({ legend: false }));

const written = ['papiers-seed.txt', 'liste-maitre.csv', 'tickets-avec-legende.html', 'tickets-sans-legende.html'];

/* ---------- PDF (via le Chromium déjà présent ; sinon on s'en passe) ---------- */
async function makePdfs() {
  let chromium;
  try {
    ({ chromium } = await import('playwright-core'));
  } catch {
    return 'playwright-core non installé (npm install) : ouvrez les fichiers .html dans un navigateur et imprimez en PDF.';
  }
  const executablePath = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].find((p) => p && fs.existsSync(p));
  let browser;
  try {
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    for (const [html, name] of [[htmlWith, 'tickets-avec-legende.pdf'], [htmlWithout, 'tickets-sans-legende.pdf']]) {
      const page = await browser.newPage();
      await page.setContent(fs.readFileSync(html, 'utf8'), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.pdf({ path: path.join(outDir, name), format: 'A4', printBackground: true, preferCSSPageSize: true });
      fs.chmodSync(path.join(outDir, name), 0o600);
      written.push(name);
      await page.close();
    }
    return null;
  } catch (err) {
    return `PDF non généré (${err.message.split('\n')[0]}) : ouvrez les fichiers .html dans un navigateur et imprimez en PDF.`;
  } finally {
    await browser?.close();
  }
}
const pdfNote = flag('no-pdf') ? 'PDF ignoré (--no-pdf).' : await makePdfs();

/* ---------- compte rendu (jamais les codes eux-mêmes) ---------- */
console.log(`\n✓ ${papers.length} papiers ${seedFile ? 'relus depuis ' + path.basename(seedFile) : 'générés'} — empreinte ${fp}`);
console.log(`  Dossier : ${outDir}`);
for (const name of written) console.log(`   · ${name}`);
if (pdfNote) console.log(`\n⚠️ ${pdfNote}`);
console.log(`
Pour que le site utilise EXACTEMENT ces codes : copiez le contenu de papiers-seed.txt dans la variable d'environnement PAPERS_SEED
de l'hébergeur AVANT le premier démarrage. L'empreinte ${fp} doit ensuite s'afficher dans l'espace organisateur (onglet Aperçu).
⚠️ Ces fichiers contiennent les vrais codes : ne les partagez pas et ne les commitez pas.`);
