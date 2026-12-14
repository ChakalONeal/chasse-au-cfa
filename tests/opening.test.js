import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOUR_J_OPENS_AT, loadConfig, parseOpening } from '../server/config.js';
import { allCodes, makeClock, startServer } from './helpers.js';

test('horaire du jour J : Paris 8h30 = 7h30 UTC, fuseau obligatoire', () => {
  assert.equal(parseOpening(JOUR_J_OPENS_AT), Date.parse('2026-12-15T07:30:00Z'));
  assert.equal(loadConfig({}).opensAt, null);
  assert.throws(() => parseOpening('2026-12-15T08:30:00'), /GAME_OPENS_AT/);
  assert.throws(() => parseOpening('demain'), /GAME_OPENS_AT/);
});

test('API : avant 8h30, aucune validation ; ouverture à la milliseconde exacte', async () => {
  const opensAt = parseOpening(JOUR_J_OPENS_AT);
  const clock = makeClock(opensAt - 1);
  const s = await startServer({ env: { GAME_OPENS_AT: JOUR_J_OPENS_AT }, now: clock });
  try {
    const p = await s.newPlayer();
    const code = allCodes(s.db)[0];
    const status = await s.call('GET', '/api/status');
    assert.deepEqual(status.json, { open: false, opensAt, serverTime: opensAt - 1 });
    assert.equal(status.headers.get('cache-control'), 'no-store');
    for (let i = 0; i < 10; i += 1) {
      const blocked = await s.call('POST', '/api/claim', { token: p.token, body: { code: code.code } });
      assert.equal(blocked.status, 423);
      assert.equal(blocked.json.error, 'not_open');
    }
    assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM claims').get().n, 0);
    assert.equal((await s.call('GET', '/api/me', { token: p.token })).json.player.points, 0);
    clock.tick(1);
    assert.equal((await s.call('GET', '/api/status')).json.open, true);
    const accepted = await s.call('POST', '/api/claim', { token: p.token, body: { code: code.code } });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.json.player.points, code.points);
    const other = await s.newPlayer();
    assert.equal((await s.call('POST', '/api/claim', { token: other.token, body: { code: code.code } })).status, 409);
    assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM claims').get().n, 1);
  } finally { await s.close(); }
});
