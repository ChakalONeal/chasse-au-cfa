// Génère les tickets de la chasse À L'AVANCE : codes, feuilles à imprimer (PDF), liste maître.
//
//   node scripts/generate-papers.mjs --out ./papiers [--url chasse.exemple.fr] [--seed fichier.txt] [--design sticker] [--sans-qr] [--format a3] [--no-pdf]
//
// Produit dans le dossier --out (un jeu de feuilles par design, TOUS avec les mêmes codes) :
//   papiers-seed.txt                              UNE ligne à coller dans la variable PAPERS_SEED de l'hébergeur
//   tickets-<design>-avec-legende.pdf / .html     80 tickets, 21 par A4 (4 feuilles), avec « école · niveau » sur chaque ticket
//   tickets-<design>-sans-legende.pdf / .html     les mêmes sans la légende (les élèves ne voient pas le niveau sur le papier)
//   apercu-designs.pdf / .html                    tous les designs côte à côte, avec des codes fictifs (sans risque à partager)
//   --format a3 : feuilles A3, tickets agrandis ×1,41 (89 × 54 mm, 21 par page) ; fichiers « …-a3.pdf ».
//   liste-maitre.csv                              les 80 papiers (code, école, niveau, points) + une colonne « emplacement » à remplir
//
// Designs (--design, plusieurs séparés par des virgules ; par défaut : tous) : classique, sticker, tresor, ticket-or, cadeau.
//
// QR code : chaque ticket porte un QR code « page relais + code » (RELAY dans server/config.js, ou --qr-base <adresse>).
// Pris en photo, il ouvre la chasse et valide le ticket ; le scanner de l'appli le lit aussi. --sans-qr : tickets sans QR.
//
// ⚠️ Ces fichiers contiennent les VRAIS codes : ne les commitez jamais (le dossier « papiers/ » est ignoré par git).
// Pour refaire les feuilles avec une autre adresse SANS changer les codes : --seed papiers-seed.txt --url nouvelle-adresse
import fs from 'node:fs';
import path from 'node:path';
import { LEVELS, RELAY, SCHOOLS, levelInfo, schoolInfo, ticketLink } from '../server/config.js';
import { formatCode } from '../server/codes.js';
import { PapersError, fingerprint, formatSeed, generatePapers, parseSeed } from '../server/papers.js';
import { BASE_CSS, DESIGNS, designByKey, qrSvg } from './ticket-designs.mjs';

/* ---------- arguments ---------- */
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name) => args.includes(`--${name}`);

if (flag('help') || flag('h')) {
  console.log('Usage : node scripts/generate-papers.mjs --out <dossier> [--url <adresse>] [--seed <fichier>] [--design <noms>] [--qr-base <adresse> | --sans-qr] [--format a4|a3] [--no-pdf]');
  console.log(`Designs : ${DESIGNS.map((d) => d.key).join(', ')} (par défaut : tous)`);
  process.exit(0);
}

