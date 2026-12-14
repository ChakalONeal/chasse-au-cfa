import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { openDb } from '../server/db.js';
import { seedCodes } from '../server/papers.js';
import { tempDir } from './helpers.js';

// Le vérificateur du jour J doit dire « tout est prêt » quand c'est vrai… et surtout crier quand ça ne l'est pas.
const ROOT = path.join(import.meta.dirname, '..');
const T = { timeout: 120_000 };

function setup() {
  const dir = tempDir('cfa-verif-');
  const papiers = path.join(dir, 'papiers');
  const gen = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'generate-papers.mjs'), '--out', papiers, '--design', 'cadeau', '--no-pdf'], { encoding: 'utf8' });
  assert.equal(gen.status, 0, gen.stderr);
  return { dir, papiers, data: path.join(dir, 'data'), rapport: path.join(dir, 'rapport.txt') };
}
const verify = ({ papiers, data, rapport }) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'verifier.mjs'), '--papiers', papiers, '--data', data, '--rapport', rapport, '--sans-navigateur', '--sans-internet'], { encoding: 'utf8', timeout: 110_000 });
  return { status: r.status, out: fs.readFileSync(rapport, 'utf8') };
};

test('vérificateur : de vrais tickets intacts → aucun problème, répétition complète réussie', T, () => {
  const env = setup();
  const { status, out } = verify(env);
  assert.equal(status, 0, out);
  assert.doesNotMatch(out, /^\s+✗ /m, 'aucune ligne en échec');
  assert.match(out, /80 tickets = papiers-seed\.txt, bons points, 80 QR codes corrects/);
  assert.match(out, /Les 80 codes acceptés, chacun par UN seul élève/);
  assert.match(out, /Redémarrage du serveur : classement identique/);
});

test('vérificateur : une feuille de tickets modifiée (code, points ou QR) est signalée « NE PAS imprimer »', T, () => {
  const env = setup();
  const file = path.join(env.papiers, 'tickets-cadeau-sans-legende.html');
  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/(class="code">)[A-Z0-9]{4}-/, '$1ZZZZ-'); // un code faux
  html = html.replace(/(<path d="M)\d+/, '$1' + '7'); // un QR abîmé
  fs.writeFileSync(file, html);
  const { status, out } = verify(env);
  assert.equal(status, 1);
  assert.match(out, /✗ tickets-cadeau-sans-legende\.html : \d+ problème/);
  assert.match(out, /NE PAS imprimer/);
  assert.match(out, /✔ tickets-cadeau-avec-legende\.html/, 'la feuille intacte reste validée');
});

test('vérificateur : une vraie base remplie avec d’autres codes (essai oublié) est signalée', T, () => {
  const env = setup();
  const db = openDb(path.join(env.data, 'chasse.db'));
  seedCodes(db); // codes au hasard : pas ceux des tickets
  db.close();
  const { status, out } = verify(env);
  assert.equal(status, 1);
  assert.match(out, /La base contient D'AUTRES codes/);
});
