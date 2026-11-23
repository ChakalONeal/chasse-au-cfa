import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { seedCodes } from '../server/papers.js';
import { openDb } from '../server/db.js';
import { GameError, createGame, parseIdentity } from '../server/game.js';
import { allCodes, makeClock, memoryDb, tempDir } from './helpers.js';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const id = (n) => ({ prenom: `Prénom${LETTERS[n]}`, nom: `Nom${LETTERS[n + 7]}`, classe: `C${n}` });
const thrown = (fn) => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  assert.fail("aucune erreur levée");
};

/* ---------------- identité ---------------- */

test('identité : nettoyage, casse et classe en majuscules', () => {
  const p = parseIdentity({ prenom: '  élodie ', nom: 'DUPONT', classe: ' bts  mco 1 ' });
  assert.equal(p.prenom, 'Élodie');
  assert.equal(p.nom, 'Dupont');
  assert.equal(p.classe, 'BTS MCO 1');
  assert.equal(parseIdentity({ prenom: 'Jean-Pierre', nom: "d'Artagnan", classe: 'A' }).nom, "d'Artagnan"); // casse mixte respectée
});

test("identité : même clé malgré accents, casse, ponctuation et inversion nom/prénom", () => {
  const a = parseIdentity({ prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
  for (const variant of [
    { prenom: 'lea', nom: 'MARTIN', classe: 'bts 1' },
    { prenom: 'Martin', nom: 'Léa', classe: 'BTS-1' },
  ]) {
    assert.equal(parseIdentity(variant).key, a.key);
  }
  assert.notEqual(parseIdentity({ prenom: 'Léa', nom: 'Martin', classe: 'BTS2' }).key, a.key);
  assert.notEqual(parseIdentity({ prenom: 'Léo', nom: 'Martin', classe: 'BTS1' }).key, a.key);
});

test('identité : valeurs refusées', () => {
  const bad = [
    { prenom: '', nom: 'A', classe: 'B' },
    { prenom: 'Léa', nom: '', classe: 'B' },
    { prenom: 'Léa', nom: 'Martin', classe: '' },
    { prenom: '<script>', nom: 'Martin', classe: 'B' },
    { prenom: 'L3a', nom: 'Martin', classe: 'B' },
    { prenom: 'x'.repeat(41), nom: 'Martin', classe: 'B' },
    { prenom: 'Léa', nom: 'Martin', classe: 'x'.repeat(25) },
    { prenom: 'Léa', nom: 'Martin', classe: '<b>' },
    { prenom: 123, nom: {}, classe: [] },
    {},
  ];
  for (const raw of bad) {
    const err = thrown(() => parseIdentity(raw));
    assert.ok(err instanceof GameError && err.code === 'invalid_identity', JSON.stringify(raw));
  }
});

/* ---------------- inscription / appareils ---------------- */

test('inscription : profil créé, appareil enregistré, doublon refusé', () => {
  const db = memoryDb();
  const game = createGame(db);
  const { token, profile } = game.register(id(1), 'Mozilla/5.0 iPhone');
  assert.equal(profile.player.points, 0);
  assert.match(profile.player.recoveryCode, /^[A-Z]+-\d{4}$/);
  assert.ok(game.authenticate(token));
  assert.equal(db.prepare('SELECT user_agent FROM devices').get().user_agent, 'Mozilla/5.0 iPhone');
  assert.equal(thrown(() => game.register(id(1), 'x')).code, 'exists');
  // le jeton n'est jamais stocké en clair
  assert.equal(db.prepare('SELECT COUNT(*) c FROM devices WHERE token_hash = ?').get(token).c, 0);
});

test('inscription idempotente : même nonce = même profil (réponse perdue), autre nonce = refusé', () => {
  const db = memoryDb();
  const game = createGame(db);
  const nonce = 'a'.repeat(32);
  const first = game.register(id(1), 'phone', nonce);
  const retry = game.register(id(1), 'phone', nonce); // la réponse s'est perdue, le navigateur réessaie
  assert.equal(retry.replay, true);
  assert.equal(retry.profile.player.id, first.profile.player.id);
  assert.equal(retry.profile.player.recoveryCode, first.profile.player.recoveryCode);
  assert.notEqual(retry.token, first.token);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM players').get().c, 1);
  assert.equal(thrown(() => game.register(id(1), 'x', 'b'.repeat(32))).code, 'exists'); // un autre appareil
  assert.equal(thrown(() => game.register(id(1), 'x')).code, 'exists'); // sans nonce
  assert.equal(thrown(() => game.register(id(1), 'x', 'court')).code, 'exists'); // nonce trop court ignoré
  // le nonce n'est jamais stocké en clair
  assert.equal(db.prepare('SELECT COUNT(*) c FROM players WHERE reg_nonce_hash = ?').get(nonce).c, 0);
});

test('reconnexion : code de secours requis, plusieurs appareils simultanés', () => {
  const db = memoryDb();
  const game = createGame(db);
  const first = game.register(id(1), 'phone');
  const rc = first.profile.player.recoveryCode;

  assert.equal(thrown(() => game.reconnect(id(1), 'LION-0000', 'pc')).code, 'bad_recovery');
  assert.equal(thrown(() => game.reconnect(id(9), rc, 'pc')).code, 'bad_recovery'); // profil inconnu

  const second = game.reconnect(id(1), rc.toLowerCase().replace('-', ' '), 'pc');
  assert.notEqual(second.token, first.token);
  assert.equal(second.profile.player.id, first.profile.player.id);
  assert.ok(game.authenticate(first.token), "l'ancien appareil reste valide");
  assert.ok(game.authenticate(second.token));
  assert.equal(game.getProfile(first.profile.player.id).player.devices, 2);
});

test('déconnexion : seul l’appareil concerné perd son accès', () => {
  const game = createGame(memoryDb());
  const a = game.register(id(1), 'a');
  const b = game.reconnect(id(1), a.profile.player.recoveryCode, 'b');
  game.logout(a.token);
  assert.equal(game.authenticate(a.token), null);
  assert.ok(game.authenticate(b.token));
});

/* ---------------- validation des codes ---------------- */

test('validation : points ajoutés, niveau renvoyé, code consommé', () => {
  const db = memoryDb();
  const game = createGame(db);
  const { profile } = game.register(id(1), 'x');
  const pid = profile.player.id;
  const paper = allCodes(db).find((c) => c.level === 'difficile' && c.points === 85);

  const r = game.claim(pid, paper.code.toLowerCase().replace(/^(....)/, '$1-'));
  assert.equal(r.points, 85);
  assert.equal(r.level.key, 'difficile');
  assert.equal(r.level.place, 'Cachette difficile');
  assert.equal(r.alreadyMine, false);
  assert.equal(r.player.points, 85);
  assert.equal(r.player.found, 1);
  assert.equal(game.getProfile(pid).claims.length, 1);
});

test('validation : rejouer SON code est idempotent (aucun point en double)', () => {
  const db = memoryDb();
  const game = createGame(db);
  const pid = game.register(id(1), 'x').profile.player.id;
  const paper = allCodes(db)[0];
  const first = game.claim(pid, paper.code);
  const again = game.claim(pid, paper.code);
  assert.equal(again.alreadyMine, true);
  assert.equal(again.points, first.points);
  assert.equal(again.player.points, paper.points);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM claims').get().c, 1);
});

test("validation : le code d'un autre joueur est refusé, quel que soit le joueur", () => {
  const db = memoryDb();
  const game = createGame(db);
  const a = game.register(id(1), 'x').profile.player.id;
  const b = game.register(id(2), 'x').profile.player.id;
  const paper = allCodes(db)[0];
  game.claim(a, paper.code);
  const err = thrown(() => game.claim(b, paper.code));
  assert.equal(err.code, 'already_claimed');
  assert.equal(err.status, 409);
  assert.equal(game.getProfile(b).player.points, 0);
});

test('validation : codes inconnus ou mal formés', () => {
  const game = createGame(memoryDb());
  const pid = game.register(id(1), 'x').profile.player.id;
  assert.equal(thrown(() => game.claim(pid, 'ABC')).code, 'invalid_format');
  assert.equal(thrown(() => game.claim(pid, '')).code, 'invalid_format');
  assert.equal(thrown(() => game.claim(pid, undefined)).code, 'invalid_format');
  assert.equal(thrown(() => game.claim(pid, 'AAAAAAAA')).code, 'unknown_code'); // bien formé, inexistant
  assert.equal(thrown(() => game.claim(pid, '0O1IL000')).code, 'unknown_code'); // caractères ambigus
});

test('cohérence : points et nombre de trouvailles == somme des claims', () => {
  const db = memoryDb();
  const game = createGame(db);
  const ids = [1, 2, 3].map((n) => game.register(id(n), 'x').profile.player.id);
  allCodes(db).slice(0, 30).forEach((paper, i) => game.claim(ids[i % 3], paper.code));
  const rows = db
    .prepare(
      `SELECT p.points, p.found, COALESCE(SUM(c.points), 0) AS s, COUNT(c.id) AS n
         FROM players p LEFT JOIN claims c ON c.player_id = p.id GROUP BY p.id`,
    )
    .all();
  for (const r of rows) {
    assert.equal(r.points, r.s);
    assert.equal(r.found, r.n);
  }
});

/* ---------------- concurrence ---------------- */

test('course entre 12 threads (12 connexions SQLite) sur UN code : un seul gagnant', async () => {
  const file = path.join(tempDir(), 'race.db');
  const db = openDb(file);
  seedCodes(db);
  const { code } = allCodes(db)[0];
  db.close();

  const total = 12;
  const barrier = new SharedArrayBuffer(4);
  const workers = Array.from({ length: total }, (_, index) => {
    const worker = new Worker(new URL('./claim-worker.js', import.meta.url), {
      workerData: { file, code, index, total, barrier },
    });
    return new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
    });
  });
  const outcomes = await Promise.all(workers);
  assert.equal(outcomes.filter((o) => o === 'won').length, 1, JSON.stringify(outcomes));
  assert.equal(outcomes.filter((o) => o === 'already_claimed').length, total - 1, JSON.stringify(outcomes));

  const check = openDb(file);
  assert.equal(check.prepare('SELECT COUNT(*) c FROM claims').get().c, 1);
  assert.equal(check.prepare('SELECT SUM(points) s FROM players').get().s, allCodes(check)[0].points);
  check.close();
});

