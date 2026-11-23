import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { tempDir } from '../helpers.js';
import { DESKTOP, MOBILE, formatCode, launchBrowser, registerViaUi, startApp } from './harness.js';

/*
 * Parcours réels dans Chromium : ce que vivent les élèves.
 * Chaque test démarre son propre serveur (base temporaire) : ils sont indépendants.
 */

const T = { timeout: 90_000 };
let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});

/** Page avec garde-fou : toute exception JS non gérée fait échouer le test. */
async function newPage(app, options = MOBILE) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors, base: app.base };
}

async function claimViaUi(page, code) {
  await page.locator('#code').fill(formatCode(code));
  await page.getByRole('button', { name: 'Valider le code' }).click();
}

/** Valide un code, laisse l'animation se jouer, la ferme, et renvoie ce qui a été affiché. */
async function claimAndDismiss(page, code) {
  await claimViaUi(page, code);
  await page.locator('.reveal').waitFor();
  const place = await page.locator('.flip__place').textContent();
  const level = await page.locator('.reveal').getAttribute('data-level');
  await page.getByRole('button', { name: 'Continuer' }).click(); // activé quand l'animation est terminée
  await page.locator('.reveal').waitFor({ state: 'detached' });
  return { place, level };
}

const pointsShown = async (page) => (await page.locator('.points-big').textContent()).replace(/\s/g, '');

