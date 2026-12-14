import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createHub } from '../server/realtime.js';
import { allCodes, makeClock, startServer } from './helpers.js';

const fmt = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

/* ---------------- inscription, cookie, appareils ---------------- */

test('API : inscription → jeton + cookie HttpOnly ; /me fonctionne avec le jeton OU le cookie seul', async () => {
  const s = await startServer();
  try {
    const r = await s.call('POST', '/api/register', { body: { prenom: 'léa', nom: 'martin', classe: 'bts1' } });
    assert.equal(r.status, 201);
    assert.equal(r.json.player.name, 'Léa Martin');
    const cookie = r.headers.get('set-cookie');
    assert.match(cookie, /cfa_token=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Max-Age=31536000/);

    const byToken = await s.call('GET', '/api/me', { token: r.json.token });
    assert.equal(byToken.status, 200);
    assert.equal(byToken.json.player.id, r.json.player.id);

    // « localStorage vidé » : seul le cookie reste
    const byCookie = await s.call('GET', '/api/me', { cookie: `cfa_token=${r.json.token}` });
    assert.equal(byCookie.status, 200);
    assert.equal(byCookie.json.player.id, r.json.player.id);

    // jeton périmé dans le header mais cookie valide : on retombe sur le cookie
    const stale = await s.call('GET', '/api/me', { token: 'perime', cookie: `cfa_token=${r.json.token}` });
    assert.equal(stale.status, 200);

    assert.equal((await s.call('GET', '/api/me')).status, 401);
    assert.equal((await s.call('GET', '/api/me', { token: 'nimportequoi' })).status, 401);
  } finally {
    await s.close();
  }
});

