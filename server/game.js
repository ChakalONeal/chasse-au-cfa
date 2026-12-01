import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { publicLevel, publicSchool } from './config.js';
import { CODE_LENGTH, formatCode, isWellFormed, normalizeCode } from './codes.js';
import { fingerprint, readPapers } from './papers.js';

export class GameError extends Error {
  constructor(code, status, message, extra = {}) {
    super(message);
    this.name = 'GameError';
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

/* ------------------------------------------------------------------ */
/* Identité                                                            */
/* ------------------------------------------------------------------ */

const NAME_RE = /^\p{L}[\p{L}\p{M}\s'’.\-]*$/u;
const CLASS_RE = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}\s'’.\-/+°_]*$/u;

const collapse = (value) =>
  (typeof value === 'string' ? value : '').normalize('NFC').replace(/\s+/g, ' ').trim();

/** « LÉA » / « léa » → « Léa » ; un nom saisi en casse mixte est laissé tel quel. */
function tidyName(value) {
  const hasLower = value !== value.toLocaleUpperCase('fr');
  const hasUpper = value !== value.toLocaleLowerCase('fr');
  if (hasLower && hasUpper) return value;
  return value
    .toLocaleLowerCase('fr')
    .replace(/(^|[\s'’-])(\p{L})/gu, (_, sep, ch) => sep + ch.toLocaleUpperCase('fr'));
}

const slug = (value) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Valide et normalise l'identité saisie.
 * La clé d'identité ignore accents, casse, ponctuation ET l'ordre nom/prénom :
 * « Léa Martin » et « MARTIN lea » désignent le même joueur.
 */
export function parseIdentity(raw = {}) {
  const prenom = collapse(raw.prenom);
  const nom = collapse(raw.nom);
  const classe = collapse(raw.classe).toLocaleUpperCase('fr');

  const fail = (field, message) => {
    throw new GameError('invalid_identity', 400, message, { field });
  };
  if (!prenom || prenom.length > 40 || !NAME_RE.test(prenom)) fail('prenom', 'Entre ton prénom (lettres uniquement, 40 max).');
  if (!nom || nom.length > 40 || !NAME_RE.test(nom)) fail('nom', 'Entre ton nom (lettres uniquement, 40 max).');
  if (!classe || classe.length > 24 || !CLASS_RE.test(classe)) fail('classe', 'Entre ta classe (24 caractères max).');

  const slugs = [slug(nom), slug(prenom)];
  const cls = slug(classe);
  if (!slugs[0] || !slugs[1]) fail('nom', 'Ces informations ne semblent pas valides.');
  if (!cls) fail('classe', 'Ces informations ne semblent pas valides.');

  return { prenom: tidyName(prenom), nom: tidyName(nom), classe, key: `${slugs.sort().join('|')}#${cls}` };
}

/* ------------------------------------------------------------------ */
/* Code de secours & jetons d'appareil                                 */
/* ------------------------------------------------------------------ */

const RECOVERY_WORDS = [
  'LION', 'PANDA', 'KOALA', 'TIGRE', 'ZEBRE', 'LAMA', 'PIZZA', 'TACO', 'SUSHI', 'MANGUE',
  'KIWI', 'CITRON', 'FRAISE', 'MELON', 'CERISE', 'NINJA', 'PIRATE', 'ROBOT', 'COMETE', 'FUSEE',
  'NEON', 'TURBO', 'DISCO', 'FUNK', 'JAZZ', 'ROCK', 'SKATE', 'SURF', 'BOXE', 'VOLCAN',
  'GALAXIE', 'PLANETE', 'ETOILE', 'ECLAIR', 'DRAGON', 'LICORNE', 'PHENIX', 'HIBOU', 'RENARD', 'LOUTRE',
  'OURS', 'PUMA', 'JAGUAR', 'COBRA', 'DAUPHIN', 'REQUIN', 'PIEUVRE', 'CASTOR', 'TOUCAN', 'FLAMANT',
  'GECKO', 'YETI', 'TROLL', 'ELFE', 'GENIE', 'COWBOY', 'VIKING', 'SAMOURAI', 'MOMIE', 'FANTOME',
  'BONBON', 'CHURROS', 'CREPE', 'WAFFLE',
];

const newRecoveryCode = () => `${RECOVERY_WORDS[randomInt(RECOVERY_WORDS.length)]}-${randomInt(1000, 10000)}`;
const normalizeRecovery = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

function safeEqual(a, b) {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/* ------------------------------------------------------------------ */
/* Le jeu                                                              */
/* ------------------------------------------------------------------ */

const FEED_SIZE = 12;
const LAST_SEEN_REFRESH_MS = 60_000;

export function createGame(db, { now = Date.now, onChange = () => {} } = {}) {
  const q = {
    playerByKey: db.prepare('SELECT * FROM players WHERE identity_key = ?'),
    playerById: db.prepare('SELECT * FROM players WHERE id = ?'),
    insertPlayer: db.prepare(
      `INSERT INTO players (identity_key, nom, prenom, classe, recovery_code, reg_nonce_hash, points, found, reached_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    ),
    insertDevice: db.prepare(
      'INSERT INTO devices (player_id, token_hash, user_agent, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
    ),
    deviceByHash: db.prepare('SELECT id AS device_id, player_id, last_seen_at FROM devices WHERE token_hash = ?'),
    touchDevice: db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?'),
    deleteDeviceByHash: db.prepare('DELETE FROM devices WHERE token_hash = ?'),
    deviceCount: db.prepare('SELECT COUNT(*) AS c FROM devices WHERE player_id = ?'),
    codeByValue: db.prepare('SELECT * FROM codes WHERE code = ?'),
    codeById: db.prepare('SELECT * FROM codes WHERE id = ?'),
    claimByCode: db.prepare('SELECT * FROM claims WHERE code_id = ?'),
    insertClaim: db.prepare('INSERT INTO claims (code_id, player_id, points, created_at) VALUES (?, ?, ?, ?)'),
    deleteClaimByCode: db.prepare('DELETE FROM claims WHERE code_id = ?'),
    bumpPlayer: db.prepare('UPDATE players SET points = points + ?, found = found + 1, reached_at = ? WHERE id = ?'),
    recomputePlayer: db.prepare(
      `UPDATE players SET
         points     = (SELECT COALESCE(SUM(points), 0) FROM claims WHERE player_id = players.id),
         found      = (SELECT COUNT(*) FROM claims WHERE player_id = players.id),
         reached_at = COALESCE((SELECT MAX(created_at) FROM claims WHERE player_id = players.id), created_at)
       WHERE id = ?`,
    ),
    deletePlayer: db.prepare('DELETE FROM players WHERE id = ?'),
    rankOf: db.prepare(
      `SELECT COUNT(*) + 1 AS rank FROM players
        WHERE points > @points
           OR (points = @points AND (reached_at < @reached OR (reached_at = @reached AND id < @id)))`,
    ),
    claimsOfPlayer: db.prepare(
      `SELECT c.id AS claim_id, k.code, k.school, k.level, c.points, c.created_at
         FROM claims c JOIN codes k ON k.id = c.code_id
        WHERE c.player_id = ? ORDER BY c.created_at DESC, c.id DESC`,
    ),
    leaderboardRows: db.prepare(
      'SELECT id, prenom, nom, classe, points, found FROM players ORDER BY points DESC, reached_at ASC, id ASC',
    ),
    totals: db.prepare(
      `SELECT (SELECT COUNT(*) FROM players)                       AS players,
              (SELECT COUNT(*) FROM claims)                        AS found,
              (SELECT COUNT(*) FROM codes)                         AS papers,
              (SELECT COALESCE(SUM(points), 0) FROM claims)        AS points,
              (SELECT COALESCE(SUM(points), 0) FROM codes)         AS pointsTotal`,
    ),
    byLevel: db.prepare(
      `SELECT k.level AS level, COUNT(*) AS total, COUNT(c.id) AS found
         FROM codes k LEFT JOIN claims c ON c.code_id = k.id GROUP BY k.level`,
    ),
    bySchool: db.prepare(
      `SELECT k.school AS school, COUNT(*) AS total, COUNT(c.id) AS found,
              COALESCE(SUM(c.points), 0) AS points, COALESCE(SUM(k.points), 0) AS pointsTotal
         FROM codes k LEFT JOIN claims c ON c.code_id = k.id GROUP BY k.school`,
    ),
    feed: db.prepare(
      `SELECT c.id, c.player_id, c.points, c.created_at, k.level, k.school, p.prenom, p.nom, p.classe
         FROM claims c JOIN codes k ON k.id = c.code_id JOIN players p ON p.id = c.player_id
        ORDER BY c.created_at DESC, c.id DESC LIMIT ${FEED_SIZE}`,
    ),
    adminPlayers: db.prepare(
      `SELECT p.id, p.nom, p.prenom, p.classe, p.points, p.found, p.recovery_code, p.created_at,
              (SELECT COUNT(*) FROM devices d WHERE d.player_id = p.id) AS devices,
              (SELECT MAX(last_seen_at) FROM devices d WHERE d.player_id = p.id) AS last_seen_at
         FROM players p ORDER BY p.points DESC, p.reached_at ASC, p.id ASC`,
    ),
    adminPapers: db.prepare(
      `SELECT k.id, k.code, k.school, k.level, k.points, c.created_at AS claimed_at,
              p.prenom, p.nom, p.classe
         FROM codes k LEFT JOIN claims c ON c.code_id = k.id LEFT JOIN players p ON p.id = c.player_id
        ORDER BY k.school, CASE k.level WHEN 'facile' THEN 1 WHEN 'intermediaire' THEN 2 ELSE 3 END, k.points, k.id`,
    ),
    deviceTotals: db.prepare('SELECT COUNT(*) AS c FROM devices'),
  };

  /* ---------- classement (instantané mis en cache) ---------- */

  let cache = null;
  let dirty = true;
  let lastVersion = 0;

  const rankOf = (player) => q.rankOf.get({ points: player.points, reached: player.reached_at, id: player.id }).rank;
  const displayName = (row) => `${row.prenom} ${row.nom}`;

  function invalidate() {
    dirty = true;
    onChange();
  }

  function buildSnapshot() {
    const rows = q.leaderboardRows.all();
    const totals = q.totals.get();
    const levels = {};
    for (const r of q.byLevel.all()) levels[r.level] = { total: r.total, found: r.found };
    lastVersion = Math.max(lastVersion + 1, now());
    const snapshot = {
      v: lastVersion,
      at: now(),
      totals: { ...totals, levels },
      players: rows.map((r, i) => ({
        id: r.id,
        rank: i + 1,
        name: displayName(r),
        classe: r.classe,
        points: r.points,
        found: r.found,
      })),
      feed: q.feed.all().map((f) => ({
        id: f.id,
        playerId: f.player_id,
        name: displayName(f),
        classe: f.classe,
        level: publicLevel(f.level),
        school: publicSchool(f.school)?.short ?? null,
        points: f.points,
        at: f.created_at,
      })),
    };
    return { snapshot, json: JSON.stringify(snapshot) };
  }

  function getSnapshot() {
    if (!cache || dirty) {
      cache = buildSnapshot();
      dirty = false;
    }
    return cache;
  }

  /* ---------- joueurs & appareils ---------- */

  function createDevice(playerId, userAgent, t) {
    const token = newToken();
    q.insertDevice.run(playerId, sha256(token), String(userAgent ?? '').slice(0, 200), t, t);
    return token;
  }

  /**
   * `nonce` (optionnel) est généré par le navigateur. Si la réponse d'une inscription se perd, l'élève
   * renvoie la même requête avec le même nonce : on lui donne un nouvel appareil sur SON profil
   * au lieu d'un « profil déjà existant » sans issue.
   */
  function register(rawIdentity, userAgent, nonce) {
    const identity = parseIdentity(rawIdentity);
    const nonceHash = typeof nonce === 'string' && nonce.length >= 16 && nonce.length <= 80 ? sha256(nonce) : null;
    const t = now();
    const exists = () =>
      new GameError('exists', 409, 'Ce profil existe déjà. Retrouve-le avec ton code de secours.', {
        identity: { prenom: identity.prenom, nom: identity.nom, classe: identity.classe },
      });
    const tx = db.transaction(() => {
      const existing = q.playerByKey.get(identity.key);
      if (existing) {
        if (nonceHash && existing.reg_nonce_hash && safeEqual(nonceHash, existing.reg_nonce_hash)) {
          return { playerId: existing.id, token: createDevice(existing.id, userAgent, t), replay: true };
        }
        throw exists();
      }
      const info = q.insertPlayer.run(identity.key, identity.nom, identity.prenom, identity.classe, newRecoveryCode(), nonceHash, t, t);
      const playerId = Number(info.lastInsertRowid);
      return { playerId, token: createDevice(playerId, userAgent, t), replay: false };
    });
    let created;
    try {
      created = tx.immediate();
    } catch (err) {
      if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') throw exists();
      throw err;
    }
    if (!created.replay) invalidate();
    return { token: created.token, replay: created.replay, profile: getProfile(created.playerId) };
  }

  /** Nouvel appareil pour un profil existant : identité + code de secours. */
  function reconnect(rawIdentity, rawRecovery, userAgent) {
    const identity = parseIdentity(rawIdentity);
    const player = q.playerByKey.get(identity.key);
    const given = normalizeRecovery(rawRecovery);
    const expected = player ? normalizeRecovery(player.recovery_code) : 'x'.repeat(8);
    // comparaison faite même si le joueur n'existe pas : pas de différence de timing
    const ok = safeEqual(given, expected) && player;
    if (!ok) {
      throw new GameError('bad_recovery', 401, 'Profil ou code de secours incorrect.');
    }
    const token = createDevice(player.id, userAgent, now());
    return { token, profile: getProfile(player.id) };
  }

  /** Renvoie { playerId, deviceId } ou null. */
  function authenticate(token) {
    if (!token || typeof token !== 'string' || token.length > 200) return null;
    const row = q.deviceByHash.get(sha256(token));
    if (!row) return null;
    const t = now();
    if (t - row.last_seen_at > LAST_SEEN_REFRESH_MS) q.touchDevice.run(t, row.device_id);
    return { playerId: row.player_id, deviceId: row.device_id };
  }

  function logout(token) {
    if (token) q.deleteDeviceByHash.run(sha256(token));
  }

  function getProfile(playerId) {
    const p = q.playerById.get(playerId);
    if (!p) return null;
    return {
      player: {
        id: p.id,
        prenom: p.prenom,
        nom: p.nom,
        name: displayName(p),
        classe: p.classe,
        points: p.points,
        found: p.found,
        rank: rankOf(p),
        recoveryCode: p.recovery_code,
        devices: q.deviceCount.get(p.id).c,
      },
      claims: q.claimsOfPlayer.all(p.id).map((c) => ({
        id: c.claim_id,
        level: publicLevel(c.level),
        school: publicSchool(c.school),
        points: c.points,
        at: c.created_at,
      })),
    };
  }

  /* ---------- validation d'un code ---------- */

  function claim(playerId, rawCode) {
    const code = normalizeCode(rawCode);
    if (code.length !== CODE_LENGTH) {
      throw new GameError('invalid_format', 400, `Un code fait ${CODE_LENGTH} caractères. Vérifie le papier !`);
    }
    if (!isWellFormed(code)) {
      throw new GameError('unknown_code', 404, "Ce code n'existe pas. Vérifie les caractères.");
    }

    const t = now();
    const tx = db.transaction(() => {
      const paper = q.codeByValue.get(code);
      if (!paper) throw new GameError('unknown_code', 404, "Ce code n'existe pas. Vérifie les caractères.");

      const existing = q.claimByCode.get(paper.id);
      if (existing) {
        if (existing.player_id === playerId) return { paper, alreadyMine: true, previousRank: null };
        // On dit QUAND (pour l'écran « Trop tard ! »), jamais QUI : le refus ne désigne personne.
        throw new GameError('already_claimed', 409, 'Trop tard : quelqu’un a déjà validé ce papier.', { at: existing.created_at });
      }

      const before = q.playerById.get(playerId);
      if (!before) throw new GameError('unauthorized', 401, 'Profil introuvable.');
      const previousRank = rankOf(before);
      q.insertClaim.run(paper.id, playerId, paper.points, t); // UNIQUE(code_id) : verrou « usage unique »
      q.bumpPlayer.run(paper.points, t, playerId);
      return { paper, alreadyMine: false, previousRank };
    });

    const outcome = tx.immediate();
    if (!outcome.alreadyMine) invalidate();

    const player = q.playerById.get(playerId);
    return {
      alreadyMine: outcome.alreadyMine,
      level: publicLevel(outcome.paper.level),
      school: publicSchool(outcome.paper.school),
      points: outcome.paper.points,
      player: {
        points: player.points,
        found: player.found,
        rank: rankOf(player),
        previousRank: outcome.previousRank,
      },
    };
  }

  /* ---------- administration ---------- */

  function adminOverview() {
    const snap = getSnapshot().snapshot;
    return {
      totals: snap.totals,
      schools: q.bySchool.all().map((s) => ({ ...publicSchool(s.school), ...s })),
      devices: q.deviceTotals.get().c,
      fingerprint: fingerprint(readPapers(db)),
    };
  }

  const adminPlayers = () =>
    q.adminPlayers.all().map((p) => ({
      id: p.id,
      name: displayName(p),
      nom: p.nom,
      prenom: p.prenom,
      classe: p.classe,
      points: p.points,
      found: p.found,
      recoveryCode: p.recovery_code,
      devices: p.devices,
      createdAt: p.created_at,
      lastSeenAt: p.last_seen_at,
    }));

  const adminPapers = () =>
    q.adminPapers.all().map((r) => ({
      id: r.id,
      code: formatCode(r.code),
      school: publicSchool(r.school),
      level: publicLevel(r.level),
      points: r.points,
      claimedAt: r.claimed_at,
      claimedBy: r.claimed_at ? { name: displayName(r), classe: r.classe } : null,
    }));

  /** Libère un papier (validation erronée) et recalcule le joueur concerné. */
  function releaseClaim(codeId) {
    const tx = db.transaction(() => {
      const claim = q.claimByCode.get(codeId);
      if (!claim) return false;
      q.deleteClaimByCode.run(codeId);
      q.recomputePlayer.run(claim.player_id);
      return true;
    });
    const released = tx.immediate();
    if (released) invalidate();
    return released;
  }

  /** Supprime un joueur : ses papiers redeviennent disponibles. */
  function deletePlayer(playerId) {
    const changes = q.deletePlayer.run(playerId).changes;
    if (changes) invalidate();
    return changes > 0;
  }

  /** Cellule CSV sûre : guillemets doublés + neutralisation des formules Excel. */
  const csvCell = (value) => {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  function resultsCsv() {
    const lines = [['rang', 'prenom', 'nom', 'classe', 'points', 'papiers_trouves', 'code_de_secours']];
    adminPlayers().forEach((p, i) => lines.push([i + 1, p.prenom, p.nom, p.classe, p.points, p.found, p.recoveryCode]));
    return `﻿${lines.map((l) => l.map(csvCell).join(';')).join('\r\n')}\r\n`;
  }

  function papersCsv() {
    const lines = [['code', 'ecole', 'niveau', 'points', 'trouve', 'par', 'classe']];
    for (const p of adminPapers()) {
      lines.push([p.code, p.school.name, p.level.label, p.points, p.claimedAt ? 'oui' : 'non', p.claimedBy?.name ?? '', p.claimedBy?.classe ?? '']);
    }
    return `﻿${lines.map((l) => l.map(csvCell).join(';')).join('\r\n')}\r\n`;
  }

  return {
    register,
    reconnect,
    authenticate,
    logout,
    getProfile,
    claim,
    getSnapshot,
    adminOverview,
    adminPlayers,
    adminPapers,
    releaseClaim,
    deletePlayer,
    resultsCsv,
    papersCsv,
  };
}