describe('parcours élève', () => {
  test('inscription → code de secours → validation avec animation du type de cachette et des points', T, async () => {
    const app = await startApp();
    const { page, errors } = await newPage(app);
    try {
      const { recoveryCode } = await registerViaUi(page, app.base);
      assert.match(recoveryCode, /^[A-Z]+-\d{4}$/);
      assert.equal(await pointsShown(page), '0');

      const paper = app.free((c) => c.level === 'difficile' && c.points === 85);
      await claimViaUi(page, paper.code);
      await page.locator('.reveal').waitFor();
      // 1. la carte se retourne et révèle le type de cachette
      await page.locator('.flip__place').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.reveal').getAttribute('data-level'), 'difficile');
      assert.equal((await page.locator('.flip__place').textContent()).trim(), 'Cachette difficile');
      // 2. les points montent jusqu'à la valeur du papier
      await page.waitForFunction(() => document.querySelector('.reveal__plus')?.textContent === '+85', null, { timeout: 8000 });
      // 3. nouveau total et nouvelle place
      await page.waitForFunction(() => document.querySelector('.reveal__sum b')?.textContent === '85', null, { timeout: 8000 });
      assert.match(await page.locator('.reveal__rank').textContent(), /#1/);
      await page.getByRole('button', { name: 'Continuer' }).click();
      await page.locator('.reveal').waitFor({ state: 'detached' });
      assert.equal(await pointsShown(page), '85');
      assert.deepEqual(errors, []);
    } finally {
      await app.close();
    }
  });

  test('le niveau et les points affichés sont ceux du papier, pour chaque niveau', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      let total = 0;
      for (const [level, points, label] of [
        ['facile', 20, 'Cachette facile'],
        ['intermediaire', 60, 'Cachette intermédiaire'],
        ['difficile', 45, 'Cachette difficile'],
      ]) {
        const paper = app.free((c) => c.level === level && c.points === points);
        const shown = await claimAndDismiss(page, paper.code);
        assert.equal(shown.level, level);
        assert.equal(shown.place.trim(), label);
        total += points;
        assert.equal(await pointsShown(page), String(total));
      }
    } finally {
      await app.close();
    }
  });

  test("rechargement de la page : toujours connecté, mêmes points, même profil", T, async () => {
    const app = await startApp();
    const { page, errors } = await newPage(app);
    try {
      await registerViaUi(page, app.base, { prenom: 'Zoé', nom: 'Bernard', classe: 'CAP EPC 1' });
      await claimAndDismiss(page, app.free((c) => c.points === 55).code);
      for (let i = 0; i < 3; i += 1) {
        await page.reload();
        await page.locator('#code').waitFor();
        assert.equal(await pointsShown(page), '55');
        assert.match(await page.locator('.me-card__hello').textContent(), /Zoé/);
      }
      // quitter la page puis revenir (nouvel onglet vers la même origine)
      await page.goto('about:blank');
      await page.goto(app.base);
      await page.locator('#code').waitFor();
      assert.equal(await pointsShown(page), '55');
      assert.deepEqual(errors, []);
    } finally {
      await app.close();
    }
  });

  test('localStorage vidé mais cookie conservé : toujours connecté, et le localStorage est restauré', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      await claimAndDismiss(page, app.free((c) => c.points === 30).code);
      assert.ok(await page.evaluate(() => localStorage.getItem('cfa.token')));
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.locator('#code').waitFor();
      assert.equal(await pointsShown(page), '30');
      assert.ok(await page.evaluate(() => localStorage.getItem('cfa.token')), 'le jeton est ré-enregistré');
    } finally {
      await app.close();
    }
  });

  test('cookie supprimé mais localStorage conservé : toujours connecté', T, async () => {
    const app = await startApp();
    const { context, page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      await claimAndDismiss(page, app.free((c) => c.points === 30).code);
      await context.clearCookies();
      await page.reload();
      await page.locator('#code').waitFor();
      assert.equal(await pointsShown(page), '30');
    } finally {
      await app.close();
    }
  });

  test('tout est perdu (nouveau téléphone) : nom + prénom + classe + code de secours retrouvent le profil', T, async () => {
    const app = await startApp();
    const first = await newPage(app);
    const second = await newPage(app, DESKTOP); // un autre appareil, sans cookie ni stockage
    try {
      const { recoveryCode } = await registerViaUi(first.page, app.base, { prenom: 'Inès', nom: 'Roux', classe: 'BTS 2' });
      await claimAndDismiss(first.page, app.free((c) => c.points === 85).code);

      await second.page.goto(app.base);
      await second.page.getByRole('button', { name: "J'ai déjà un profil" }).click();
      await second.page.locator('#f-prenom').fill('ines');
      await second.page.locator('#f-nom').fill('ROUX');
      await second.page.locator('#f-classe').fill('bts 2');
      // mauvais code d'abord
      await second.page.locator('#f-recoveryCode').fill('LION-0000');
      await second.page.getByRole('button', { name: 'Retrouver mon profil' }).click();
      await second.page.locator('#e-recoveryCode').filter({ hasText: /incorrect/ }).waitFor();
      // puis le bon
      await second.page.locator('#f-recoveryCode').fill(recoveryCode.toLowerCase());
      await second.page.getByRole('button', { name: 'Retrouver mon profil' }).click();
      await second.page.locator('#code').waitFor();
      assert.equal(await pointsShown(second.page), '85');
      // les deux appareils restent valides
      await first.page.reload();
      await first.page.locator('#code').waitFor();
      assert.equal(await pointsShown(first.page), '85');
    } finally {
      await app.close();
    }
  });

  test('s’inscrire avec une identité déjà prise bascule sur « retrouver mon profil »', T, async () => {
    const app = await startApp();
    const first = await newPage(app);
    const second = await newPage(app);
    try {
      await registerViaUi(first.page, app.base, { prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
      await second.page.goto(app.base);
      await second.page.locator('#f-prenom').fill('lea');
      await second.page.locator('#f-nom').fill('martin');
      await second.page.locator('#f-classe').fill('bts 1');
      await second.page.getByRole('button', { name: "C'est parti !" }).click();
      await second.page.getByText('Ce profil existe déjà').waitFor();
      assert.equal(await second.page.locator('#f-recoveryCode').isVisible(), true);
      assert.equal(await second.page.locator('#f-prenom').inputValue(), 'Lea'); // ce qui a été saisi, normalisé (casse) par le serveur
    } finally {
      await app.close();
    }
  });
});

