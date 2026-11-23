import { createHash, randomInt } from 'node:crypto';
import { LEVELS, SCHOOLS, paperPlan } from './config.js';
import { formatCode, generateCode, isWellFormed, normalizeCode } from './codes.js';

/*
 * Les « papiers » : { school, level, points, code }.
 * Ce module sait en fabriquer 80, les vérifier, les écrire/lire sous forme d'une ligne de texte
 * (pour les coller dans les réglages d'un hébergeur) et en calculer une empreinte de contrôle.
 */

export class PapersError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PapersError';
  }
}

const SCHOOL_KEYS = new Set(SCHOOLS.map((s) => s.key));
const LEVEL_KEYS = new Set(LEVELS.map((l) => l.key));
const shape = (p) => `${p.school}/${p.level}/${p.points}`;

/** Tire un code au hasard pour chaque papier du plan, sans jamais répéter un code. */
export function generatePapers(plan = paperPlan(), rand = randomInt) {
  const used = new Set();
  return plan.map((spec) => {
    let code;
    do code = generateCode(rand);
    while (used.has(code));
    used.add(code);
    return { school: spec.school, level: spec.level, points: spec.points, code };
  });
}

/** Vérifie une liste de papiers : bon nombre, codes valides et uniques, répartition exacte du plan. */
export function validatePapers(papers, plan = paperPlan()) {
  if (!Array.isArray(papers) || papers.length !== plan.length) {
    throw new PapersError(`Il y a ${Array.isArray(papers) ? papers.length : 0} papiers au lieu de ${plan.length}.`);
  }
  const seen = new Set();
  for (const p of papers) {
    if (!isWellFormed(p.code)) throw new PapersError(`Code invalide : « ${p.code} » (8 caractères, sans 0, O, 1, I ni L).`);
    if (seen.has(p.code)) throw new PapersError(`Le code ${formatCode(p.code)} est utilisé deux fois (doublon).`);
    seen.add(p.code);
  }
  const count = new Map();
  for (const spec of plan) count.set(shape(spec), (count.get(shape(spec)) ?? 0) + 1);
  for (const p of papers) count.set(shape(p), (count.get(shape(p)) ?? 0) - 1);
  const off = [...count].filter(([, n]) => n !== 0);
  if (off.length > 0) {
    const [key, n] = off[0];
    throw new PapersError(`La répartition ne correspond pas au jeu : ${key.replaceAll('/', ' · ')} (${n > 0 ? `${n} en moins` : `${-n} en trop`}).`);
  }
  return papers;
}

/** « montsouris:facile:10:K7Q2M9XP,montsouris:… » : une seule ligne, sans espace ni guillemet. */
export function formatSeed(papers) {
  return papers.map((p) => `${p.school}:${p.level}:${p.points}:${p.code}`).join(',');
}

/** Lit ce que produit formatSeed (tolère espaces, retours à la ligne, minuscules, tirets) et vérifie le résultat. */
export function parseSeed(text, plan = paperPlan()) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new PapersError('La liste de papiers est vide.');
  const papers = raw
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((entry, i) => {
      const parts = entry.split(':');
      if (parts.length !== 4) {
        throw new PapersError(`Papier n°${i + 1} : format attendu « école:niveau:points:CODE » (4 champs), reçu « ${entry.slice(0, 40)} ».`);
      }
      const [school, level, pointsText, codeText] = parts.map((s) => s.trim());
      const key = (v) => v.toLowerCase();
      if (!SCHOOL_KEYS.has(key(school))) throw new PapersError(`Papier n°${i + 1} : école inconnue « ${school} ».`);
      if (!LEVEL_KEYS.has(key(level))) throw new PapersError(`Papier n°${i + 1} : niveau inconnu « ${level} ».`);
      if (!/^\d{1,4}$/.test(pointsText)) throw new PapersError(`Papier n°${i + 1} : points invalides « ${pointsText} ».`);
      return { school: key(school), level: key(level), points: Number(pointsText), code: normalizeCode(codeText) };
    });
  return validatePapers(papers, plan);
}

/**
 * Empreinte de contrôle « A1B2-C3D4 » : résumé de TOUS les papiers (codes compris, indépendant de l'ordre).
 * Elle est imprimée sur la feuille et affichée dans l'espace organisateur : si elles sont identiques,
 * les tickets imprimés correspondent aux codes enregistrés. Elle ne permet pas de retrouver les codes.
 */
export function fingerprint(papers) {
  const lines = papers.map((p) => `${p.school}:${p.level}:${p.points}:${p.code}`).sort();
  const hex = createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 8).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/** Les papiers actuellement enregistrés dans la base. */
export function readPapers(db) {
  return db.prepare('SELECT school, level, points, code FROM codes ORDER BY id').all();
}

/**
 * Crée les 80 papiers du jeu si (et seulement si) la table est vide.
 * On ne régénère JAMAIS : des papiers imprimés dépendent de ces codes.
 *
 * `papers` (optionnel) impose une liste précise { school, level, points, code } : c'est le cas quand les tickets
 * ont été générés et imprimés à l'avance (variable PAPERS_SEED). La liste est vérifiée AVANT toute écriture.
 */
export function seedCodes(db, { plan = paperPlan(), rand = randomInt, papers = null } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM codes').get().c;
  if (existing > 0) return { seeded: false, count: existing };

  if (papers) validatePapers(papers, plan); // lève PapersError : rien n'est écrit
  const list = papers ?? generatePapers(plan, rand);

  const insert = db.prepare('INSERT INTO codes (code, school, level, points) VALUES (?, ?, ?, ?)');
  const seedAll = db.transaction(() => {
    for (const paper of list) insert.run(paper.code, paper.school, paper.level, paper.points);
  });
  seedAll.immediate();
  return { seeded: true, count: list.length };
}
