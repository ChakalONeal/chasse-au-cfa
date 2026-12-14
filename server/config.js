import path from 'node:path';

/**
 * Chasse au CFA — configuration du jeu (source de vérité unique).
 *
 * La répartition ci-dessous est celle du BDA BACCHUS : 40 papiers par école,
 * trois niveaux de difficulté, un classement commun aux deux établissements.
 */

export const SCHOOLS = Object.freeze([
  { key: 'montsouris', name: 'CFA Montsouris', short: 'Montsouris' },
  { key: 'montrouge', name: 'CFA Montrouge', short: 'Montrouge' },
]);

export const LEVELS = Object.freeze([
  {
    key: 'facile',
    rank: 1,
    label: 'Facile',
    place: 'Cachette facile',
    emoji: '🌱',
    // [points, quantité par école]
    prizes: Object.freeze([
      { points: 10, count: 8 },
      { points: 20, count: 4 },
      { points: 55, count: 2 },
    ]),
  },
  {
    key: 'intermediaire',
    rank: 2,
    label: 'Intermédiaire',
    place: 'Cachette intermédiaire',
    emoji: '🔥',
    prizes: Object.freeze([
      { points: 15, count: 5 },
      { points: 30, count: 4 },
      { points: 60, count: 3 },
    ]),
  },
  {
    key: 'difficile',
    rank: 3,
    label: 'Difficile',
    place: 'Cachette difficile',
    emoji: '💎',
    prizes: Object.freeze([
      { points: 30, count: 7 },
      { points: 45, count: 5 },
      { points: 85, count: 2 },
    ]),
  },
]);

/**
 * Page relais des QR codes imprimés sur les tickets (GitHub Pages, adresse FIXE).
 * L'adresse du site change à chaque lancement (tunnel gratuit) : un QR imprimé ne peut donc pas la contenir.
 * Il pointe vers cette page, qui lit l'adresse du jour dans « adresse.txt » et y renvoie l'élève (dossier docs/ de ce dépôt, publié par GitHub Pages).
 * ⚠️ Imprimée sur les tickets : ne plus la changer une fois les tickets imprimés.
 */
export const RELAY = Object.freeze({
  url: 'https://chakaloneal.github.io/chasse-au-cfa/',
  repo: 'https://github.com/ChakalONeal/chasse-au-cfa',
  editUrl: 'https://github.com/ChakalONeal/chasse-au-cfa/edit/main/docs/adresse.txt',
});

/** Lien contenu dans le QR code d'un ticket : la page relais + le code (« ?c=K7Q2M9XP »). */
export const ticketLink = (code, base = RELAY.url) => `${base}${base.includes('?') ? '&' : '?'}c=${code}`;

const LEVEL_BY_KEY = new Map(LEVELS.map((l) => [l.key, l]));
const SCHOOL_BY_KEY = new Map(SCHOOLS.map((s) => [s.key, s]));

export const levelInfo = (key) => LEVEL_BY_KEY.get(key);
export const schoolInfo = (key) => SCHOOL_BY_KEY.get(key);

/** Version « publique » d'un niveau (ce que l'on envoie au navigateur). */
export function publicLevel(key) {
  const l = LEVEL_BY_KEY.get(key);
  return l ? { key: l.key, rank: l.rank, label: l.label, place: l.place, emoji: l.emoji } : null;
}

export function publicSchool(key) {
  const s = SCHOOL_BY_KEY.get(key);
  return s ? { key: s.key, name: s.name, short: s.short } : null;
}

/** Tous les papiers du jeu : une entrée par papier, pour chaque école. */
export function paperPlan() {
  const plan = [];
  for (const school of SCHOOLS) {
    for (const level of LEVELS) {
      for (const prize of level.prizes) {
        for (let i = 0; i < prize.count; i += 1) {
          plan.push({ school: school.key, level: level.key, points: prize.points });
        }
      }
    }
  }
  return plan;
}

/** Quantités à imprimer, écoles confondues (niveau × valeur). */
export function printList(plan = paperPlan()) {
  const rows = [];
  for (const level of LEVELS) {
    for (const prize of level.prizes) {
      const quantity = plan.filter((p) => p.level === level.key && p.points === prize.points).length;
      rows.push({ level: level.key, points: prize.points, quantity });
    }
  }
  return rows;
}

function parseTrustProxy(value) {
  if (value === undefined || value === '') return 'loopback, linklocal, uniquelocal';
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/** Date de lancement du jour J, avec décalage explicite (Paris en décembre = UTC+1). */
export const JOUR_J_OPENS_AT = '2026-12-15T08:30:00+01:00';

export function parseOpening(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(raw) || !Number.isFinite(Date.parse(raw))) {
    throw new Error('GAME_OPENS_AT invalide : date ISO 8601 avec fuseau explicite requise.');
  }
  return Date.parse(raw);
}

/** Configuration d'exécution, lue depuis les variables d'environnement. */
export function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT invalide : ${env.PORT}`);
  }
  const dataDir = path.resolve(env.DATA_DIR ?? './data');
  return {
    port,
    opensAt: parseOpening(env.GAME_OPENS_AT),
    dataDir,
    dbFile: path.join(dataDir, 'chasse.db'),
    host: env.HOST?.trim() || '0.0.0.0', // 127.0.0.1 = joignable seulement depuis ce PC (derrière un tunnel)
    adminToken: env.ADMIN_TOKEN?.trim() || null,
    papersSeed: env.PAPERS_SEED?.trim() || null, // codes des tickets imprimés à l'avance (voir scripts/generate-papers.mjs)
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    maxStreamClients: Number(env.MAX_STREAM_CLIENTS ?? 1500),
    // « poll » : pas de flux continu (SSE), les navigateurs relisent le classement toutes les quelques secondes.
    // Nécessaire derrière un tunnel qui ne supporte pas le SSE (tunnel gratuit Cloudflare).
    liveMode: env.LIVE_MODE === 'poll' ? 'poll' : 'stream',
  };
}