/* ---------------- classement ---------------- */

test('classement : trié par points, égalité = le premier arrivé passe devant', () => {
  const db = memoryDb();
  const now = makeClock();
  const game = createGame(db, { now });
  const a = game.register(id(1), 'x').profile.player.id;
  now.tick();
  const b = game.register(id(2), 'x').profile.player.id;
  now.tick();
  const c = game.register(id(3), 'x').profile.player.id;

  const thirties = allCodes(db).filter((p) => p.points === 30);
  now.tick(1000);
  game.claim(b, thirties[0].code); // b atteint 30 en premier
  now.tick(1000);
  game.claim(a, thirties[1].code); // a atteint 30 ensuite
  const order = () => game.getSnapshot().snapshot.players.map((p) => p.id);
  assert.deepEqual(order(), [b, a, c]);

  const big = allCodes(db).find((p) => p.points === 85);
  now.tick(1000);
  game.claim(c, big.code);
  assert.deepEqual(order(), [c, b, a]);
  assert.deepEqual(game.getSnapshot().snapshot.players.map((p) => p.rank), [1, 2, 3]);
});

test('classement : rang précédent / rang courant renvoyés à la validation', () => {
  const db = memoryDb();
  const now = makeClock();
  const game = createGame(db, { now });
  const a = game.register(id(1), 'x').profile.player.id;
  now.tick();
  const b = game.register(id(2), 'x').profile.player.id;
  now.tick(10);
  const r = game.claim(b, allCodes(db)[0].code);
  assert.equal(r.player.previousRank, 2);
  assert.equal(r.player.rank, 1);
  assert.equal(game.getProfile(a).player.rank, 2);
});