const withQr = !flag('sans-qr');
// Format du papier. A3 = agrandissement exact du A4 (×√2) : mêmes feuilles, tickets 89 × 54 mm, QR ≈ 29 mm.
const FORMAT = (opt('format') ?? 'a4').toLowerCase();
if (!['a4', 'a3'].includes(FORMAT)) {
  console.error(`✗ --format doit être a4 ou a3 (reçu « ${opt('format')} »).`);
  process.exit(1);
}
const A3_CSS = FORMAT === 'a3' ? '@page { size: A3; margin: 9mm; } .sheet { zoom: 1.41421; }' : '';
const suffix = FORMAT === 'a3' ? '-a3' : '';
const qrBase = opt('qr-base') ?? RELAY.url;
if (withQr && !/^https:\/\/[^\s?#]+\/$/.test(qrBase)) {
  console.error(`✗ --qr-base doit être une adresse https qui se termine par « / » (reçu « ${qrBase} »).`);
  process.exit(1);
}

const designKeys = (opt('design') ?? 'all').split(',').map((s) => s.trim()).filter(Boolean);
const designs = designKeys.includes('all') ? DESIGNS : designKeys.map(designByKey);
if (designs.length === 0 || designs.some((d) => !d)) {
  console.error(`✗ Design inconnu : « ${opt('design')} ». Choix possibles : ${DESIGNS.map((d) => d.key).join(', ')}.`);
  process.exit(1);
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
// Police en versions FIXES (une par graisse, scripts/fonts/) et non la police « variable » de l'appli : dans un PDF,
// une police variable est enregistrée en « Type 3 », que beaucoup d'imprimantes pixelisent. Ici, du vrai vectoriel.
const FONT_CSS = [500, 600, 700, 800]
  .map((w) => {
    const data = fs.readFileSync(path.join(root, 'scripts', 'fonts', `bricolage-impression-${w}.woff2`)).toString('base64');
    return `@font-face { font-family: 'Bricolage Grotesque'; src: url(data:font/woff2;base64,${data}) format('woff2'); font-weight: ${w}; }`;
  })
  .join('\n');
const how = withQr ? 'Scanne le QR code !' : url ? `<b>${escapeHtml(url)}</b>` : 'Tape ce code dans l’appli';

const qrFor = (code) => (withQr ? qrSvg(ticketLink(code, qrBase)) : '');

const page = (title, design, body) =>
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${FONT_CSS}${BASE_CSS}${design.css}${A3_CSS}</style></head><body>${body}</body></html>`;

function renderHtml(design, { legend }) {
  const total = papers.length;
  // Numéro de série et couleur tirés du rang ALPHABÉTIQUE du code (codes aléatoires) : ils ne disent rien de l'école
  // ni du niveau. Les numéroter dans l'ordre des feuilles (triées par école puis niveau) trahirait la cachette.
  const rank = new Map([...papers].map((p) => p.code).sort().map((code, i) => [code, i]));
  const blocks = bySchool
    .map(({ school, papers: list }) => {
      const slips = list
        .map((p) => {
          const t = {
            code: formatCode(p.code),
            points: p.points,
            how,
            legend: legend ? `${schoolInfo(p.school).short} · ${levelInfo(p.level).label}` : '',
            qr: qrFor(p.code),
            index: rank.get(p.code),
            serial: rank.get(p.code) + 1,
            total,
          };
          return `\n    <div class="slip">${design.slip(t)}</div>`;
        })
        .join('');
      return `<section class="block"><p class="meta">Chasse au CFA · ${escapeHtml(school.name)} · ${list.length} papiers · design ${escapeHtml(design.name)} · empreinte ${fp}</p><div class="sheet">${slips}</div></section>`;
    })
    .join('\n');
  return page(`Chasse au CFA — tickets ${design.name}${legend ? ' (avec légende)' : ' (sans légende)'}`, design, blocks);
}

/** Planche d'aperçu des designs avec des codes FICTIFS : peut être montrée sans risque. */
function renderPreview() {
  const samples = [
    { code: 'EXEM-PLE2', points: 10, legend: 'Montsouris · Facile' },
    { code: 'TEST-4CFA', points: 45, legend: 'Montrouge · Difficile' },
    { code: 'DEMO-7XYZ', points: 85, legend: '' },
  ];
  const css = DESIGNS.map((d) => d.css).join('');
  const rows = DESIGNS.map((d) => {
    // Le design « cadeau » change de couleur avec les points : on montre ses 8 couleurs.
    const list = d.key === 'cadeau' ? [10, 15, 20, 30, 45, 55, 60, 85].map((points, i) => ({ ...samples[i % samples.length], points })) : samples;
    const slips = list
      .map((s, index) => `<div class="slip">${d.slip({ ...s, how, qr: withQr ? qrSvg(ticketLink(s.code.replace('-', ''), qrBase)) : '', index, serial: index + 1, total: papers.length })}</div>`)
      .join('');
    return `<section class="row"><h2>${escapeHtml(d.name)} <small>— ${escapeHtml(d.description)}</small></h2><div class="sheet">${slips}</div></section>`;
  }).join('');
  const extra = `.row { margin-bottom: 7mm; } h2 { margin: 0 0 2mm; font-size: 12pt; } h2 small { font-weight: 500; font-size: 8.5pt; color: #555; }
h1 { font-size: 16pt; margin: 0 0 1mm; } .intro { margin: 0 0 6mm; font-size: 9pt; color: #555; }`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Chasse au CFA — aperçu des designs</title><style>${FONT_CSS}${BASE_CSS}${css}${extra}</style></head><body>
<h1>Chasse au CFA — ${DESIGNS.length} designs de tickets</h1><p class="intro">Codes fictifs (exemples). Taille réelle : 63 × 38 mm, 21 tickets par A4.</p>${rows}</body></html>`;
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
// Supprime les feuilles d'une génération précédente : elles pourraient porter d'AUTRES codes que le nouveau papiers-seed.txt
// (ex. --design sticker après une génération complète, ou --no-pdf qui laisserait d'anciens PDF).
for (const name of fs.readdirSync(outDir)) {
  if (/^(tickets-.+|apercu-designs)\.(html|pdf)$/.test(name)) fs.rmSync(path.join(outDir, name));
}
const write = (name, content) => {
  const file = path.join(outDir, name);
  fs.writeFileSync(file, content, { mode: 0o600 });
  return file;
};

write('papiers-seed.txt', `${formatSeed(papers)}\n`);
write('liste-maitre.csv', renderCsv());
const written = ['papiers-seed.txt', 'liste-maitre.csv'];
const sheets = []; // [fichier html, nom du pdf]
for (const design of designs) {
  for (const legend of [true, false]) {
    const base = `tickets-${design.key}-${legend ? 'avec' : 'sans'}-legende${suffix}`;
    sheets.push([write(`${base}.html`, renderHtml(design, { legend })), `${base}.pdf`]);
    written.push(`${base}.html`);
  }
}
sheets.push([write('apercu-designs.html', renderPreview()), 'apercu-designs.pdf']);
written.push('apercu-designs.html');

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
    for (const [html, name] of sheets) {
      const page = await browser.newPage();
      await page.setContent(fs.readFileSync(html, 'utf8'), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.pdf({ path: path.join(outDir, name), format: FORMAT === 'a3' ? 'A3' : 'A4', printBackground: true, preferCSSPageSize: true });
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
console.log(withQr ? `  QR codes : ${qrBase}?c=… (page relais : voir docs/LISEZMOI.md)` : '  Sans QR code (--sans-qr).');
for (const name of written) console.log(`   · ${name}`);
if (pdfNote) console.log(`\n⚠️ ${pdfNote}`);
console.log(`
Pour que le site utilise EXACTEMENT ces codes : copiez le contenu de papiers-seed.txt dans la variable d'environnement PAPERS_SEED
de l'hébergeur AVANT le premier démarrage. L'empreinte ${fp} doit ensuite s'afficher dans l'espace organisateur (onglet Aperçu).
⚠️ Ces fichiers contiennent les vrais codes : ne les partagez pas et ne les commitez pas.`);