test('API : doublon → 409 exists ; reconnexion par code de secours ; verrouillage après essais ratés', async () => {
  const clock = makeClock();
  const s = await startServer({ now: clock });
  try {
    const me = await s.newPlayer({ prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' });
    const dup = await s.call('POST', '/api/register', { body: { prenom: 'ZOE', nom: 'bernard', classe: 'cap 1' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error, 'exists');
    assert.equal(dup.json.recoveryCode, undefined, 'le code de secours ne doit jamais fuiter');

    const ident = { prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' };
    const ok = await s.call('POST', '/api/reconnect', { body: { ...ident, recoveryCode: me.recoveryCode } });
    assert.equal(ok.status, 200);
    assert.notEqual(ok.json.token, me.token);
    assert.equal((await s.call('GET', '/api/me', { token: me.token })).status, 200, "l'ancien appareil reste valide");
    assert.equal((await s.call('GET', '/api/me', { token: ok.json.token })).status, 200);

    // 5 essais ratés tolérés, puis verrouillage (même avec le bon code !)
    for (let i = 0; i < 6; i += 1) {
      const bad = await s.call('POST', '/api/reconnect', { body: { ...ident, recoveryCode: 'LION-0000' } });
      assert.equal(bad.status, 401, `essai ${i + 1}`);
    }
    const locked = await s.call('POST', '/api/reconnect', { body: { ...ident, recoveryCode: me.recoveryCode } });
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) >= 1);
    clock.tick(31_000);
    const back = await s.call('POST', '/api/reconnect', { body: { ...ident, recoveryCode: me.recoveryCode } });
    assert.equal(back.status, 200);
  } finally {
    await s.close();
  }
});

test('API : inscription rejouée avec le même nonce (réponse perdue) → même profil, pas de 409', async () => {
  const s = await startServer();
  try {
    const body = { prenom: 'Inès', nom: 'Roux', classe: 'BTS2', nonce: 'n'.repeat(24) };
    const a = await s.call('POST', '/api/register', { body });
    const b = await s.call('POST', '/api/register', { body });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal(b.json.player.id, a.json.player.id);
    assert.equal(b.json.player.recoveryCode, a.json.player.recoveryCode);
    assert.equal((await s.call('GET', '/api/leaderboard')).json.players.length, 1);
    const other = await s.call('POST', '/api/register', { body: { ...body, nonce: 'z'.repeat(24) } });
    assert.equal(other.status, 409);
  } finally {
    await s.close();
  }
});

test('API : /me renvoie le jeton (restaure un localStorage vidé quand le cookie survit)', async () => {
  const s = await startServer();
  try {
    const p = await s.newPlayer();
    const viaCookie = await s.call('GET', '/api/me', { cookie: `cfa_token=${p.token}` });
    assert.equal(viaCookie.json.token, p.token);
  } finally {
    await s.close();
  }
});

test('API : des requêtes invalides ou en doublon ne consomment PAS le plafond d’inscription partagé (Wi-Fi de l’école)', async () => {
  const s = await startServer();
  try {
    const existing = await s.newPlayer({ prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' });
    const junk = [];
    for (let i = 0; i < 700; i += 1) {
      junk.push(s.call('POST', '/api/register', { body: i % 2 ? { prenom: '', nom: '', classe: '' } : { prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' } }));
    }
    const results = await Promise.all(junk);
    assert.ok(results.every((r) => [400, 409].includes(r.status)), 'invalides → 400, doublons → 409, jamais 429');
    const legit = await s.call('POST', '/api/register', { body: { prenom: 'Inès', nom: 'Roux', classe: 'BTS2' } });
    assert.equal(legit.status, 201, 'une vraie inscription passe toujours');
    assert.ok(existing.token);
  } finally {
    await s.close();
  }
});

test('API : mauvais codes de secours en masse ne bloquent pas la reconnexion d’un AUTRE élève', async () => {
  const s = await startServer();
  try {
    const victim = await s.newPlayer({ prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
    for (let i = 0; i < 400; i += 1) {
      await s.call('POST', '/api/reconnect', { body: { prenom: `Autre${'abcdefghij'[i % 10]}`, nom: `Eleve${'abcdefghij'[Math.floor(i / 10) % 10]}`, classe: `X${i % 40}`, recoveryCode: 'LION-0000' } });
    }
    const ok = await s.call('POST', '/api/reconnect', { body: { prenom: 'Léa', nom: 'Martin', classe: 'BTS1', recoveryCode: victim.recoveryCode } });
    assert.equal(ok.status, 200);
  } finally {
    await s.close();
  }
});

test('API : le plafond de CRÉATIONS de profils par adresse reste actif (anti-spam du classement)', async () => {
  const s = await startServer();
  try {
    for (let i = 0; i < 600; i += 1) await s.newPlayer();
    const blocked = await s.call('POST', '/api/register', { body: { prenom: 'Trop', nom: 'Tard', classe: 'Z1' } });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  } finally {
    await s.close();
  }
});

test('API : déconnexion retire l’appareil et le cookie', async () => {
  const s = await startServer();
  try {
    const p = await s.newPlayer();
    const out = await s.call('POST', '/api/logout', { token: p.token });
    assert.equal(out.status, 200);
    assert.match(out.headers.get('set-cookie'), /cfa_token=;/);
    assert.equal((await s.call('GET', '/api/me', { token: p.token })).status, 401);
  } finally {
    await s.close();
  }
});

test('API : validations de forme (JSON invalide, trop gros, identité invalide)', async () => {
  const s = await startServer();
  try {
    const bad = await fetch(`${s.base}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    assert.equal(bad.status, 400);
    const big = await s.call('POST', '/api/register', { body: { prenom: 'x'.repeat(5000) } });
    assert.equal(big.status, 413);
    const inv = await s.call('POST', '/api/register', { body: { prenom: '', nom: '', classe: '' } });
    assert.equal(inv.status, 400);
    assert.equal(inv.json.error, 'invalid_identity');
    assert.equal((await s.call('GET', '/api/inconnue')).status, 404);
  } finally {
    await s.close();
  }
});

test('API : en-têtes de sécurité et santé', async () => {
  const s = await startServer();
  try {
    const home = await s.call('GET', '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.doesNotMatch(home.headers.get('content-security-policy'), /unsafe-inline/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-powered-by'), null);
    const h = await s.call('GET', '/healthz');
    assert.deepEqual(h.json, { ok: true, live: 0 });
    assert.equal((await s.call('GET', '/api/leaderboard')).headers.get('cache-control'), 'no-store');
  } finally {
    await s.close();
  }
});

/* ---------------- validation de codes ---------------- */

test('API : validation → points, niveau, rang ; rejouer = idempotent ; autre joueur = 409', async () => {
  const s = await startServer();
  try {
    const [a, b] = [await s.newPlayer(), await s.newPlayer()];
    const paper = allCodes(s.db).find((c) => c.level === 'intermediaire' && c.points === 60);

    const r = await s.call('POST', '/api/claim', { token: a.token, body: { code: fmt(paper.code).toLowerCase() } });
    assert.equal(r.status, 200);
    assert.equal(r.json.points, 60);
    assert.equal(r.json.level.key, 'intermediaire');
    assert.equal(r.json.player.points, 60);
    assert.equal(r.json.player.rank, 1);
    assert.equal(r.json.player.previousRank, 1);

    const again = await s.call('POST', '/api/claim', { token: a.token, body: { code: paper.code } });
    assert.equal(again.status, 200);
    assert.equal(again.json.alreadyMine, true);
    assert.equal(again.json.player.points, 60);

    const stolen = await s.call('POST', '/api/claim', { token: b.token, body: { code: paper.code } });
    assert.equal(stolen.status, 409);
    assert.equal(stolen.json.error, 'already_claimed');
    assert.equal(JSON.stringify(stolen.json).includes(a.name), false, "ne révèle pas qui a le papier");
    assert.equal(typeof stolen.json.at, 'number', "dit QUAND il a été pris (écran « Trop tard ! »)");

    assert.equal((await s.call('POST', '/api/claim', { body: { code: paper.code } })).status, 401);
    assert.equal((await s.call('POST', '/api/claim', { token: a.token, body: { code: 'zz' } })).status, 400);
    assert.equal((await s.call('POST', '/api/claim', { token: a.token, body: {} })).status, 400);
    assert.equal((await s.call('POST', '/api/claim', { token: a.token, body: { code: { $ne: 1 } } })).status, 400);
  } finally {
    await s.close();
  }
});

test('API : 50 élèves valident EN MÊME TEMPS le même code → un seul gagnant', async () => {
  const s = await startServer();
  try {
    const players = [];
    for (let i = 0; i < 50; i += 1) players.push(await s.newPlayer());
    const { code } = allCodes(s.db)[10];
    const results = await Promise.all(players.map((p) => s.call('POST', '/api/claim', { token: p.token, body: { code } })));
    const winners = results.filter((r) => r.status === 200);
    assert.equal(winners.length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 49);
    assert.equal(s.db.prepare('SELECT COUNT(*) c FROM claims').get().c, 1);
    assert.equal(s.db.prepare('SELECT SUM(points) s FROM players').get().s, allCodes(s.db)[10].points);
  } finally {
    await s.close();
  }
});

test('API : 30 élèves se disputent les 80 papiers (chacun tenté 3 fois) → 80 succès, 2 500 points exactement', async () => {
  const s = await startServer();
  try {
    const players = [];
    for (let i = 0; i < 30; i += 1) players.push(await s.newPlayer());
    const codes = allCodes(s.db);
    const attempts = [];
    codes.forEach((paper, i) => {
      for (let k = 0; k < 3; k += 1) {
        const p = players[(i * 7 + k * 11) % players.length];
        attempts.push(s.call('POST', '/api/claim', { token: p.token, body: { code: paper.code } }));
      }
    });
    const results = await Promise.all(attempts);
    assert.ok(results.every((r) => [200, 409].includes(r.status)), 'aucune erreur serveur / limitation inattendue');
    const wins = results.filter((r) => r.status === 200 && !r.json.alreadyMine);
    assert.equal(wins.length, 80);
    assert.equal(s.db.prepare('SELECT SUM(points) s FROM players').get().s, 2500);
    assert.equal(s.db.prepare('SELECT SUM(found) s FROM players').get().s, 80);
    assert.equal(s.db.prepare('SELECT COUNT(DISTINCT code_id) c FROM claims').get().c, 80);
  } finally {
    await s.close();
  }
});

test('API : trop de mauvais codes → frein progressif, un bon code remet à zéro', async () => {
  const clock = makeClock();
  const s = await startServer({ now: clock });
  try {
    const p = await s.newPlayer();
    for (let i = 0; i < 9; i += 1) {
      const r = await s.call('POST', '/api/claim', { token: p.token, body: { code: 'AAAAAAAA' } });
      assert.equal(r.status, 404, `essai ${i + 1}`);
    }
    const blocked = await s.call('POST', '/api/claim', { token: p.token, body: { code: allCodes(s.db)[0].code } });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.ok(blocked.json.retryAfterMs > 0);

    clock.tick(5_001);
    const ok = await s.call('POST', '/api/claim', { token: p.token, body: { code: allCodes(s.db)[0].code } });
    assert.equal(ok.status, 200);
    // compteur remis à zéro : à nouveau 8 fautes de frappe tolérées
    for (let i = 0; i < 8; i += 1) {
      assert.equal((await s.call('POST', '/api/claim', { token: p.token, body: { code: 'BBBBBBBB' } })).status, 404);
    }
  } finally {
    await s.close();
  }
});

test('API : le frein est PAR ÉLÈVE (le Wi-Fi partagé de l’école ne bloque pas les autres)', async () => {
  const s = await startServer();
  try {
    const [noisy, calm] = [await s.newPlayer(), await s.newPlayer()];
    for (let i = 0; i < 12; i += 1) await s.call('POST', '/api/claim', { token: noisy.token, body: { code: 'AAAAAAAA' } });
    assert.equal((await s.call('POST', '/api/claim', { token: noisy.token, body: { code: 'AAAAAAAA' } })).status, 429);
    const ok = await s.call('POST', '/api/claim', { token: calm.token, body: { code: allCodes(s.db)[0].code } });
    assert.equal(ok.status, 200);
  } finally {
    await s.close();
  }
});

/* ---------------- classement & temps réel ---------------- */

/** Lit le flux SSE ; `until(prédicat)` renvoie tous les instantanés reçus jusqu'à ce que le prédicat soit vrai. */
async function openStream(base, { timeoutMs = 5000 } = {}) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/stream`, { signal: ctrl.signal });
  assert.equal(res.headers.get('content-type').split(';')[0], 'text/event-stream');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const received = [];
  let buffer = '';
  let pendingRead = null; // une seule lecture en attente : abandonner un read() ferait perdre le chunk suivant
  return {
    received,
    async until(predicate) {
      const deadline = Date.now() + timeoutMs;
      while (!received.some(predicate)) {
        if (Date.now() > deadline) assert.fail(`condition jamais atteinte (${received.length} instantané(s) reçus)`);
        pendingRead ??= reader.read();
        const result = await Promise.race([
          pendingRead,
          new Promise((resolve) => setTimeout(() => resolve(null), 250)),
        ]);
        if (!result) continue; // rien de neuf, la lecture reste en attente
        pendingRead = null;
        const { value, done } = result;
        if (done) assert.fail('flux fermé');
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const data = block.split('\n').find((l) => l.startsWith('data: '));
          if (block.includes('event: snapshot') && data) received.push(JSON.parse(data.slice(6)));
        }
      }
      return received;
    },
    stop: () => ctrl.abort(),
  };
}

test('temps réel : le flux envoie un instantané à la connexion puis à chaque changement', async () => {
  const s = await startServer();
  try {
    const a = await s.newPlayer();
    const stream = await openStream(s.base);
    await stream.until((snap) => snap.players.length === 1);

    await s.newPlayer(); // nouvel inscrit → classement mis à jour
    await stream.until((snap) => snap.players.length === 2);

    const paper = allCodes(s.db).find((p) => p.points === 85);
    await s.call('POST', '/api/claim', { token: a.token, body: { code: paper.code } });
    await stream.until((snap) => snap.players[0]?.points === 85);
    stream.stop();

    const last = stream.received.at(-1);
    assert.equal(last.players[0].id, a.id);
    assert.equal(last.totals.found, 1);
    assert.equal(last.feed[0].points, 85);
    assert.ok(stream.received.every((snap, i) => i === 0 || snap.v > stream.received[i - 1].v), 'versions strictement croissantes');
  } finally {
    await s.close();
  }
});

test('temps réel : les rafales sont regroupées (≤ 1 instantané / intervalle)', async () => {
  const writes = [];
  const fakeRes = Object.assign(new EventEmitter(), {
    writableLength: 0,
    writeHead() {},
    write(chunk) {
      writes.push(chunk);
      return true;
    },
    end() {
      this.ended = true;
    },
  });
  const hub = createHub({ getSnapshot: () => ({ json: '{"v":1}' }), minIntervalMs: 60, heartbeatMs: 10_000 });
  hub.addClient(new EventEmitter(), fakeRes);
  assert.equal(writes.length, 1); // instantané initial
  for (let i = 0; i < 200; i += 1) hub.publish();
  await new Promise((r) => setTimeout(r, 200));
  const snapshots = writes.filter((w) => w.includes('event: snapshot')).length;
  assert.ok(snapshots >= 2 && snapshots <= 3, `200 changements → ${snapshots - 1} diffusion(s)`);
  hub.close();
});

test('temps réel : un client trop lent est déconnecté sans gêner les autres', async () => {
  const mk = () =>
    Object.assign(new EventEmitter(), {
      writableLength: 0,
      writeHead() {},
      write() {
        return true;
      },
      end() {
        this.ended = true;
      },
    });
  const slow = mk();
  const fast = mk();
  const hub = createHub({ getSnapshot: () => ({ json: '{}' }), minIntervalMs: 10, maxBufferedBytes: 1000, heartbeatMs: 10_000 });
  hub.addClient(new EventEmitter(), slow);
  hub.addClient(new EventEmitter(), fast);
  slow.writableLength = 5000;
  hub.publish();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(slow.ended, true);
  assert.equal(fast.ended, undefined);
  assert.equal(hub.size, 1);
  hub.close();
});

test('LIVE_MODE=poll : pas de flux (204), le classement annonce le mode « poll »', async () => {
  const s = await startServer({ env: { LIVE_MODE: 'poll' } });
  try {
    const stream = await fetch(`${s.base}/api/stream`);
    assert.equal(stream.status, 204);
    assert.equal(s.hub.size, 0);
    const lb = await s.call('GET', '/api/leaderboard');
    assert.equal(lb.headers.get('x-live-mode'), 'poll');
  } finally {
    await s.close();
  }
});

test('mode par défaut : le classement annonce « stream »', async () => {
  const s = await startServer();
  try {
    assert.equal((await s.call('GET', '/api/leaderboard')).headers.get('x-live-mode'), 'stream');
  } finally {
    await s.close();
  }
});

test('classement public accessible sans compte', async () => {
  const s = await startServer();
  try {
    await s.newPlayer();
    const r = await s.call('GET', '/api/leaderboard');
    assert.equal(r.status, 200);
    assert.equal(r.json.players.length, 1);
    assert.equal(r.json.totals.papers, 80);
    assert.equal(r.json.players[0].recoveryCode, undefined, 'aucun secret dans le classement public');
  } finally {
    await s.close();
  }
});

/* ---------------- admin ---------------- */

test('admin : désactivé (404) sans ADMIN_TOKEN, y compris la page', async () => {
  const s = await startServer();
  try {
    assert.equal((await s.call('GET', '/api/admin/overview')).status, 404);
    assert.equal((await s.call('GET', '/api/admin/overview', { token: 'x' })).status, 404);
    assert.equal((await s.call('GET', '/admin/')).status, 404);
  } finally {
    await s.close();
  }
});

test('admin : jeton requis, vue d’ensemble, joueurs, papiers, libération, CSV', async () => {
  const s = await startServer({ env: { ADMIN_TOKEN: 'jeton-secret-123' } });
  try {
    const admin = 'jeton-secret-123';
    assert.equal((await s.call('GET', '/api/admin/overview')).status, 401);
    assert.equal((await s.call('GET', '/api/admin/overview', { token: 'faux' })).status, 401);
    assert.equal((await s.call('GET', '/admin/')).status, 200);

    const p = await s.newPlayer({ prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
    const paper = allCodes(s.db)[0];
    await s.call('POST', '/api/claim', { token: p.token, body: { code: paper.code } });

    const overview = await s.call('GET', '/api/admin/overview', { token: admin });
    assert.equal(overview.status, 200);
    assert.equal(overview.json.totals.found, 1);
    assert.equal(overview.json.printList.length, 9);
    assert.equal(overview.json.printList.reduce((a, r) => a + r.quantity, 0), 80);
    assert.equal(overview.json.schools.length, 2);

    const players = await s.call('GET', '/api/admin/players', { token: admin });
    assert.equal(players.json.players[0].recoveryCode, p.recoveryCode);

    const papers = await s.call('GET', '/api/admin/papers', { token: admin });
    assert.equal(papers.json.papers.length, 80);
    const claimed = papers.json.papers.find((x) => x.claimedBy);
    assert.equal(claimed.claimedBy.name, 'Léa Martin');
    assert.equal(claimed.code, fmt(paper.code));

    const csv = await s.call('GET', '/api/admin/export/resultats.csv', { token: admin });
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.text, /Léa/);
    assert.equal((await s.call('GET', '/api/admin/export/papiers.csv', { token: admin })).status, 200);

    const released = await s.call('POST', `/api/admin/papers/${claimed.id}/release`, { token: admin });
    assert.deepEqual(released.json, { ok: true });
    assert.equal((await s.call('GET', '/api/me', { token: p.token })).json.player.points, 0);

    assert.equal((await s.call('DELETE', `/api/admin/players/${p.id}`, { token: admin })).json.ok, true);
    assert.equal((await s.call('GET', '/api/me', { token: p.token })).status, 401);
    assert.equal((await s.call('POST', '/api/admin/papers/abc/release', { token: admin })).status, 400);
  } finally {
    await s.close();
  }
});

test('admin : trop d’essais de jeton → 429', async () => {
  const s = await startServer({ env: { ADMIN_TOKEN: 'bon' } });
  try {
    let last;
    for (let i = 0; i < 32; i += 1) last = await s.call('GET', '/api/admin/overview', { token: `mauvais${i}` });
    assert.equal(last.status, 429);
  } finally {
    await s.close();
  }
});
