import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GameError, createGame, parseIdentity } from './game.js';
import { createHub } from './realtime.js';
import { createFailureGate, createWindowLimiter } from './ratelimit.js';
import { createAdminRouter } from './admin.js';

const DEFAULT_PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
export const TOKEN_COOKIE = 'cfa_token';
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function readBearer(req) {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/**
 * Construit l'application. Rien ne s'écoute ici : index.js (ou les tests) décide.
 * @returns {{ app: import('express').Express, game: ReturnType<typeof createGame>, hub: ReturnType<typeof createHub>, close: () => void }}
 */
export function createApp({ db, config, now = Date.now, publicDir = DEFAULT_PUBLIC_DIR, log = () => {} }) {
  const hub = createHub({ getSnapshot: () => game.getSnapshot(), maxClients: config.maxStreamClients, now });
  const game = createGame(db, { now, onChange: () => hub.publish() });

  // Anti-abus. Tout le CFA partage la même adresse IP (Wi-Fi de l'école) : un compteur par IP peut donc être
  // épuisé par UN élève pour bloquer tous les autres. D'où :
  //  - validation de code et reconnexion : compteurs par profil / par identité, jamais par IP ;
  //  - inscription : le plafond par IP ne compte que les profils RÉELLEMENT créés (anti-spam du classement),
  //    pas les requêtes invalides ni les doublons, qui ne coûtent rien et ne doivent pas bloquer l'école.
  const registerFlood = createWindowLimiter({ windowMs: 60_000, max: 600, now });
  const claimFlood = createWindowLimiter({ windowMs: 60_000, max: 60, now });
  const claimGate = createFailureGate({ free: 8, baseMs: 5_000, maxMs: 60_000, now });
  const reconnectGate = createFailureGate({ free: 5, baseMs: 30_000, maxMs: 10 * 60_000, resetMs: 30 * 60_000, now });
  const limiters = [registerFlood, claimFlood, claimGate, reconnectGate];

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('etag', 'strong');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', // caméra : scanner le QR code des tickets
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '2kb' }));

  /* ----- authentification par appareil ----- */

  const auth =
    (required = true) =>
    (req, res, next) => {
      const candidates = [readBearer(req), readCookie(req, TOKEN_COOKIE)].filter(Boolean);
      for (const token of candidates) {
        const found = game.authenticate(token);
        if (found) {
          req.auth = { ...found, token };
          return next();
        }
      }
      if (!required) return next();
      return res.status(401).json({ error: 'unauthorized', message: 'Appareil non reconnu. Retrouve ton profil avec ton code de secours.' });
    };

  const setDeviceCookie = (req, res, token) =>
    res.cookie(TOKEN_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: COOKIE_MAX_AGE_MS, path: '/' });

  const tooMany = (res, retryAfterMs, message) => {
    res.set('Retry-After', String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
    return res.status(429).json({ error: 'rate_limited', retryAfterMs, message });
  };

  /* ----- santé ----- */

  app.get('/healthz', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, live: hub.size });
  });

  // L'horloge du serveur fait foi, pas celle des téléphones. Inscription possible avant l'ouverture,
  // mais aucune validation de ticket ne doit modifier la base avant l'heure.
  const openingStatus = () => {
    const serverTime = now();
    const opensAt = config.opensAt ?? null;
    return { open: opensAt === null || serverTime >= opensAt, opensAt, serverTime };
  };
  app.get('/api/status', (req, res) => res.json(openingStatus()));

  /* ----- API élèves ----- */

  app.post('/api/register', (req, res) => {
    // Le plafond ne bloque que si l'adresse a déjà CRÉÉ 600 profils dans la minute ; seule une création réussie le fait avancer.
    const budget = registerFlood.peek(req.ip);
    if (!budget.ok) return tooMany(res, budget.retryAfterMs, 'Beaucoup d’inscriptions en même temps ! Réessaie dans une minute.');
    const out = game.register(req.body, req.get('user-agent'), req.body?.nonce); // 400 / 409 : rien n'est compté
    if (!out.replay) registerFlood.hit(req.ip);
    setDeviceCookie(req, res, out.token);
    res.status(201).json({ token: out.token, ...out.profile, snapshot: game.getSnapshot().snapshot });
  });

  app.post('/api/reconnect', (req, res) => {
    // Pas de plafond par IP ici (voir plus haut) : le frein par identité ci-dessous borne déjà les essais de code de secours.
    const { key } = parseIdentity(req.body);
    const gate = reconnectGate.check(key);
    if (!gate.ok) return tooMany(res, gate.retryAfterMs, 'Trop d’essais. Patiente un instant avant de réessayer.');
    try {
      const out = game.reconnect(req.body, req.body?.recoveryCode, req.get('user-agent'));
      reconnectGate.success(key);
      setDeviceCookie(req, res, out.token);
      return res.json({ token: out.token, ...out.profile, snapshot: game.getSnapshot().snapshot });
    } catch (err) {
      if (err instanceof GameError && err.code === 'bad_recovery') reconnectGate.fail(key);
      throw err;
    }
  });

  app.post('/api/logout', auth(false), (req, res) => {
    if (req.auth) game.logout(req.auth.token);
    res.clearCookie(TOKEN_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/me', auth(), (req, res) => {
    const profile = game.getProfile(req.auth.playerId);
    if (!profile) return res.status(401).json({ error: 'unauthorized', message: 'Profil introuvable.' });
    // on (ré)installe le cookie : un appareil qui n'avait que le localStorage retrouve son double filet
    setDeviceCookie(req, res, req.auth.token);
    res.json({ token: req.auth.token, ...profile, snapshot: game.getSnapshot().snapshot });
  });

  app.post('/api/claim', auth(), (req, res) => {
    const status = openingStatus();
    if (!status.open) {
      return res.status(423).json({
        error: 'not_open',
        message: 'La chasse n’est pas encore ouverte. Garde ton ticket et réessaie à 8h30.',
        opensAt: status.opensAt,
      });
    }
    const playerId = req.auth.playerId;
    if (!claimFlood.hit(playerId).ok) return tooMany(res, 30_000, 'Doucement ! Réessaie dans quelques secondes.');
    const gate = claimGate.check(playerId);
    if (!gate.ok) return tooMany(res, gate.retryAfterMs, 'Trop d’essais ratés. Respire, puis réessaie.');
    try {
      const result = game.claim(playerId, req.body?.code);
      claimGate.success(playerId);
      return res.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof GameError && (err.code === 'unknown_code' || err.code === 'already_claimed')) {
        claimGate.fail(playerId);
      }
      throw err;
    }
  });

  const liveMode = config.liveMode ?? 'stream';

  app.get('/api/leaderboard', (req, res) => {
    res.set('X-Live-Mode', liveMode); // le navigateur sait s'il doit écouter le flux ou relire régulièrement
    res.type('json').send(game.getSnapshot().json);
  });

  app.get('/api/stream', (req, res) => {
    if (liveMode === 'poll') return res.status(204).end(); // 204 : EventSource s'arrête sans réessayer
    hub.addClient(req, res);
  });

  /* ----- admin ----- */

  app.use('/admin', (req, res, next) => (config.adminToken ? next() : res.status(404).type('text').send('Not found')));
  app.use('/api/admin', createAdminRouter({ game, config, now }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found', message: 'Route inconnue.' }));

  /* ----- fichiers statiques ----- */

  // Décodeur de QR code (jsQR, Apache-2.0) pour le scanner de tickets, servi depuis node_modules.
  const jsqrFile = createRequire(import.meta.url).resolve('jsqr/dist/jsQR.js');
  app.get('/vendor/jsQR.js', (req, res) => {
    res.set('Cache-Control', 'public, max-age=86400');
    res.type('application/javascript').sendFile(jsqrFile);
  });


  app.use(
    express.static(publicDir, {
      setHeaders(res, file) {
        if (file.endsWith('.woff2')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
        else res.set('Cache-Control', 'no-cache'); // HTML/JS/CSS : toujours revalidés (ETag), jamais périmés
      },
    }),
  );

  /* ----- erreurs ----- */

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof GameError) {
      return res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
    }
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too_large', message: 'Requête trop volumineuse.' });
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      return res.status(400).json({ error: 'bad_json', message: 'Requête illisible.' });
    }
    log('error', { path: req.path, message: err?.message, stack: err?.stack });
    return res.status(500).json({ error: 'server_error', message: 'Oups, petit souci de notre côté. Réessaie dans un instant.' });
  });

  function close() {
    hub.close();
    for (const l of limiters) l.stop();
  }

  return { app, game, hub, close };
}
