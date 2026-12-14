import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { assertPrivateLocation, assertNoPublishedSecrets } from '../server/confidentiality.js';
import { allCodes, startServer, tempDir } from './helpers.js';

test('confidentialité : les données et le seed ne peuvent pas être dans un dossier publié', () => {
  const root = tempDir('cfa-secret-');
  try {
    fs.mkdirSync(path.join(root, 'public'));
    fs.mkdirSync(path.join(root, 'docs'));
    assert.doesNotThrow(() => assertPrivateLocation(root, path.join(root, 'data')));
    assert.throws(() => assertPrivateLocation(root, path.join(root, 'public', 'data')), /confidentielles/);
    assert.throws(() => assertPrivateLocation(root, path.join(root, 'docs', 'seed.txt')), /confidentielles/);
    const file = path.join(root, 'public', 'script.js');
    const paper = { code: 'K7Q2M9XP' }; // fictif
    fs.writeFileSync(file, 'const label = "jeu";');
    assert.doesNotThrow(() => assertNoPublishedSecrets(root, [paper]));
    fs.writeFileSync(file, 'const code = "k7q2-m9xp";');
    assert.throws(() => assertNoPublishedSecrets(root, [paper]), /code de ticket/);
    fs.rmSync(file);
    fs.writeFileSync(path.join(root, 'docs', 'papiers-seed.txt'), 'test');
    assert.throws(() => assertNoPublishedSecrets(root, [paper]), /confidentiel/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('confidentialité : aucun des 80 codes ne fuit dans le site, le classement, le profil ou les exports non autorisés', async () => {
  const s = await startServer({ env: { ADMIN_TOKEN: 'admin-test-confidentialite', LIVE_MODE: 'poll' } });
  try {
    const papers = allCodes(s.db);
    const noCodes = (response) => {
      for (const { code } of papers) {
        assert.ok(!response.text.includes(code));
        assert.ok(!response.text.includes(code.slice(0, 4) + '-' + code.slice(4)));
      }
    };
    const register = await s.call('POST', '/api/register', { body: { prenom: 'Test', nom: 'Confidentiel', classe: 'BTS1' } });
    assert.equal(register.status, 201);
    noCodes(register);
    const token = register.json.token;
    const claim = await s.call('POST', '/api/claim', { token, body: { code: papers[0].code } });
    assert.equal(claim.status, 200);
    noCodes(claim);
    for (const route of ['/healthz', '/api/status', '/api/leaderboard', '/api/me', '/', '/js/app.js', '/js/api.js', '/admin/admin.js']) {
      const response = await s.call('GET', route, { token });
      assert.equal(response.status, 200);
      noCodes(response);
    }
    for (const route of ['/api/admin/papers', '/api/admin/export/papiers.csv', '/api/admin/players', '/api/admin/export/resultats.csv']) {
      for (const opts of [{}, { token }, { token: 'faux' }]) {
        const response = await s.call('GET', route, opts);
        assert.equal(response.status, 401);
        noCodes(response);
      }
    }
    for (const route of ['/papiers-seed.txt', '/papiers/papiers-seed.txt', '/data/chasse.db', '/data/admin-token.txt', '/server/game.js', '/.git/config', '/.env', '/docs/adresse.txt']) {
      const response = await s.call('GET', route);
      assert.equal(response.status, 404);
      noCodes(response);
    }
    assert.equal((await s.call('GET', '/api/admin/papers', { token: 'admin-test-confidentialite' })).json.papers.length, 80);
  } finally { await s.close(); }
});
