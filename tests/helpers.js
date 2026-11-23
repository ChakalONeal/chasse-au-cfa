import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { seedCodes } from '../server/papers.js';
import { loadConfig } from '../server/config.js';
import { openDb } from '../server/db.js';

/** 0→a, 1→b … 26→ba : suffixe alphabétique (les noms ne contiennent pas de chiffres). */
export const alpha = (n) => {
  let out = '';
  let v = n;
  do {
    out = String.fromCharCode(97 + (v % 26)) + out;
    v = Math.floor(v / 26);
  } while (v > 0);
  return out;
};

/** Horloge pilotable, pour tester le départage et les temporisations sans attendre. */
export function makeClock(start = 1_800_000_000_000) {
  let t = start;
  const now = () => t;
  now.tick = (ms = 1) => {
    t += ms;
    return t;
  };
  return now;
}

export function tempDir(prefix = 'cfa-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Base en mémoire, papiers créés. */
export function memoryDb() {
  const db = openDb(':memory:');
  seedCodes(db);
  return db;
}

/** Tous les codes (valeur brute) d'une base, du moins au plus précieux. */
export function allCodes(db) {
  return db.prepare('SELECT * FROM codes ORDER BY points, id').all();
}

/** Démarre l'application complète sur un port libre. */
export async function startServer({ env = {}, now, file } = {}) {
  const dataDir = file ? path.dirname(file) : tempDir();
  const config = { ...loadConfig({ DATA_DIR: dataDir, PORT: '0', ...env }), trustProxy: false };
  const db = openDb(file ?? ':memory:');
  seedCodes(db);
  const built = createApp({ db, config, now, publicDir: path.join(import.meta.dirname, '..', 'public') });
  const server = await new Promise((resolve) => {
    const s = built.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, { body, token, cookie, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (token) h.authorization = `Bearer ${token}`;
    if (cookie) h.cookie = cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* pas du JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  let seq = 0;
  /** Inscrit un joueur et renvoie { token, id, recoveryCode }. Les noms n'acceptent pas de chiffres. */
  async function newPlayer(extra = {}) {
    seq += 1;
    const r = await call('POST', '/api/register', {
      body: { prenom: `Joueur${alpha(seq)}`, nom: `Test${alpha(seq * 3)}`, classe: `CLASSE ${seq % 7}`, ...extra },
    });
    if (r.status !== 201) throw new Error(`inscription impossible : ${r.status} ${r.text}`);
    return { token: r.json.token, id: r.json.player.id, recoveryCode: r.json.player.recoveryCode, name: r.json.player.name };
  }

  async function close() {
    built.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  return { ...built, db, base, call, newPlayer, close, config };
}