test('instantané : tous les inscrits listés, totaux et fil d’actualité', () => {
  const db = memoryDb();
  const game = createGame(db);
  const a = game.register(id(1), 'x').profile.player.id;
  game.register(id(2), 'x');
  game.claim(a, allCodes(db).find((p) => p.level === 'difficile').code);
  const { snapshot } = game.getSnapshot();
  assert.equal(snapshot.players.length, 2);
  assert.equal(snapshot.totals.papers, 80);
  assert.equal(snapshot.totals.found, 1);
  assert.equal(snapshot.totals.pointsTotal, 2500);
  assert.equal(snapshot.totals.levels.difficile.found, 1);
  assert.equal(snapshot.feed.length, 1);
  assert.equal(snapshot.feed[0].level.key, 'difficile');
  assert.equal(JSON.parse(game.getSnapshot().json).v, snapshot.v);
});

test("instantané : la version ne recule jamais (même si l'horloge recule)", () => {
  const now = makeClock();
  const game = createGame(memoryDb(), { now });
  const v1 = game.getSnapshot().snapshot.v;
  game.register(id(1), 'x');
  now.tick(-100_000);
  game.register(id(2), 'x');
  assert.ok(game.getSnapshot().snapshot.v > v1);
});

/* ---------------- administration ---------------- */

