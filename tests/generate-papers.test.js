import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fingerprint, parseSeed } from '../server/papers.js';
import { tempDir } from './helpers.js';

const SCRIPT = path.join(import.meta.dirname, '..', 'scripts', 'generate-papers.mjs');
const run = (...args) => execFileSync(process.execPath, [SCRIPT, '--no-pdf', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('generate-papers : produit une liste valide, des feuilles de 80 tickets et une liste maître', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  const log = run('--out', out, '--url', 'https://chasse.exemple.fr/', '--sans-qr');

  const seed = fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8');
  const papers = parseSeed(seed); // valide : 80 papiers, répartition exacte, codes uniques
  assert.equal(papers.length, 80);
  assert.ok(log.includes(`empreinte ${fingerprint(papers)}`));

  const withLegend = fs.readFileSync(path.join(out, 'tickets-classique-avec-legende.html'), 'utf8');
  const without = fs.readFileSync(path.join(out, 'tickets-classique-sans-legende.html'), 'utf8');
  assert.equal((withLegend.match(/class="slip"/g) ?? []).length, 80);
  assert.equal((without.match(/class="slip"/g) ?? []).length, 80);
  assert.ok(withLegend.includes('Montsouris · Facile') && withLegend.includes('Montrouge · Difficile'));
  assert.ok(!/Facile|Interm|Difficile/.test(without.replace(/<style>[\s\S]*?<\/style>/, '')), 'aucune légende de niveau sur la version sans légende');
  assert.ok(withLegend.includes('chasse.exemple.fr') && !withLegend.includes('https://'), 'adresse nettoyée (sans https:// ni / final)');
  assert.ok(withLegend.includes(fingerprint(papers)), "l'empreinte est imprimée sur la feuille");
  for (const p of papers) assert.ok(withLegend.includes(`${p.code.slice(0, 4)}-${p.code.slice(4)}`), `ticket manquant : ${p.code}`);

  for (const design of ['classique', 'sticker', 'tresor', 'ticket-or', 'cadeau']) {
    for (const variant of ['avec', 'sans']) {
      const html = fs.readFileSync(path.join(out, `tickets-${design}-${variant}-legende.html`), 'utf8');
      assert.equal((html.match(/class="slip"/g) ?? []).length, 80, `${design} ${variant} légende : 80 tickets`);
      for (const p of papers) assert.ok(html.includes(`${p.code.slice(0, 4)}-${p.code.slice(4)}`), `${design} : ticket manquant`);
      if (variant === 'sans') assert.ok(!/Facile|Interm|Difficile/.test(html.replace(/<style>[\s\S]*?<\/style>/, '')), `${design} : aucune légende`);
    }
  }
  const preview = fs.readFileSync(path.join(out, 'apercu-designs.html'), 'utf8');
  for (const p of papers) assert.ok(!preview.includes(p.code.slice(0, 4) + '-' + p.code.slice(4)), "l'aperçu n'utilise que des codes fictifs");

  const csv = fs.readFileSync(path.join(out, 'liste-maitre.csv'), 'utf8').trim().split('\r\n');
  assert.equal(csv.length, 81, 'en-tête + 80 papiers');
  assert.match(csv[0], /emplacement/);
});

test('generate-papers : les fichiers ne sont lisibles que par leur propriétaire, et la console ne montre aucun code', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  const log = run('--out', out);
  for (const f of fs.readdirSync(out)) assert.equal(fs.statSync(path.join(out, f)).mode & 0o077, 0, `${f} ne doit pas être lisible par les autres`);
  const papers = parseSeed(fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8'));
  for (const p of papers) assert.ok(!log.includes(p.code), 'un code a fuité dans la sortie console');
});

test('generate-papers --seed : refaire les feuilles ne change PAS les codes (même empreinte)', () => {
  const dir = tempDir('cfa-gen-');
  const first = path.join(dir, 'a');
  const second = path.join(dir, 'b');
  run('--out', first);
  run('--out', second, '--seed', path.join(first, 'papiers-seed.txt'), '--url', 'nouvelle-adresse.fr', '--sans-qr');
  const seedA = fs.readFileSync(path.join(first, 'papiers-seed.txt'), 'utf8');
  const seedB = fs.readFileSync(path.join(second, 'papiers-seed.txt'), 'utf8');
  assert.equal(fingerprint(parseSeed(seedA)), fingerprint(parseSeed(seedB)));
  assert.ok(fs.readFileSync(path.join(second, 'tickets-classique-avec-legende.html'), 'utf8').includes('nouvelle-adresse.fr'));
});

test('generate-papers --design : un seul design, et un design inconnu est refusé', () => {
  const dir = tempDir('cfa-gen-');
  run('--out', path.join(dir, 'a'), '--design', 'sticker');
  const files = fs.readdirSync(path.join(dir, 'a'));
  assert.ok(files.includes('tickets-sticker-avec-legende.html') && files.includes('tickets-sticker-sans-legende.html'));
  assert.ok(!files.some((f) => f.startsWith('tickets-classique')));
  assert.throws(() => run('--out', path.join(dir, 'b'), '--design', 'licorne'), (err) => /Design inconnu/.test(String(err.stderr)));
});

test('generate-papers : design « cadeau », une couleur par nombre de points', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  run('--out', out, '--design', 'cadeau');
  const html = fs.readFileSync(path.join(out, 'tickets-cadeau-sans-legende.html'), 'utf8');
  const lids = [...html.matchAll(/class="cadeau" style="--box:[^;]+;--lid:(#[0-9a-f]+);[^"]*"[\s\S]*?<strong>(\d+)<\/strong>/g)];
  assert.equal(lids.length, 80);
  const colorOf = new Map();
  for (const [, lid, pts] of lids) {
    if (colorOf.has(pts)) assert.equal(colorOf.get(pts), lid, `${pts} pts : toujours la même couleur`);
    colorOf.set(pts, lid);
  }
  assert.equal(colorOf.size, 8, '8 valeurs de points');
  assert.equal(new Set(colorOf.values()).size, 8, '8 couleurs différentes');
});

test('generate-papers --format a3 : feuilles A3, tickets agrandis, mêmes codes', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  run('--out', out, '--design', 'cadeau', '--format', 'a3');
  const html = fs.readFileSync(path.join(out, 'tickets-cadeau-sans-legende-a3.html'), 'utf8');
  assert.match(html, /@page \{ size: A3/);
  assert.equal((html.match(/class="slip"/g) ?? []).length, 80);
  for (const p of parseSeed(fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8'))) assert.ok(html.includes(`${p.code.slice(0, 4)}-${p.code.slice(4)}`));
  assert.throws(() => run('--out', out, '--format', 'a5'), (err) => /--format doit être a4 ou a3/.test(String(err.stderr)));
});

test('generate-papers : une nouvelle génération efface les anciennes feuilles (codes périmés)', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  run('--out', out);
  run('--out', out, '--design', 'sticker');
  const files = fs.readdirSync(out);
  assert.ok(!files.some((f) => /^tickets-(classique|tresor|ticket-or)-/.test(f)), 'aucune feuille périmée ne reste');
  const papers = parseSeed(fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8'));
  const html = fs.readFileSync(path.join(out, 'tickets-sticker-sans-legende.html'), 'utf8');
  for (const p of papers) assert.ok(html.includes(`${p.code.slice(0, 4)}-${p.code.slice(4)}`));
});

test('generate-papers : le numéro du ticket d’or ne trahit ni l’école ni le niveau', () => {
  const out = path.join(tempDir('cfa-gen-'), 'papiers');
  run('--out', out, '--design', 'ticket-or');
  const papers = parseSeed(fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8'));
  const html = fs.readFileSync(path.join(out, 'tickets-ticket-or-sans-legende.html'), 'utf8');
  const sorted = papers.map((p) => p.code).sort();
  for (const p of papers) {
    const serial = String(sorted.indexOf(p.code) + 1).padStart(2, '0');
    const at = html.indexOf(`${p.code.slice(0, 4)}-${p.code.slice(4)}`);
    assert.ok(html.slice(at, html.indexOf('class="slip"', at)).includes(`N° ${serial}/80`), 'numéro = rang alphabétique du code (aléatoire)');
  }
});

test('generate-papers : deux générations donnent des codes différents ; un fichier invalide est refusé clairement', () => {
  const dir = tempDir('cfa-gen-');
  run('--out', path.join(dir, 'a'));
  run('--out', path.join(dir, 'b'));
  assert.notEqual(fs.readFileSync(path.join(dir, 'a', 'papiers-seed.txt'), 'utf8'), fs.readFileSync(path.join(dir, 'b', 'papiers-seed.txt'), 'utf8'));

  fs.writeFileSync(path.join(dir, 'mauvais.txt'), 'montsouris:facile:10:K7Q2M9XP');
  assert.throws(() => run('--out', path.join(dir, 'c'), '--seed', path.join(dir, 'mauvais.txt')), (err) => {
    assert.match(String(err.stderr), /1 papiers au lieu de 80/);
    return true;
  });
});
