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
  const log = run('--out', out, '--url', 'https://chasse.exemple.fr/');

  const seed = fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8');
  const papers = parseSeed(seed); // valide : 80 papiers, répartition exacte, codes uniques
  assert.equal(papers.length, 80);
  assert.ok(log.includes(`empreinte ${fingerprint(papers)}`));

  const withLegend = fs.readFileSync(path.join(out, 'tickets-avec-legende.html'), 'utf8');
  const without = fs.readFileSync(path.join(out, 'tickets-sans-legende.html'), 'utf8');
  assert.equal((withLegend.match(/class="slip"/g) ?? []).length, 80);
  assert.equal((without.match(/class="slip"/g) ?? []).length, 80);
  assert.ok(withLegend.includes('Montsouris · Facile') && withLegend.includes('Montrouge · Difficile'));
  assert.ok(!/Facile|Interm|Difficile/.test(without.replace(/<style>[\s\S]*?<\/style>/, '')), 'aucune légende de niveau sur la version sans légende');
  assert.ok(withLegend.includes('chasse.exemple.fr') && !withLegend.includes('https://'), 'adresse nettoyée (sans https:// ni / final)');
  assert.ok(withLegend.includes(fingerprint(papers)), "l'empreinte est imprimée sur la feuille");
  for (const p of papers) assert.ok(withLegend.includes(`${p.code.slice(0, 4)}-${p.code.slice(4)}`), `ticket manquant : ${p.code}`);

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
  run('--out', second, '--seed', path.join(first, 'papiers-seed.txt'), '--url', 'nouvelle-adresse.fr');
  const seedA = fs.readFileSync(path.join(first, 'papiers-seed.txt'), 'utf8');
  const seedB = fs.readFileSync(path.join(second, 'papiers-seed.txt'), 'utf8');
  assert.equal(fingerprint(parseSeed(seedA)), fingerprint(parseSeed(seedB)));
  assert.ok(fs.readFileSync(path.join(second, 'tickets-avec-legende.html'), 'utf8').includes('nouvelle-adresse.fr'));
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
