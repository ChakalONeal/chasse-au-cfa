// Test de charge : le VRAI serveur (processus séparé, base temporaire), N joueurs simultanés.
//   npm run load                      (150 joueurs)
//   LOAD_PLAYERS=300 npm run load
//
// Scénario : les joueurs s'inscrivent (sur quelques secondes), ouvrent le classement en direct (SSE) et
// rafraîchissent leur profil en continu. Puis deux phases de validation des 80 codes, chaque code étant
// toujours disputé par plusieurs joueurs à la fois :
//   · RYTHME RÉALISTE : la moitié des codes, tentatives étalées dans le temps → seuil de latence p95 ;
//   · RAFALE EXTRÊME  : l'autre moitié, toutes les tentatives dans la MÊME milliseconde → exactitude
//     absolue et écoulement rapide (ce pire cas mesure surtout la file d'attente, pas le trafic réel).
// On vérifie ensuite : aucun doublon, aucune perte, aucun 5xx, tous les écrans en direct identiques.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const N = Number(process.env.LOAD_PLAYERS ?? 150);
const RIVALS_PACED = 3; // joueurs qui tentent chaque code (étalés dans le temps)
const RIVALS_BURST = 5; // joueurs qui tentent chaque code dans la même milliseconde
const PACED_WINDOW_MS = 12_000;
const BURST_MAX_MS = Number(process.env.LOAD_BURST_MAX_MS ?? 2000);
const P95_LIMIT_MS = Number(process.env.LOAD_P95_MS ?? 200);
const ADMIN = 'load-admin-token';
const root = path.join(import.meta.dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfa-load-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alpha = (n) => {
  let out = '';
  let v = n;
  do {
    out = String.fromCharCode(97 + (v % 26)) + out;
    v = Math.floor(v / 26);
  } while (v > 0);
  return out;
};
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

/* ---------- démarrage du vrai serveur ---------- */
const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_TOKEN: ADMIN, TRUST_PROXY: 'false' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
const port = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`le serveur n'a pas démarré :\n${serverLog}`)), 15_000);
  server.stdout.on('data', (chunk) => {
    serverLog += chunk;
    const m = /"port":(\d+)/.exec(serverLog);
    if (m) {
      clearTimeout(timer);
      resolve(Number(m[1]));
    }
  });
  server.stderr.on('data', (chunk) => {
    serverLog += chunk;
  });
  server.on('exit', (code) => reject(new Error(`serveur arrêté (${code}) :\n${serverLog}`)));
});
const base = `http://127.0.0.1:${port}`;
const rss = () => {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${server.pid}/status`, 'utf8'))[1]) / 1024;
  } catch {
    return NaN;
  }
};

/* ---------- mesures ---------- */
const lat = {};
let phase = 'paced'; // 'paced' | 'burst'
const stats = { http5xx: 0, networkErrors: 0, unexpected: [] };
async function call(kind, method, url, { token, body, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (admin) headers.authorization = `Bearer ${ADMIN}`;
  const t0 = performance.now();
  try {
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    if (kind) (lat[phase === 'burst' && kind !== 'register' ? `${kind} (rafale)` : kind] ??= []).push(performance.now() - t0);
    if (res.status >= 500) stats.http5xx += 1;
    return { status: res.status, json };
  } catch (err) {
    stats.networkErrors += 1;
    stats.unexpected.push(`${method} ${url}: ${err.message}`);
    return { status: 0, json: null };
  }
}
const pct = (list, p) => {
  if (list.length === 0) return NaN;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures += 1;
  console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
};

try {
  console.log(`Chasse au CFA — test de charge : ${N} joueurs, ${N} flux en direct (serveur sur :${port})\n`);
  const papers = (await call(null, 'GET', '/api/admin/papers', { admin: true })).json.papers;
  const codes = papers.map((p) => ({ id: p.id, code: p.code, points: p.points }));
  const totalPoints = codes.reduce((a, c) => a + c.points, 0);

  /* 1. inscriptions : tout le monde arrive dans les 3 premières secondes (début de l'événement) */
  const t0 = performance.now();
  const players = await Promise.all(
    Array.from({ length: N }, async (_, i) => {
      await sleep(rnd() * 3000);
      const r = await call('register', 'POST', '/api/register', {
        body: { prenom: `Joueur${alpha(i)}`, nom: `Charge${alpha(i * 7)}`, classe: `CLASSE ${i % 12}`, nonce: `nonce-load-${i}-`.padEnd(24, 'x') },
      });
      if (r.status !== 201) stats.unexpected.push(`inscription ${i}: ${r.status}`);
      return { i, token: r.json?.token, id: r.json?.player.id };
    }),
  );
  console.log(`1. ${N} inscriptions étalées sur ~3 s, terminées en ${(performance.now() - t0).toFixed(0)} ms`);
  check(players.every((p) => p.token), 'toutes les inscriptions réussies');

  /* 2. N flux « en direct » ouverts en même temps */
  const clients = players.map((p) => ({ lastV: 0, regressions: 0, duplicates: 0, snapshots: 0, last: null, p }));
  const ctrl = new AbortController();
  await Promise.all(
    clients.map(async (c) => {
      const res = await fetch(`${base}/api/stream`, { signal: ctrl.signal }).catch(() => null);
      if (!res?.ok) return;
      (async () => {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const block = buf.slice(0, i);
              buf = buf.slice(i + 2);
              const line = block.split('\n').find((l) => l.startsWith('data: '));
              if (!line) continue;
              const snap = JSON.parse(line.slice(6));
              if (snap.v < c.lastV) c.regressions += 1; // recul réel : jamais acceptable
              else if (snap.v === c.lastV) c.duplicates += 1; // même instantané renvoyé : inoffensif, le client l'ignore
              c.lastV = snap.v;
              c.snapshots += 1;
              c.last = snap;
            }
          }
        } catch {
          /* flux coupé en fin de test */
        }
      })();
    }),
  );
  await sleep(500);
  console.log(`2. ${clients.filter((c) => c.snapshots > 0).length}/${N} flux en direct connectés (RSS serveur ${rss().toFixed(0)} Mo)`);
  check(clients.every((c) => c.snapshots > 0), 'tous les flux ont reçu un premier classement');

  /* 3. rafraîchissements continus pendant toute la phase de validation */
  let refreshing = true;
  const refreshers = players.map(async (p) => {
    while (refreshing) {
      await call('me', 'GET', '/api/me', { token: p.token });
      if (rnd() < 0.3) await call('leaderboard', 'GET', '/api/leaderboard');
      await sleep(700 + rnd() * 600);
    }
  });

  /* 4a. rythme réaliste : la moitié des codes, tentatives étalées sur PACED_WINDOW_MS */
  const half = Math.floor(codes.length / 2);
  const pacedCodes = codes.slice(0, half);
  const burstCodes = codes.slice(half);
  const rivalsFor = (n) => shuffle([...players]).slice(0, n);

  const t1 = performance.now();
  const pacedResults = await Promise.all(
    pacedCodes.flatMap((c) =>
      rivalsFor(RIVALS_PACED).map(async (p) => {
        await sleep(rnd() * PACED_WINDOW_MS);
        return call('claim', 'POST', '/api/claim', { token: p.token, body: { code: c.code } });
      }),
    ),
  );
  const pacedMs = performance.now() - t1;
  console.log(`4a. rythme réaliste : ${pacedResults.length} validations étalées sur ${(pacedMs / 1000).toFixed(1)} s`);

  /* 4b. rafale extrême : l'autre moitié, toutes les tentatives dans la même milliseconde */
  phase = 'burst';
  const burstAttempts = shuffle(burstCodes.flatMap((c) => rivalsFor(RIVALS_BURST).map((p) => ({ p, c }))));
  const t2 = performance.now();
  const burstResults = await Promise.all(burstAttempts.map(({ p, c }) => call('claim', 'POST', '/api/claim', { token: p.token, body: { code: c.code } })));
  const burstMs = performance.now() - t2;
  const results = [...pacedResults, ...burstResults];
  const won = results.filter((r) => r.status === 200 && !r.json.alreadyMine);
  const refused = results.filter((r) => r.status === 409);
  const other = results.filter((r) => ![200, 409].includes(r.status));
  console.log(`4b. rafale extrême : ${burstResults.length} validations dans la même milliseconde, écoulées en ${burstMs.toFixed(0)} ms`);
  console.log(`    total : ${won.length} réussies, ${refused.length} refusées (déjà pris), ${other.length} autres`);

  /* 5. on laisse les flux finir de converger, puis on vérifie tout */
  await sleep(1500);
  refreshing = false;
  await Promise.all(refreshers);
  const papersAfter = (await call(null, 'GET', '/api/admin/papers', { admin: true })).json.papers;
  const playersAfter = (await call(null, 'GET', '/api/admin/players', { admin: true })).json.players;
  const health = await call(null, 'GET', '/healthz');

  console.log('\nVérifications');
  check(won.length === codes.length, `exactement ${codes.length} validations réussies (une par papier)`, `${won.length}`);
  check(papersAfter.every((p) => p.claimedAt), 'les 80 papiers sont marqués trouvés');
  const claimedBy = papersAfter.map((p) => p.claimedBy?.name).filter(Boolean);
  check(claimedBy.length === codes.length, 'chaque papier a UN seul propriétaire');
  const sumPoints = playersAfter.reduce((a, p) => a + p.points, 0);
  check(sumPoints === totalPoints, `somme des points des joueurs = ${totalPoints}`, `${sumPoints}`);
  check(playersAfter.reduce((a, p) => a + p.found, 0) === codes.length, 'somme des papiers trouvés = 80');
  check(other.length === 0, 'aucune réponse inattendue (ni 429, ni 4xx autre que « déjà pris »)', other.length ? JSON.stringify(other.slice(0, 2).map((o) => o.status)) : '');
  check(stats.http5xx === 0, 'aucune erreur 5xx', `${stats.http5xx}`);
  check(stats.networkErrors === 0, 'aucune erreur réseau', stats.unexpected.slice(0, 2).join(' | '));
  check(health.status === 200, 'le serveur répond toujours à /healthz');

  const converged = clients.filter((c) => c.last?.totals.found === codes.length && c.last.totals.points === totalPoints);
  check(converged.length === N, `les ${N} écrans en direct affichent le même résultat final (80 papiers, ${totalPoints} pts)`, `${converged.length}/${N}`);
  check(clients.every((c) => c.regressions === 0), 'aucun classement en direct reçu « à rebours »');
  const dupes = clients.reduce((a, c) => a + c.duplicates, 0);
  console.log(`  · ${dupes} instantané(s) en double reçus au total (renvoi du même classement : ignoré par le client)`);
  const board = playersAfter.map((p) => p.points);
  const liveBoard = converged[0]?.last.players.map((p) => p.points) ?? [];
  check(JSON.stringify(board) === JSON.stringify(liveBoard), 'le classement en direct = le classement en base');
  const avgSnaps = clients.reduce((a, c) => a + c.snapshots, 0) / N;
  console.log(`  · ${avgSnaps.toFixed(1)} instantanés reçus par écran en moyenne (regroupés : pas un par événement)`);

  console.log('\nLatences (ms)               n     p50     p95     p99     max');
  for (const [name, list] of Object.entries(lat)) {
    if (list.length === 0) continue;
    console.log(
      `  ${name.padEnd(18)} ${String(list.length).padStart(6)} ${pct(list, 50).toFixed(1).padStart(7)} ${pct(list, 95).toFixed(1).padStart(7)} ${pct(list, 99).toFixed(1).padStart(7)} ${Math.max(...list).toFixed(1).padStart(7)}`,
    );
  }
  // seuil de latence : uniquement sur le trafic « réaliste » (la rafale mesure surtout la file d'attente)
  const realistic = Object.entries(lat).filter(([k]) => !k.includes('rafale')).flatMap(([, v]) => v);
  check(pct(realistic, 95) < P95_LIMIT_MS, `rythme réaliste : p95 < ${P95_LIMIT_MS} ms`, `${pct(realistic, 95).toFixed(1)} ms sur ${realistic.length} requêtes`);
  check(pct(lat.claim, 95) < P95_LIMIT_MS, `rythme réaliste : p95 des validations < ${P95_LIMIT_MS} ms`, `${pct(lat.claim, 95).toFixed(1)} ms`);
  const burstWorst = Math.max(...(lat['claim (rafale)'] ?? [0]));
  check(burstWorst < BURST_MAX_MS, `rafale extrême : la plus lente des ${burstResults.length} validations < ${BURST_MAX_MS} ms`, `${burstWorst.toFixed(0)} ms`);
  console.log(`\nMémoire du serveur : ${rss().toFixed(0)} Mo (RSS)`);
} catch (err) {
  failures += 1;
  console.error('\n✗ échec du test de charge :', err);
} finally {
  server.removeAllListeners('exit');
  server.kill('SIGTERM');
  await sleep(300);
  fs.rmSync(dataDir, { recursive: true, force: true });
}

console.log(failures === 0 ? '\n✅ TEST DE CHARGE RÉUSSI' : `\n❌ ${failures} vérification(s) en échec`);
process.exit(failures === 0 ? 0 : 1);
