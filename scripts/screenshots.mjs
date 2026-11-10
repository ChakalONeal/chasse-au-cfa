// Captures d'écran de l'application avec des données synthétiques réalistes.
//   node scripts/screenshots.mjs <dossier-de-sortie>
// Aucune donnée réelle : la base est temporaire et les élèves sont fictifs.
import fs from 'node:fs';
import path from 'node:path';
import { DESKTOP, MOBILE, formatCode, launchBrowser, registerViaUi, startApp } from '../tests/e2e/harness.js';

const out = path.resolve(process.argv[2] ?? 'screenshots');
fs.mkdirSync(out, { recursive: true });

// Générateur pseudo-aléatoire déterministe : mêmes captures à chaque exécution.
let seed = 20261110;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = (list) => list[Math.floor(rnd() * list.length)];

const PRENOMS = ['Inès', 'Lucas', 'Camille', 'Noah', 'Manon', 'Yanis', 'Jade', 'Maëlys', 'Rayan', 'Chloé', 'Mathis', 'Sarah', 'Nolan', 'Zoé', 'Enzo', 'Lina', 'Hugo', 'Amira', 'Théo', 'Emma', 'Ilyes', 'Louise', 'Kylian', 'Anaïs', 'Mohamed', 'Clara', 'Tom', 'Lola', 'Sami', 'Eva'];
const NOMS = ['Dupont', 'Bernard', 'Petit', 'Moreau', 'Laurent', 'Simon', 'Michel', 'Lefebvre', 'Leroy', 'Roux', 'David', 'Bertrand', 'Morel', 'Fournier', 'Girard', 'Bonnet', 'Dubois', 'Lambert', 'Fontaine', 'Rousseau', 'Vincent', 'Muller', 'Faure', 'Andre', 'Mercier', 'Blanc', 'Guerin', 'Boyer', 'Garnier', 'Chevalier'];
const CLASSES = ['BTS MCO 1', 'BTS MCO 2', 'BTS NDRC 1', 'BTS NDRC 2', 'BTS GPME 1', 'BTS SAM 2', 'CAP EPC 1', 'BAC PRO COM', 'BTS CG 2', 'BTS CI 1'];

const app = await startApp();
const browser = await launchBrowser();
const shots = [];
const shot = async (page, name, opts = {}) => {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file, ...opts });
  shots.push(file);
  console.log('  ✓', name);
};

/* ---------- 60 élèves fictifs, quelques gros chasseurs et beaucoup de petits ---------- */
const players = [];
// 60 couples prénom/nom distincts : on parcourt les combinaisons avec un pas premier avec 30.
for (let i = 0; i < 60; i += 1) {
  const prenom = PRENOMS[(i * 7) % PRENOMS.length];
  const nom = NOMS[(i * 11 + Math.floor(i / 30)) % NOMS.length];
  const reg = app.game.register({ prenom, nom, classe: pick(CLASSES) }, 'seed');
  players.push(reg.profile.player.id);
}
const papers = app.codes();
const taken = new Set();
const MAX_SEEDED = 30; // en cours de partie : un peu plus d'un tiers des papiers trouvés
const claimFor = (id, pred) => {
  if (taken.size >= MAX_SEEDED) return;
  const paper = papers.find((p) => !taken.has(p.id) && pred(p));
  if (!paper) return;
  taken.add(paper.id);
  app.game.claim(id, paper.code);
};
// 3 « chasseurs », 6 « réguliers », le reste 0 ou 1 papier
const weights = players.map((_, i) => (i < 3 ? 5 : i < 9 ? 2 : rnd() < 0.35 ? 1 : 0));
players.forEach((id, i) => {
  for (let k = 0; k < weights[i]; k += 1) claimFor(id, (p) => (k === 0 && i < 3 ? p.points >= 45 : true) && rnd() < 0.5);
});

const found = taken.size;
console.log(`Données : ${players.length} élèves, ${found}/80 papiers trouvés`);

/* ---------- mobile ---------- */
console.log('Mobile 390×844');
const mctx = await browser.newContext(MOBILE);
const mp = await mctx.newPage();
await mp.goto(app.base);
await mp.waitForTimeout(1500);
await shot(mp, '01-mobile-accueil', { fullPage: true });

await mp.getByRole('button', { name: "J'ai déjà un profil" }).click();
await shot(mp, '02-mobile-retrouver-profil');

await mp.getByRole('button', { name: 'Créer un nouveau profil' }).click();
await mp.locator('#f-prenom').fill('Léa');
await mp.locator('#f-nom').fill('Martin');
await mp.locator('#f-classe').fill('BTS MCO 1');
await mp.getByRole('button', { name: "C'est parti !" }).click();
await mp.getByRole('button', { name: /J’ai noté mon code/ }).waitFor();
await mp.waitForTimeout(400);
await shot(mp, '03-mobile-code-de-secours');
await mp.getByRole('button', { name: /J’ai noté mon code/ }).click();
await mp.locator('#code').waitFor();
await mp.waitForTimeout(900);
await shot(mp, '04-mobile-jeu-vide', { fullPage: true });