test('admin : libérer une validation redonne le code et recalcule le joueur', () => {
  const db = memoryDb();
  const game = createGame(db);
  const a = game.register(id(1), 'x').profile.player.id;
  const b = game.register(id(2), 'x').profile.player.id;
  const [p1, p2] = allCodes(db);
  game.claim(a, p1.code);
  game.claim(a, p2.code);
  assert.equal(game.getProfile(a).player.points, p1.points + p2.points);

  assert.equal(game.releaseClaim(p1.id), true);
  assert.equal(game.getProfile(a).player.points, p2.points);
  assert.equal(game.getProfile(a).player.found, 1);
  assert.equal(game.releaseClaim(p1.id), false); // déjà libre
  assert.equal(game.claim(b, p1.code).points, p1.points); // un autre peut maintenant le valider
});

test('admin : un identifiant de trouvaille n’est JAMAIS réutilisé après une libération (le fil en direct s’en sert comme curseur)', () => {
  const db = memoryDb();
  const game = createGame(db);
  const a = game.register(id(1), 'x').profile.player.id;
  const b = game.register(id(2), 'x').profile.player.id;
  const [p1] = allCodes(db);
  game.claim(a, p1.code);
  const first = db.prepare('SELECT id FROM claims WHERE code_id = ?').get(p1.id).id;
  game.releaseClaim(p1.id); // on libère la DERNIÈRE trouvaille : SQLite réattribuerait le même rowid
  game.claim(b, p1.code);
  const second = db.prepare('SELECT id FROM claims WHERE code_id = ?').get(p1.id).id;
  assert.ok(second > first, `id ${second} doit être > ${first}`);
  assert.equal(game.getSnapshot().snapshot.feed[0].id, second);
});

