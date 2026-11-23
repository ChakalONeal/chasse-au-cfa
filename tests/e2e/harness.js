import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createApp } from '../../server/app.js';
import { seedCodes } from '../../server/papers.js';
import { loadConfig } from '../../server/config.js';
import { openDb } from '../../server/db.js';
import { tempDir } from '../helpers.js';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', '..', 'public');

/** Application complète sur un port libre, base temporaire, jeton admin connu. */
export async function startApp({ adminToken = 'admin-e2e', file, port = 0, liveMode } = {}) {
  const dataDir = file ? path.dirname(file) : tempDir('cfa-e2e-');
  const config = { ...loadConfig({ DATA_DIR: dataDir, PORT: '0', ADMIN_TOKEN: adminToken, LIVE_MODE: liveMode }), trustProxy: false };
  const db = openDb(file ?? path.join(dataDir, 'e2e.db'));
  seedCodes(db);
  const built = createApp({ db, config, publicDir: PUBLIC_DIR });
  const server = await new Promise((resolve) => {
    const s = built.app.listen(port, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const codes = () => db.prepare('SELECT * FROM codes ORDER BY points, id').all();
  const free = (pred) =>
    db
      .prepare('SELECT * FROM codes WHERE id NOT IN (SELECT code_id FROM claims) ORDER BY id')
      .all()
      .find(pred);
  return {
    ...built,
    db,
    base,
    port: server.address().port,
    adminToken,
    codes,
    /** Un papier encore libre qui satisfait le prédicat. */
    free,
    async close() {
      built.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

/** Chromium préinstallé (aucun téléchargement). */
export async function launchBrowser() {
  const candidates = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].filter((p) => p && fs.existsSync(p));
  return chromium.launch({
    executablePath: candidates[0],
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
}

export const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };

/** Inscrit un joueur via l'interface. */
export async function registerViaUi(page, base, { prenom = 'Léa', nom = 'Martin', classe = 'BTS MCO 1' } = {}) {
  await page.goto(base);
  await page.locator('#f-prenom').fill(prenom);
  await page.locator('#f-nom').fill(nom);
  await page.locator('#f-classe').fill(classe);
  await page.getByRole('button', { name: "C'est parti !" }).click();
  await page.getByRole('button', { name: /J’ai noté mon code/ }).waitFor();
  const recoveryCode = (await page.locator('output.recovery').textContent()).trim();
  await page.getByRole('button', { name: /J’ai noté mon code/ }).click();
  await page.locator('#code').waitFor();
  return { recoveryCode };
}

export const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
