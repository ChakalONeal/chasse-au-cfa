import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import QRCode from 'qrcode';
import { chromium } from 'playwright-core';
import { RELAY, ticketLink } from '../../server/config.js';
import { parseSeed } from '../../server/papers.js';
import { tempDir } from '../helpers.js';
import { MOBILE, launchBrowser, registerViaUi, startApp } from './harness.js';

/*
 * QR codes des tickets : du papier imprimé jusqu'au point gagné.
 *  - le QR imprimé se lit vraiment et contient « page relais + code » ;
 *  - le lien (QR pris en photo) valide le ticket, avant ou après l'inscription ;
 *  - le scanner de l'appli lit un QR filmé par la caméra (caméra simulée par Chromium) ;
 *  - un ticket déjà pris affiche l'écran « Trop tard ! », sans dire qui l'a.
 */

const T = { timeout: 120_000 };
let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});

/** Ce que la page relais fait : « …/chasse-au-cfa/?c=CODE » → « <adresse du jour>/?c=CODE ». */
const viaRelay = (base, code) => `${base}/?c=${new URL(ticketLink(code)).searchParams.get('c')}`;

async function newPage(app) {
  const context = await browser.newContext(MOBILE);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

const pointsShown = async (page) => (await page.locator('.points-big').textContent()).replace(/\s/g, '');

/** Vidéo Y4M d'une image en niveaux de gris (la caméra simulée de Chromium la rejoue en boucle). */
function writeY4m(file, gray, width, height) {
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\nFRAME\n`);
  const chroma = Buffer.alloc((width / 2) * (height / 2), 128);
  fs.writeFileSync(file, Buffer.concat([header, Buffer.from(gray), chroma, chroma]));
}

/** Image 640×480 : un QR code (module de 7 px) sur fond clair, comme un ticket tenu devant la caméra. */
function qrFrame(text) {
  const width = 640;
  const height = 480;
  const gray = new Uint8Array(width * height).fill(235);
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const px = 7;
  const ox = Math.round((width - n * px) / 2);
  const oy = Math.round((height - n * px) / 2);
  for (let y = -4 * px; y < (n + 4) * px; y += 1) {
    for (let x = -4 * px; x < (n + 4) * px; x += 1) gray[(oy + y) * width + ox + x] = 255; // zone calme blanche
  }
  for (let my = 0; my < n; my += 1) {
    for (let mx = 0; mx < n; mx += 1) {
      if (!modules.data[my * n + mx]) continue;
      for (let y = 0; y < px; y += 1) gray.fill(20, (oy + my * px + y) * width + ox + mx * px, (oy + my * px + y) * width + ox + (mx + 1) * px);
    }
  }
  return { gray, width, height };
}

describe('QR codes des tickets', () => {
  test('les QR imprimés (5 designs) se lisent et mènent à la page relais avec le bon code', T, async () => {
    const out = path.join(tempDir('cfa-qr-'), 'papiers');
    execFileSync(process.execPath, [path.join(import.meta.dirname, '..', '..', 'scripts', 'generate-papers.mjs'), '--out', out, '--no-pdf'], { stdio: 'ignore' });
    const papers = parseSeed(fs.readFileSync(path.join(out, 'papiers-seed.txt'), 'utf8'));
    const expected = new Set(papers.map((p) => ticketLink(p.code)));
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    try {
      for (const design of ['classique', 'sticker', 'tresor', 'ticket-or', 'cadeau']) {
        await page.setContent(fs.readFileSync(path.join(out, `tickets-${design}-sans-legende.html`), 'utf8'));
        // ~200 dpi : la résolution d'une photo de ticket prise par un téléphone, en plus petit.
        await page.emulateMedia({ media: 'print' });
        const slips = page.locator('.slip');
        assert.equal(await slips.count(), 80);
        const read = new Set();
        for (let i = 0; i < 80; i += 1) {
          const png = PNG.sync.read(await slips.nth(i).screenshot({ scale: 'device' }));
          const found = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
          assert.ok(found, `${design} : QR illisible sur le ticket n°${i + 1}`);
          read.add(found.data);
        }
        assert.deepEqual([...read].sort(), [...expected].sort(), `${design} : chaque ticket porte SON lien, sans doublon`);
      }
      assert.ok([...expected].every((u) => u.startsWith(RELAY.url)));
    } finally {
      await page.close();
    }
  });

  test('QR pris en photo AVANT de s’inscrire : inscription, puis le ticket est validé tout seul', T, async () => {
    const app = await startApp();
    const { context, page, errors } = await newPage(app);
    try {
      const paper = app.free((c) => c.points === 30);
      await page.goto(viaRelay(app.base, paper.code));
      await page.getByText(/scanné ! Inscris-toi/).waitFor();
      assert.equal(new URL(page.url()).search, '', 'le code est retiré de l’adresse');
      await page.locator('#f-prenom').fill('Inès');
      await page.locator('#f-nom').fill('Diallo');
      await page.locator('#f-classe').fill('CAP 1');
      await page.getByRole('button', { name: "C'est parti !" }).click();
      await page.getByRole('button', { name: /J’ai noté mon code/ }).click();
      await page.locator('.reveal').waitFor();
      await page.getByRole('button', { name: 'Continuer' }).click();
      await page.locator('.reveal').waitFor({ state: 'detached' });
      assert.equal(await pointsShown(page), '30');

      await page.reload(); // le ticket n'est pas revalidé au rechargement
      await page.locator('.points-big').waitFor();
      assert.equal(await page.locator('.reveal, .oops').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
      await app.close();
    }
  });

  test('QR pris en photo par un élève inscrit : validé direct ; par un autre ensuite : écran « Trop tard ! » anonyme', T, async () => {
    const app = await startApp();
    const a = await newPage(app);
    const b = await newPage(app);
    try {
      await registerViaUi(a.page, app.base, { prenom: 'Alice', nom: 'Durand', classe: 'A1' });
      await registerViaUi(b.page, app.base, { prenom: 'Bastien', nom: 'Petit', classe: 'B1' });
      const paper = app.free((c) => c.points === 85);

      await a.page.goto(viaRelay(app.base, paper.code));
      await a.page.locator('.reveal').waitFor();
      await a.page.getByRole('button', { name: 'Continuer' }).click();
      assert.equal(await pointsShown(a.page), '85');

      await b.page.goto(viaRelay(app.base, paper.code));
      const oops = b.page.getByRole('alertdialog', { name: 'Ticket déjà validé' });
      await oops.waitFor();
      await oops.getByText('Trop tard !').waitFor();
      await oops.getByText(/Quelqu’un l’a validé avant toi/).waitFor();
      assert.equal(await oops.getByText(/Alice|Durand/).count(), 0, 'ne dit pas qui a le ticket');
      await b.page.getByRole('button', { name: 'Continuer la chasse' }).click();
      await oops.waitFor({ state: 'detached' });
      assert.equal(await pointsShown(b.page), '0');
      assert.deepEqual([...a.errors, ...b.errors], []);
    } finally {
      await a.context.close();
      await b.context.close();
      await app.close();
    }
  });

  test('scanner de l’appli : la caméra filme le QR du ticket → ticket validé', T, async () => {
    const app = await startApp();
    const dir = tempDir('cfa-cam-');
    const paper = app.free((c) => c.points === 45);
    const frame = qrFrame(ticketLink(paper.code));
    const video = path.join(dir, 'ticket.y4m');
    writeY4m(video, frame.gray, frame.width, frame.height);
    const camBrowser = await chromium.launch({
      executablePath: [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].find((p) => p && fs.existsSync(p)),
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
    });
    try {
      const context = await camBrowser.newContext({ ...MOBILE, permissions: ['camera'] });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await registerViaUi(page, app.base);
      await page.getByRole('button', { name: /Scanner le QR code/ }).click();
      await page.getByRole('dialog', { name: 'Scanner un ticket' }).waitFor();
      await page.locator('.reveal').waitFor({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Continuer' }).click();
      assert.equal(await pointsShown(page), '45');
      assert.equal(await page.locator('.scanner').count(), 0, 'le scanner est refermé');
      assert.deepEqual(errors, []);
    } finally {
      await camBrowser.close();
      await app.close();
    }
  });
});