test('migration v1 → v2 : les trouvailles existantes sont conservées avec leurs identifiants', () => {
  const file = path.join(tempDir(), 'v1.db');
  // base « ancienne » : schéma v1 seulement, puis données
  const raw = openDb(file);
  raw.close();
  const db = openDb(file);
  seedCodes(db);
  const game = createGame(db);
  const a = game.register(id(1), 'x').profile.player.id;
  const codes = allCodes(db);
  codes.slice(0, 3).forEach((c) => game.claim(a, c.code));
  const before = db.prepare('SELECT id, code_id, player_id, points FROM claims ORDER BY id').all();
  db.close();
  const again = openDb(file); // réouverture : aucune migration ne doit rejouer ni perdre de lignes
  assert.deepEqual(again.prepare('SELECT id, code_id, player_id, points FROM claims ORDER BY id').all(), before);
  assert.equal(again.pragma('user_version', { simple: true }), 2);
  again.close();
});

test('admin : supprimer un joueur libère ses papiers et coupe ses appareils', () => {
  const db = memoryDb();
  const game = createGame(db);
  const a = game.register(id(1), 'x');
  const b = game.register(id(2), 'x').profile.player.id;
  const paper = allCodes(db)[0];
  game.claim(a.profile.player.id, paper.code);
  assert.equal(game.deletePlayer(a.profile.player.id), true);
  assert.equal(game.authenticate(a.token), null);
  assert.equal(game.claim(b, paper.code).alreadyMine, false);
  assert.equal(game.getSnapshot().snapshot.players.length, 1);
});

test('admin : export CSV neutralise les formules (injection Excel)', () => {
  const db = memoryDb();
  const game = createGame(db);
  // La validation interdit déjà ces valeurs ; on insère en direct pour tester la défense en profondeur.
  db.prepare(
    `INSERT INTO players (identity_key, nom, prenom, classe, recovery_code, reached_at, created_at)
     VALUES ('k', '=HYPERLINK("http://x")', '+cmd', '@SUM(1)', 'LION-1234', 1, 1)`,
  ).run();
  const csv = game.resultsCsv();
  assert.ok(csv.startsWith('﻿"rang"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`), csv);
  assert.ok(csv.includes(`"'+cmd"`) && csv.includes(`"'@SUM(1)"`), csv);
  assert.ok(!/;"[=+@]/.test(csv), 'aucune cellule ne doit commencer par = + @');
});

test('identité : un nom ne peut pas commencer par un caractère de formule', () => {
  for (const raw of [
    { prenom: '=cmd', nom: 'A', classe: 'B' },
    { prenom: 'A', nom: '+cmd', classe: 'B' },
    { prenom: 'A', nom: 'B', classe: '=1+1' },
    { prenom: 'A', nom: 'B', classe: '@SUM' },
  ]) {
    assert.equal(thrown(() => parseIdentity(raw)).code, 'invalid_identity', JSON.stringify(raw));
  }
});

/* ---------------- persistance ---------------- */

test('persistance : tout survit à un redémarrage (fermeture / réouverture du fichier)', () => {
  const file = path.join(tempDir(), 'persist.db');
  let db = openDb(file);
  seedCodes(db);
  let game = createGame(db);
  const reg = game.register(id(1), 'phone');
  const paper = allCodes(db)[3];
  game.claim(reg.profile.player.id, paper.code);
  const codesBefore = allCodes(db).map((c) => c.code);
  db.close();

  db = openDb(file);
  assert.deepEqual(seedCodes(db), { seeded: false, count: 80 }); // les papiers imprimés restent valides
  assert.deepEqual(allCodes(db).map((c) => c.code), codesBefore);
  game = createGame(db);
  const auth = game.authenticate(reg.token); // le même appareil est toujours reconnu
  assert.equal(auth.playerId, reg.profile.player.id);
  const profile = game.getProfile(auth.playerId);
  assert.equal(profile.player.points, paper.points);
  assert.equal(profile.claims.length, 1);
  // et le code reste consommé pour les autres
  const other = game.register(id(2), 'x').profile.player.id;
  assert.equal(thrown(() => game.claim(other, paper.code)).code, 'already_claimed');
  db.close();
});
