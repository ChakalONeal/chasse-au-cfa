import { randomInt } from 'node:crypto';
import { paperPlan } from './config.js';

/**
 * Alphabet sans caractères ambigus : ni 0/O, ni 1/I/L. 31 symboles.
 * 8 caractères → 31^8 ≈ 8,5 × 10^11 combinaisons : impossible à deviner.
 */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export function generateCode(rand = randomInt) {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) out += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return out;
}

/** « k7q2 m9xp », « K7Q2-M9XP » → « K7Q2M9XP » */
export function normalizeCode(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function formatCode(code) {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function isWellFormed(code) {
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/**
 * Crée les 80 papiers du jeu si (et seulement si) la table est vide.
 * On ne régénère JAMAIS : des papiers imprimés dépendent de ces codes.
 */
export function seedCodes(db, { plan = paperPlan(), rand = randomInt } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM codes').get().c;
  if (existing > 0) return { seeded: false, count: existing };

  const insert = db.prepare('INSERT INTO codes (code, school, level, points) VALUES (?, ?, ?, ?)');
  const seedAll = db.transaction(() => {
    const used = new Set();
    for (const paper of plan) {
      let code;
      do code = generateCode(rand);
      while (used.has(code));
      used.add(code);
      insert.run(code, paper.school, paper.level, paper.points);
    }
  });
  seedAll.immediate();
  return { seeded: true, count: plan.length };
}