describe('sessions', () => {
  test('profil supprimé par l’admin pendant que l’élève a la page ouverte : retour à l’accueil, sans rechargement', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base, { prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
      await claimAndDismiss(page, app.free((c) => c.points === 85).code);
      assert.equal(await pointsShown(page), '85');

      const id = app.db.prepare('SELECT id FROM players').get().id;
      app.game.deletePlayer(id); // l'admin supprime le profil
      await page.getByText(/ne reconnaît plus cet appareil/).waitFor({ timeout: 10_000 });
      assert.equal(await page.locator('#f-prenom').isVisible(), true);
      assert.equal(await page.locator('.points-big').count(), 0, 'plus aucun point fantôme à l’écran');
    } finally {
      await app.close();
    }
  });

  test('un profil supprimé dont l’identifiant est réattribué à un NOUVEL élève n’affiche pas les points du nouveau', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base, { prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
      await claimAndDismiss(page, app.free((c) => c.points === 85).code);
      const id = app.db.prepare('SELECT id FROM players').get().id;
      app.game.deletePlayer(id);
      const other = app.game.register({ prenom: 'Omar', nom: 'Said', classe: 'E1' }, 'seed'); // SQLite réattribue le même id
      assert.equal(other.profile.player.id, id, 'précondition : même identifiant réutilisé');
      app.game.claim(id, app.free((c) => c.points === 55).code);
      await page.getByText(/ne reconnaît plus cet appareil/).waitFor({ timeout: 10_000 });
    } finally {
      await app.close();
    }
  });

  test('déconnexion alors que le réseau est coupé : au retour du réseau, le cookie ne reconnecte PAS le profil quitté', T, async () => {
    const app = await startApp();
    const { context, page } = await newPage(app);
    try {
      await registerViaUi(page, app.base, { prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' });
      await claimAndDismiss(page, app.free((c) => c.points === 30).code);
      await page.getByRole('button', { name: 'Moi' }).click();

      await context.setOffline(true);
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Changer de profil sur cet appareil' }).click();
      await page.locator('#f-prenom').waitFor(); // l'écran d'accueil s'affiche tout de suite

      await context.setOffline(false);
      await page.reload();
      await page.locator('#f-prenom').waitFor({ timeout: 15_000 });
      assert.equal(await page.locator('#code').count(), 0, 'surtout pas reconnecté en silence');
      // et le serveur a bien retiré l'appareil
      assert.equal(app.db.prepare('SELECT COUNT(*) c FROM devices').get().c, 0);
    } finally {
      await app.close();
    }
  });

  test('après une déconnexion hors ligne, se reconnecter ensuite à un profil ne le déconnecte pas au rechargement', T, async () => {
    const app = await startApp();
    const { context, page } = await newPage(app);
    try {
      const { recoveryCode } = await registerViaUi(page, app.base, { prenom: 'Zoé', nom: 'Bernard', classe: 'CAP1' });
      await page.getByRole('button', { name: 'Moi' }).click();
      await context.setOffline(true);
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Changer de profil sur cet appareil' }).click();
      await page.locator('#f-prenom').waitFor();
      await context.setOffline(false);

      // l'élève se reconnecte tout de suite (sans recharger) : la déconnexion en attente ne doit pas viser ce nouvel appareil
      // (après une déconnexion, l'accueil s'ouvre déjà sur « Retrouve ton profil »)
      await page.locator('#f-recoveryCode').waitFor({ state: 'visible' });
      await page.locator('#f-prenom').fill('Zoé');
      await page.locator('#f-nom').fill('Bernard');
      await page.locator('#f-classe').fill('CAP1');
      await page.locator('#f-recoveryCode').fill(recoveryCode);
      await page.getByRole('button', { name: 'Retrouver mon profil' }).click();
      await page.locator('#code').waitFor();
      await page.reload();
      await page.locator('#code').waitFor({ timeout: 15_000 });
    } finally {
      await app.close();
    }
  });
});

describe('codes à usage unique', () => {
  test('un code déjà utilisé par un autre élève est refusé, sans point', T, async () => {
    const app = await startApp();
    const a = await newPage(app);
    const b = await newPage(app);
    try {
      await registerViaUi(a.page, app.base, { prenom: 'Alice', nom: 'Durand', classe: 'A1' });
      await registerViaUi(b.page, app.base, { prenom: 'Bastien', nom: 'Petit', classe: 'B1' });
      const paper = app.free((c) => c.points === 55);
      await claimAndDismiss(a.page, paper.code);

      await claimViaUi(b.page, paper.code);
      await b.page.getByText('Trop tard').waitFor();
      assert.equal(await b.page.locator('.reveal').count(), 0, 'aucune animation de victoire');
      assert.equal(await pointsShown(b.page), '0');
      assert.equal(await pointsShown(a.page), '55');
    } finally {
      await app.close();
    }
  });

  test('code incomplet, inconnu : messages clairs, rien n’est perdu', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      await page.locator('#code').fill('ABC');
      await page.getByRole('button', { name: 'Valider le code' }).click();
      await page.getByText(/Il manque 5 caractères/).waitFor();
      await page.locator('#code').fill('AAAA-AAAA');
      await page.getByRole('button', { name: 'Valider le code' }).click();
      await page.getByText(/n'existe pas/).waitFor();
      assert.equal(await pointsShown(page), '0');
    } finally {
      await app.close();
    }
  });

  test('la saisie se formate toute seule (majuscules, tiret) et accepte un collage', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      await page.locator('#code').fill('');
      await page.locator('#code').pressSequentially('k7q2m9xp');
      assert.equal(await page.locator('#code').inputValue(), 'K7Q2-M9XP');
      await page.locator('#code').fill('  k7q2 m9xp  zz');
      assert.equal(await page.locator('#code').inputValue(), 'K7Q2-M9XP');
    } finally {
      await app.close();
    }
  });

  test('rejouer SON propre code ne rapporte rien de plus', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      const paper = app.free((c) => c.points === 45);
      await claimAndDismiss(page, paper.code);
      await claimViaUi(page, paper.code);
      await page.getByText(/déjà à toi/).waitFor();
      assert.equal(await page.locator('.reveal').count(), 0);
      assert.equal(await pointsShown(page), '45');
    } finally {
      await app.close();
    }
  });
});