// états d'erreur
await mp.locator('#code').fill('ZZZZ');
await mp.getByRole('button', { name: 'Valider le code' }).click();
await mp.waitForTimeout(300);
await shot(mp, '05-mobile-erreur-code-incomplet');
await mp.locator('#code').fill('AAAA-AAAA');
await mp.getByRole('button', { name: 'Valider le code' }).click();
await mp.waitForTimeout(500);
await shot(mp, '06-mobile-erreur-code-inconnu');
const taker = app.db.prepare('SELECT k.code FROM claims c JOIN codes k ON k.id = c.code_id LIMIT 1').get();
await mp.locator('#code').fill(formatCode(taker.code));
await mp.getByRole('button', { name: 'Valider le code' }).click();
await mp.waitForTimeout(500);
await shot(mp, '07-mobile-erreur-deja-utilise');

// révélations : un papier de chaque niveau
const reveal = async (name, pred, tShots = [1500, 3700]) => {
  const paper = app.free(pred);
  await mp.locator('#code').fill(formatCode(paper.code));
  await mp.getByRole('button', { name: 'Valider le code' }).click();
  await mp.locator('.reveal').waitFor();
  let last = 0;
  for (const [i, t] of tShots.entries()) {
    await mp.waitForTimeout(t - last);
    last = t;
    await shot(mp, `${name}-${i === 0 ? 'milieu' : 'fin'}`);
  }
  await mp.getByRole('button', { name: 'Continuer' }).click();
  await mp.locator('.reveal').waitFor({ state: 'detached' });
};
await reveal('08-mobile-revelation-facile', (c) => c.level === 'facile' && c.points === 20);
await reveal('09-mobile-revelation-intermediaire', (c) => c.level === 'intermediaire' && c.points === 60);
await reveal('10-mobile-revelation-difficile', (c) => c.level === 'difficile' && c.points === 85);
await mp.waitForTimeout(800);
await shot(mp, '11-mobile-jeu-apres-trouvailles', { fullPage: true });

await mp.getByRole('button', { name: 'Classement' }).click();
await mp.waitForTimeout(900);
await shot(mp, '12-mobile-classement');
await shot(mp, '13-mobile-classement-complet', { fullPage: true });
await mp.getByRole('button', { name: 'Moi' }).click();
await mp.waitForTimeout(500);
await shot(mp, '14-mobile-profil', { fullPage: true });

// coupure réseau
await mp.getByRole('button', { name: 'Code', exact: true }).click();
await mctx.setOffline(true);
await mp.evaluate(() => window.dispatchEvent(new Event('offline')));
await mp.waitForTimeout(500);
await mp.locator('#code').fill('BBBB-BBBB');
await mp.getByRole('button', { name: 'Valider le code' }).click();
await mp.waitForTimeout(6000); // le temps des nouvelles tentatives
await shot(mp, '15-mobile-hors-ligne');
await mctx.setOffline(false);
await mctx.close();

/* ---------- desktop ---------- */
console.log('Desktop 1280×800');
const dctx = await browser.newContext(DESKTOP);
const dp = await dctx.newPage();
await dp.goto(app.base);
await dp.waitForTimeout(1500);
await shot(dp, '20-desktop-accueil');
await registerViaUi(dp, app.base, { prenom: 'Karim', nom: 'Benali', classe: 'BTS NDRC 2' });
const k = app.free((c) => c.level === 'intermediaire' && c.points === 30);
await dp.locator('#code').fill(formatCode(k.code));
await dp.getByRole('button', { name: 'Valider le code' }).click();
await dp.locator('.reveal').waitFor();
await dp.waitForTimeout(3700);
await shot(dp, '21-desktop-revelation');
await dp.getByRole('button', { name: 'Continuer' }).click({ timeout: 8000 });
await dp.waitForTimeout(1200);
console.log('  scrollY après la révélation :', await dp.evaluate(() => window.scrollY));
await dp.evaluate(() => window.scrollTo(0, 0));
await shot(dp, '22-desktop-jeu-et-classement');
await dp.getByRole('button', { name: 'Moi' }).click();
await dp.waitForTimeout(400);
await shot(dp, '23-desktop-profil');
await dctx.close();

/* ---------- admin ---------- */
console.log('Admin');
const actx = await browser.newContext(DESKTOP);
const ap = await actx.newPage();
await ap.goto(`${app.base}/admin/`);
await ap.waitForTimeout(500);
await shot(ap, '30-admin-connexion');
await ap.locator('#token').fill(app.adminToken);
await ap.getByRole('button', { name: 'Se connecter' }).click();
await ap.getByRole('heading', { name: 'Par école' }).waitFor();
await shot(ap, '31-admin-apercu', { fullPage: true });
await ap.getByRole('button', { name: 'Joueurs' }).click();
await shot(ap, '32-admin-joueurs');
await ap.getByRole('button', { name: 'Papiers' }).click();
await shot(ap, '33-admin-papiers');
await ap.getByRole('button', { name: 'Imprimer' }).click();
await shot(ap, '34-admin-impression', { fullPage: true });
await ap.emulateMedia({ media: 'print' });
await shot(ap, '35-admin-impression-rendu-papier', { fullPage: true });
await actx.close();

await browser.close();
await app.close();
console.log(`\n${shots.length} captures dans ${out}`);
