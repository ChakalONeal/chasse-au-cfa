import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { LEVELS, printList } from './config.js';
import { createWindowLimiter } from './ratelimit.js';

const digest = (value) => createHash('sha256').update(value).digest();

/**
 * API d'administration. Entièrement désactivée (404) tant que ADMIN_TOKEN n'est pas défini.
 * Le jeton voyage dans l'en-tête Authorization: Bearer ; comparaison en temps constant.
 */
export function createAdminRouter({ game, config, now = Date.now }) {
  const router = express.Router();
  const failures = createWindowLimiter({ windowMs: 15 * 60_000, max: 30, now });

  router.use((req, res, next) => {
    if (!config.adminToken) return res.status(404).json({ error: 'not_found', message: 'Admin désactivé.' });
    const header = req.headers.authorization;
    const given = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (timingSafeEqual(digest(given), digest(config.adminToken))) return next();
    const blocked = !failures.hit(req.ip).ok;
    if (blocked) return res.status(429).json({ error: 'rate_limited', message: 'Trop d’essais. Patiente quelques minutes.' });
    return res.status(401).json({ error: 'unauthorized', message: 'Jeton admin invalide.' });
  });

  router.get('/overview', (req, res) => {
    res.json({
      ...game.adminOverview(),
      printList: printList(),
      levels: LEVELS.map((l) => ({ key: l.key, label: l.label, place: l.place, emoji: l.emoji, prizes: l.prizes })),
    });
  });

  router.get('/players', (req, res) => res.json({ players: game.adminPlayers() }));
  router.get('/papers', (req, res) => res.json({ papers: game.adminPapers() }));

  router.post('/papers/:id/release', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad_id', message: 'Identifiant invalide.' });
    res.json({ ok: game.releaseClaim(id) });
  });

  router.delete('/players/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad_id', message: 'Identifiant invalide.' });
    res.json({ ok: game.deletePlayer(id) });
  });

  const csv = (name, body) => (req, res) => {
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
    });
    res.send(body());
  };
  router.get('/export/resultats.csv', csv('chasse-au-cfa-resultats.csv', () => game.resultsCsv()));
  router.get('/export/papiers.csv', csv('chasse-au-cfa-papiers.csv', () => game.papersCsv()));

  return router;
}
