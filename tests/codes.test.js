import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_ALPHABET, CODE_LENGTH, formatCode, generateCode, isWellFormed, normalizeCode } from '../server/codes.js';
import { seedCodes } from '../server/papers.js';
import { paperPlan } from '../server/config.js';
import { openDb } from '../server/db.js';
import { allCodes } from './helpers.js';

test("l'alphabet exclut les caractères ambigus", () => {
  for (const bad of '01OIL') assert.ok(!CODE_ALPHABET.includes(bad), bad);
  assert.equal(new Set(CODE_ALPHABET).size, CODE_ALPHABET.length);
});

test('un code généré a 8 caractères valides', () => {
  for (let i = 0; i < 500; i += 1) {
    const code = generateCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.ok(isWellFormed(code), code);
  }
});

test('la saisie est normalisée (casse, espaces, tirets, ponctuation)', () => {
  assert.equal(normalizeCode('k7q2-m9xp'), 'K7Q2M9XP');
  assert.equal(normalizeCode('  K7Q2 M9XP '), 'K7Q2M9XP');
  assert.equal(normalizeCode('k7q2_m9xp!'), 'K7Q2M9XP');
  assert.equal(normalizeCode(null), '');
  assert.equal(formatCode('K7Q2M9XP'), 'K7Q2-M9XP');
});

test('seedCodes crée les 80 papiers, tous uniques, selon la répartition', () => {
  const db = openDb(':memory:');
  const result = seedCodes(db);
  assert.deepEqual(result, { seeded: true, count: 80 });
  const rows = allCodes(db);
  assert.equal(rows.length, 80);
  assert.equal(new Set(rows.map((r) => r.code)).size, 80);
  assert.equal(rows.reduce((a, r) => a + r.points, 0), 2500);

  const key = (r) => `${r.school}/${r.level}/${r.points}`;
  const count = (list) => list.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + 1), new Map());
  assert.deepEqual(count(rows), count(paperPlan()));
  db.close();
});

test('seedCodes ne régénère JAMAIS des papiers déjà créés', () => {
  const db = openDb(':memory:');
  seedCodes(db);
  const before = allCodes(db).map((r) => r.code);
  assert.deepEqual(seedCodes(db), { seeded: false, count: 80 });
  assert.deepEqual(allCodes(db).map((r) => r.code), before);
  db.close();
});

test('un tirage en collision est relancé : jamais deux codes identiques', () => {
  const db = openDb(':memory:');
  // générateur déterministe qui répète d'abord le même code : force les collisions
  let calls = 0;
  const rand = () => (calls++ < CODE_LENGTH * 3 ? 0 : calls % CODE_ALPHABET.length);
  seedCodes(db, { rand, plan: paperPlan().slice(0, 5) });
  const rows = allCodes(db);
  assert.equal(rows.length, 5);
  assert.equal(new Set(rows.map((r) => r.code)).size, 5);
  db.close();
});