describe('classement en direct', () => {
  test('un autre élève marque des points : mon classement bouge SANS recharger la page', T, async () => {
    const app = await startApp();
    const a = await newPage(app);
    const b = await newPage(app, DESKTOP);
    try {
      await registerViaUi(b.page, app.base, { prenom: 'Bob', nom: 'Martin', classe: 'B1' });
      await b.page.getByRole('button', { name: 'Classement' }).click().catch(() => {}); // sur grand écran, le classement est déjà là
      await b.page.evaluate(() => {
        window.__noReload = 'ok'; // disparaît si la page se recharge
      });
      await registerViaUi(a.page, app.base, { prenom: 'Alice', nom: 'Durand', classe: 'A1' });
      await claimAndDismiss(a.page, app.free((c) => c.points === 85).code);

      await b.page.waitForFunction(
        () => [...document.querySelectorAll('.board-row')].some((r) => r.textContent.includes('Alice') && r.textContent.includes('85')),
        null,
        { timeout: 8000 },
      );
      assert.equal(await b.page.evaluate(() => window.__noReload), 'ok');
      // et la place de Bob a changé dans sa propre carte
      assert.match(await b.page.locator('.me-card .chip--yellow').textContent(), /#2 sur 2/);
    } finally {
      await app.close();
    }
  });

  test('mode « poll » (tunnel sans flux continu) : le classement bouge quand même sans recharger, pastille « En direct »', T, async () => {
    const app = await startApp({ liveMode: 'poll' });
    const a = await newPage(app);
    const b = await newPage(app, DESKTOP);
    try {
      await registerViaUi(b.page, app.base, { prenom: 'Bob', nom: 'Martin', classe: 'B1' });
      await b.page.locator('.live[data-state="live"]').first().waitFor({ timeout: 10_000 });
      await b.page.evaluate(() => {
        window.__noReload = 'ok';
      });
      await registerViaUi(a.page, app.base, { prenom: 'Alice', nom: 'Durand', classe: 'A1' });
      await claimAndDismiss(a.page, app.free((c) => c.points === 85).code);
      await b.page.waitForFunction(
        () => [...document.querySelectorAll('.board-row')].some((r) => r.textContent.includes('Alice') && r.textContent.includes('85')),
        null,
        { timeout: 10_000 },
      );
      assert.equal(await b.page.evaluate(() => window.__noReload), 'ok');
      assert.equal(await b.page.locator('.live[data-state="live"]').count() > 0, true);
      assert.equal(app.hub.size, 0, 'aucun flux continu ouvert');
    } finally {
      await app.close();
    }
  });

  test('coupure réseau puis retour : l’écran se resynchronise tout seul', T, async () => {
    const app = await startApp();
    const a = await newPage(app);
    const b = await newPage(app, DESKTOP);
    try {
      await registerViaUi(b.page, app.base, { prenom: 'Bob', nom: 'Martin', classe: 'B1' });
      await b.page.locator('.live[data-state="live"]').first().waitFor();
      await b.context.setOffline(true);
      await b.page.locator('.live:not([data-state="live"])').first().waitFor({ timeout: 15_000 });

      await registerViaUi(a.page, app.base, { prenom: 'Alice', nom: 'Durand', classe: 'A1' });
      await claimAndDismiss(a.page, app.free((c) => c.points === 55).code);

      await b.context.setOffline(false);
      await b.page.waitForFunction(
        () => [...document.querySelectorAll('.board-row')].some((r) => r.textContent.includes('Alice') && r.textContent.includes('55')),
        null,
        { timeout: 20_000 },
      );
      await b.page.locator('.live[data-state="live"]').first().waitFor({ timeout: 20_000 });
    } finally {
      await app.close();
    }
  });

  test('le classement public est consultable sans compte', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      app.game.register({ prenom: 'Camille', nom: 'Roux', classe: 'C1' }, 'seed');
      await page.goto(app.base);
      await page.getByRole('button', { name: /Voir le classement/ }).click();
      await page.locator('.board-row', { hasText: 'Camille Roux' }).waitFor();
    } finally {
      await app.close();
    }
  });
});

