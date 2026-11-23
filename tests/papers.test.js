import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paperPlan } from '../server/config.js';
import { openDb } from '../server/db.js';
import { PapersError, fingerprint, formatSeed, generatePapers, parseSeed, readPapers, seedCodes, validatePapers } from '../server/papers.js';

const throwsPapers = (fn, pattern) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof PapersError, `PapersError attendue, reçu : ${err}`);
    if (pattern) assert.match(err.message, pattern);
    return;
  }
  assert.fail('aucune erreur levée');
};

test('generatePapers : 80 papiers uniques qui respectent exactement la répartition', () => {
  const papers = generatePapers();
  assert.equal(papers.length, 80);
  assert.equal(new Set(papers.map((p) => p.code)).size, 80);
  assert.doesNotThrow(() => validatePapers(papers));
  assert.equal(papers.reduce((a, p) => a + p.points, 0), 2500);
});

test('seed : formatSeed → parseSeed redonne exactement les mêmes papiers', () => {
  const papers = generatePapers();
  const text = formatSeed(papers);
  assert.ok(!/\s/.test(text), 'une seule ligne, sans espace : se colle dans un champ de réglages');
  assert.deepEqual(parseSeed(text), papers);
});

test('seed : tolère les retours à la ligne, espaces, minuscules et tirets dans les codes', () => {
  const papers = generatePapers();
  const messy = papers.map((p) => `  ${p.school}:${p.level}:${p.points}:${p.code.slice(0, 4).toLowerCase()}-${p.code.slice(4)}  `).join('\n,');
  assert.deepEqual(parseSeed(messy), papers);
});

test('seed : refuse un nombre de papiers incorrect, un doublon, un code mal formé, une répartition fausse', () => {
  const papers = generatePapers();
  throwsPapers(() => parseSeed(formatSeed(papers.slice(0, 79))), /79 papiers au lieu de 80/);
  throwsPapers(() => parseSeed(formatSeed([...papers, papers[0]])), /81 papiers au lieu de 80/);

  const dup = papers.map((p, i) => (i === 1 ? { ...p, code: papers[0].code } : p));
  throwsPapers(() => parseSeed(formatSeed(dup)), /utilisé deux fois|doublon/i);

  const badCode = papers.map((p, i) => (i === 0 ? { ...p, code: 'AAAAAAA0' } : p)); // « 0 » est interdit dans l'alphabet
  throwsPapers(() => parseSeed(formatSeed(badCode)), /code invalide/i);

  const wrongPoints = papers.map((p, i) => (i === 0 ? { ...p, points: p.points + 1 } : p));
  throwsPapers(() => parseSeed(formatSeed(wrongPoints)), /répartition/i);

  throwsPapers(() => parseSeed('montsouris:facile:10'), /4 champs|format/i);
  throwsPapers(() => parseSeed('lyon:facile:10:K7Q2M9XP'), /école inconnue/i);
  throwsPapers(() => parseSeed('montsouris:moyen:10:K7Q2M9XP'), /niveau inconnu/i);
  throwsPapers(() => parseSeed('montsouris:facile:dix:K7Q2M9XP'), /points/i);
  throwsPapers(() => parseSeed(''), /vide/i);
  throwsPapers(() => parseSeed(undefined), /vide/i);
});

test('empreinte : format XXXX-XXXX, stable, indépendante de l’ordre, sensible au moindre changement', () => {
  const papers = generatePapers();
  const fp = fingerprint(papers);
  assert.match(fp, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(fingerprint([...papers].reverse()), fp);
  assert.equal(fingerprint(parseSeed(formatSeed(papers))), fp);

  const oneCode = papers.map((p, i) => (i === 5 ? { ...p, code: p.code === 'AAAAAAAA' ? 'BBBBBBBB' : 'AAAAAAAA' } : p));
  assert.notEqual(fingerprint(oneCode), fp);
  const onePoint = papers.map((p, i) => (i === 5 ? { ...p, points: p.points + 5 } : p));
  assert.notEqual(fingerprint(onePoint), fp);
  const oneSchool = papers.map((p, i) => (i === 5 ? { ...p, school: p.school === 'montsouris' ? 'montrouge' : 'montsouris' } : p));
  assert.notEqual(fingerprint(oneSchool), fp);
});

test('empreinte : ne révèle aucun code (aucun code n’apparaît dans l’empreinte)', () => {
  const papers = generatePapers();
  const fp = fingerprint(papers).replace('-', '');
  for (const p of papers) assert.ok(!p.code.includes(fp));
});

test('seedCodes avec une liste imposée : la base contient exactement ces papiers', () => {
  const db = openDb(':memory:');
  const papers = generatePapers();
  assert.deepEqual(seedCodes(db, { papers }), { seeded: true, count: 80 });
  assert.equal(fingerprint(readPapers(db)), fingerprint(papers));
  const rows = readPapers(db);
  assert.deepEqual(
    [...rows].sort((a, b) => a.code.localeCompare(b.code)),
    [...papers].sort((a, b) => a.code.localeCompare(b.code)),
  );
  db.close();
});

test('seedCodes : une liste imposée ne remplace JAMAIS des papiers déjà en base', () => {
  const db = openDb(':memory:');
  seedCodes(db); // codes tirés au hasard
  const before = fingerprint(readPapers(db));
  assert.deepEqual(seedCodes(db, { papers: generatePapers() }), { seeded: false, count: 80 });
  assert.equal(fingerprint(readPapers(db)), before);
  db.close();
});

test('seedCodes : refuse une liste imposée invalide (rien n’est écrit)', () => {
  const db = openDb(':memory:');
  const papers = generatePapers().slice(0, 70);
  assert.throws(() => seedCodes(db, { papers }), PapersError);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM codes').get().c, 0);
  db.close();
});

test('validatePapers accepte un plan personnalisé (la répartition vient de config.js)', () => {
  const plan = paperPlan().slice(0, 3);
  const papers = generatePapers(plan);
  assert.equal(papers.length, 3);
  assert.doesNotThrow(() => validatePapers(papers, plan));
});
