import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fingerprint, formatSeed, generatePapers } from '../server/papers.js';
import { tempDir } from './helpers.js';

/*
 * Démarrage du VRAI serveur (processus séparé) avec ou sans PAPERS_SEED.
 * C'est ce qui protège contre le pire scénario : ouvrir la chasse avec des tickets qui ne correspondent pas aux codes.
 */

const ROOT = path.join(import.meta.dirname, '..');
const ADMIN = 'boot-test-admin';

/** Lance le serveur. Résout { port, stop() } s'il démarre, ou { exitCode, output } s'il s'arrête de lui-même. */
function boot({ dataDir, seed }) {
  const env = { ...process.env, PORT: '0', DATA_DIR: dataDir, ADMIN_TOKEN: ADMIN, TRUST_PROXY: 'false' };
  delete env.PAPERS_SEED;
  if (seed !== undefined) env.PAPERS_SEED = seed;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`délai dépassé :\n${output}`));
    }, 15_000);
    const onData = (chunk) => {
      output += chunk;
      const m = /"port":(\d+)/.exec(output);
      if (m) {
        clearTimeout(timer);
        resolve({
          port: Number(m[1]),
          output: () => output,
          stop: () => new Promise((done) => {
            child.once('exit', done);
            child.kill('SIGTERM');
          }),
        });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, output: () => output });
    });
  });
}

const overview = async (port) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/admin/overview`, { headers: { authorization: `Bearer ${ADMIN}` } });
  return res.json();
};
const papersOf = async (port) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/admin/papers`, { headers: { authorization: `Bearer ${ADMIN}` } });
  return (await res.json()).papers;
};

test('PAPERS_SEED : le serveur démarre avec EXACTEMENT les codes imprimés, et affiche leur empreinte', async () => {
  const papers = generatePapers();
  const dataDir = tempDir('cfa-boot-');
  const server = await boot({ dataDir, seed: formatSeed(papers) });
  assert.ok(server.port, `le serveur aurait dû démarrer :\n${server.output?.()}`);
  try {
    assert.equal((await overview(server.port)).fingerprint, fingerprint(papers));
    const served = new Set((await papersOf(server.port)).map((p) => p.code.replace('-', '')));
    assert.deepEqual(served, new Set(papers.map((p) => p.code)));
    assert.match(server.output(), /papiers chargés depuis PAPERS_SEED/);
    assert.ok(server.output().includes(fingerprint(papers)));
  } finally {
    await server.stop();
  }
});

test('PAPERS_SEED : redémarrer avec la même liste fonctionne (rien n’est régénéré)', async () => {
  const papers = generatePapers();
  const dataDir = tempDir('cfa-boot-');
  const seed = formatSeed(papers);
  const first = await boot({ dataDir, seed });
  await first.stop();
  const second = await boot({ dataDir, seed });
  assert.ok(second.port, second.output?.());
  try {
    assert.equal((await overview(second.port)).fingerprint, fingerprint(papers));
    assert.match(second.output(), /papiers déjà présents/);
  } finally {
    await second.stop();
  }
});

test('PAPERS_SEED différente de la base existante : le serveur REFUSE de démarrer (tickets imprimés invalides)', async () => {
  const dataDir = tempDir('cfa-boot-');
  const original = generatePapers();
  const first = await boot({ dataDir, seed: formatSeed(original) });
  await first.stop();

  const other = generatePapers();
  const second = await boot({ dataDir, seed: formatSeed(other) });
  assert.equal(second.exitCode, 1, 'doit s’arrêter');
  const out = second.output();
  assert.match(out, /ne sont PAS ceux de PAPERS_SEED/);
  assert.ok(out.includes(fingerprint(original)) && out.includes(fingerprint(other)), 'les deux empreintes sont affichées');
  assert.match(out, /Videz le dossier de données/);
});

test('PAPERS_SEED sur une base créée SANS seed (codes au hasard) : refus aussi', async () => {
  const dataDir = tempDir('cfa-boot-');
  const first = await boot({ dataDir }); // codes tirés au hasard
  await first.stop();
  const second = await boot({ dataDir, seed: formatSeed(generatePapers()) });
  assert.equal(second.exitCode, 1);
  assert.match(second.output(), /ne sont PAS ceux de PAPERS_SEED/);
});

test('PAPERS_SEED invalide : refus clair, aucune base créée avec de mauvais papiers', async () => {
  const dataDir = tempDir('cfa-boot-');
  const bad = await boot({ dataDir, seed: formatSeed(generatePapers().slice(0, 70)) });
  assert.equal(bad.exitCode, 1);
  assert.match(bad.output(), /PAPERS_SEED invalide : Il y a 70 papiers au lieu de 80/);
  // et la base n'a pas été remplie : un démarrage normal crée ensuite 80 papiers
  const ok = await boot({ dataDir });
  assert.ok(ok.port, ok.output?.());
  try {
    assert.equal((await papersOf(ok.port)).length, 80);
  } finally {
    await ok.stop();
  }
});

test('sans PAPERS_SEED : comportement habituel (80 codes au hasard) et empreinte affichée', async () => {
  const server = await boot({ dataDir: tempDir('cfa-boot-') });
  assert.ok(server.port, server.output?.());
  try {
    const o = await overview(server.port);
    assert.match(o.fingerprint, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.match(server.output(), /papiers créés au hasard/);
  } finally {
    await server.stop();
  }
});