describe('robustesse', () => {
  test('redémarrage du serveur : le profil, les points et l’appareil sont retrouvés', T, async () => {
    const file = path.join(tempDir('cfa-restart-'), 'restart.db');
    let app = await startApp({ file });
    const { port } = app;
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base, { prenom: 'Nina', nom: 'Faure', classe: 'D1' });
      const paper = app.free((c) => c.points === 60);
      await claimAndDismiss(page, paper.code);
      await app.close();

      app = await startApp({ file, port }); // même base, même port : « le serveur a redémarré »
      await page.reload();
      await page.locator('#code').waitFor();
      assert.equal(await pointsShown(page), '60');
      assert.match(await page.locator('.me-card__hello').textContent(), /Nina/);

      // et le papier reste consommé pour tout le monde
      const other = app.game.register({ prenom: 'Omar', nom: 'Said', classe: 'E1' }, 'seed');
      assert.throws(() => app.game.claim(other.profile.player.id, paper.code), /déjà validé/);
    } finally {
      await app.close();
    }
  });

  test('API injoignable au chargement : écran « pas de réseau », puis reprise automatique au retour', T, async () => {
    const app = await startApp();
    const { page } = await newPage(app);
    try {
      await registerViaUi(page, app.base);
      await claimAndDismiss(page, app.free((c) => c.points === 30).code);

      await page.route('**/api/me', (route) => route.abort('internetdisconnected')); // le réseau de l'école flanche
      await page.reload();
      await page.getByText('On n’arrive pas à te joindre').waitFor({ timeout: 20_000 });
      assert.equal(await page.getByText(/Rien n’est perdu/).isVisible(), true);

      await page.unroute('**/api/me'); // le réseau revient : la page se relance toute seule
      await page.locator('#code').waitFor({ timeout: 20_000 });
      assert.equal(await pointsShown(page), '30');
    } finally {
      await app.close();
    }
  });
});

describe('administration', () => {
  test('jeton refusé / accepté, impression des 80 papiers, libération d’un papier', T, async () => {
    const app = await startApp();
    const player = await newPage(app);
    const admin = await newPage(app, DESKTOP);
    try {
      await registerViaUi(player.page, app.base, { prenom: 'Léa', nom: 'Martin', classe: 'BTS1' });
      const paper = app.free((c) => c.points === 85);
      await claimAndDismiss(player.page, paper.code);

      await admin.page.goto(`${app.base}/admin/`);
      await admin.page.locator('#token').fill('mauvais');
      await admin.page.getByRole('button', { name: 'Se connecter' }).click();
      await admin.page.getByText('Jeton invalide').waitFor();
      await admin.page.locator('#token').fill(app.adminToken);
      await admin.page.getByRole('button', { name: 'Se connecter' }).click();
      await admin.page.getByRole('heading', { name: 'Par école' }).waitFor();
      assert.match(await admin.page.locator('.tile').nth(2).textContent(), /1 \/ 80/);

      await admin.page.getByRole('button', { name: 'Imprimer' }).click();
      assert.equal(await admin.page.locator('.slip').count(), 80);
      const codes = await admin.page.locator('.slip__code').allTextContents();
      assert.equal(new Set(codes).size, 80);
      assert.ok(codes.includes(formatCode(paper.code)));

      await admin.page.getByRole('button', { name: 'Papiers' }).click();
      admin.page.once('dialog', (d) => d.accept());
      await admin.page.locator('tr', { hasText: formatCode(paper.code) }).getByRole('button', { name: 'Libérer' }).click();
      await admin.page.locator('tr', { hasText: formatCode(paper.code) }).getByText('Caché').waitFor();

      // le joueur voit ses points retirés (resynchronisation par le classement en direct)
      await player.page.waitForFunction(() => document.querySelector('.points-big')?.textContent.trim() === '0', null, { timeout: 10_000 });
    } finally {
      await app.close();
    }
  });
});
