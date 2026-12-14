// ╔════════════════════════════════════════════════════════════════════════════╗
// ║  CHASSE AU CFA — VÉRIFICATION AVANT LE JOUR J                               ║
// ║  Teste de bout en bout, avec les VRAIS tickets, sans toucher aux vraies     ║
// ║  données : tout se passe dans un dossier temporaire, effacé à la fin.       ║
// ╚════════════════════════════════════════════════════════════════════════════╝
//
//   node scripts/verifier.mjs                  (ou double-clic sur VERIFIER-LA-CHASSE)
//   options : --seed <fichier>  --papiers <dossier>  --data <dossier>  --rapport <fichier>  --sans-navigateur  --sans-internet
//
// 1. Ce PC : Node.js, dépendances.
// 2. Les tickets : papiers-seed.txt valide ; chaque feuille de tickets (papiers/tickets-*.html) contient exactement
//    ces 80 codes, avec les bons points et un QR code qui mène à la page relais avec SON code.
// 3. La vraie base (data/) : mêmes codes que les tickets, et pas de reste d'un essai.
// 4. Parcours dans un vrai navigateur (Chrome ou Edge de ce PC) : QR pris en photo avant l'inscription → inscription →
//    ticket validé ; même ticket par un autre élève → « Trop tard ! » ; le bouton « Scanner » s'ouvre.
// 5. Répétition complète par l'API : 100 élèves, les 80 codes disputés à plusieurs → un seul gagnant par code,
//    2 500 points au total, export des résultats, redémarrage du serveur sans rien perdre.
// 6. Internet : page relais des QR codes (GitHub Pages) en ligne, Cloudflare (tunnel) joignable.
//
// Rien n'est écrit dans data/. Un rapport est enregistré dans « verification-<date>.txt ».
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RELAY, levelInfo, ticketLink } from '../server/config.js';
import { formatCode } from '../server/codes.js';
import { fingerprint, parseSeed } from '../server/papers.js';
import { qrSvg } from './ticket-designs.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

/* ---------- affichage + rapport ---------- */
const C = process.stdout.isTTY ? { b: '\x1b[1m', g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', c: '\x1b[36m', m: '\x1b[35m', x: '\x1b[0m' } : { b: '', g: '', y: '', r: '', c: '', m: '', x: '' };
const report = [];
const counts = { ok: 0, warn: 0, fail: 0 };
const line = (text, plain = text) => {
  console.log(text);
  report.push(plain);
};
const section = (title) => line(`\n${C.c}${C.b}${title}${C.x}`, `\n${title}`);
const ok = (msg) => {
  counts.ok += 1;
  line(`  ${C.g}✔${C.x} ${msg}`, `  ✔ ${msg}`);
};
const warn = (msg, fix = '') => {
  counts.warn += 1;
  line(`  ${C.y}⚠ ${msg}${C.x}${fix ? `\n      → ${fix}` : ''}`, `  ⚠ ${msg}${fix ? `\n      → ${fix}` : ''}`);
};
const fail = (msg, fix = '') => {
  counts.fail += 1;
  line(`  ${C.r}${C.b}✗ ${msg}${C.x}${fix ? `\n      ${C.r}→ ${fix}${C.x}` : ''}`, `  ✗ ${msg}${fix ? `\n      → ${fix}` : ''}`);
};
const check = (cond, okMsg, failMsg, fix) => (cond ? ok(okMsg) : fail(failMsg ?? okMsg, fix));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmpDirs = [];
const servers = new Set();
const cleanup = () => {
  for (const s of servers) s.kill();
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
};
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

line(`\n${C.m}${C.b}  🔎  CHASSE AU CFA — VÉRIFICATION AVANT LE JOUR J${C.x}`, '  CHASSE AU CFA — VÉRIFICATION AVANT LE JOUR J');
line(`  ${new Date().toLocaleString('fr-FR')} · ${os.hostname()} · ${process.platform}`);

/* ================================================================ 1. ce PC */
section('1. Ce PC');
const major = Number(process.versions.node.split('.')[0]);
check(major >= 22, `Node.js ${process.versions.node}`, `Node.js ${process.versions.node} est trop ancien`, 'installez la version LTS depuis https://nodejs.org');
try {
  const { default: Database } = await import('better-sqlite3');
  new Database(':memory:').close();
  ok('Base de données (better-sqlite3) opérationnelle');
} catch (err) {
  fail(`Base de données inutilisable : ${err.message.split('\n')[0]}`, 'supprimez le dossier node_modules puis relancez (réinstallation automatique)');
}

/* ================================================================ 2. les tickets */
section('2. Les tickets imprimés');
const seedFile = [opt('seed'), path.join(ROOT, 'papiers-seed.txt'), path.join(path.resolve(opt('papiers') ?? path.join(ROOT, 'papiers')), 'papiers-seed.txt')].filter(Boolean).find((f) => fs.existsSync(f));
let papers = null;
let seedText = '';
let fp = '';
if (!seedFile) {
  fail('papiers-seed.txt introuvable (la liste des codes imprimés)', `placez-le dans ${ROOT} ou dans ${path.join(ROOT, 'papiers')}`);
} else {
  try {
    seedText = fs.readFileSync(seedFile, 'utf8').trim();
    papers = parseSeed(seedText);
    fp = fingerprint(papers);
    ok(`papiers-seed.txt valide : 80 codes, ${papers.reduce((a, p) => a + p.points, 0)} points, empreinte ${C.b}${fp}${C.x} (${path.relative(ROOT, seedFile)})`);
  } catch (err) {
    fail(`papiers-seed.txt invalide : ${err.message}`, 'ne le modifiez jamais à la main ; reprenez la copie faite à la génération des tickets');
  }
}

if (papers) {
  const byCode = new Map(papers.map((p) => [formatCode(p.code), p]));
  const dir = path.resolve(opt('papiers') ?? path.join(ROOT, 'papiers'));
  const sheets = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^tickets-.+-(avec|sans)-legende(-a3)?\.html$/.test(f)) : [];
  if (sheets.length === 0) warn('Aucune feuille de tickets trouvée dans papiers/ : impossible de vérifier ce qui est imprimé', 'gardez les fichiers tickets-*.html et .pdf produits avec les tickets, à côté de papiers-seed.txt');
  for (const name of sheets.sort()) {
    const html = fs.readFileSync(path.join(dir, name), 'utf8');
    const slips = html.split('<div class="slip">').slice(1);
    const problems = [];
    const seen = new Set();
    let withQr = 0;
    for (const slip of slips) {
      const code = /class="code">([A-Z0-9]{4}-[A-Z0-9]{4})</.exec(slip)?.[1];
      const paper = code && byCode.get(code);
      if (!paper) {
        problems.push(`code ${code ?? '?'} absent de papiers-seed.txt`);
        continue;
      }
      if (seen.has(code)) problems.push(`code ${code} imprimé deux fois`);
      seen.add(code);
      const pts = Number(/(\d+)<\/strong>/.exec(slip)?.[1] ?? /class="pts">(\d+) pts/.exec(slip)?.[1]);
      if (pts !== paper.points) problems.push(`${code} : ${pts} pts imprimés au lieu de ${paper.points}`);
      const svg = /<div class="qr">(<svg[\s\S]*?<\/svg>)<\/div>/.exec(slip)?.[1];
      if (svg) {
        withQr += 1;
        if (svg !== qrSvg(ticketLink(paper.code))) problems.push(`${code} : le QR code ne mène pas à ${RELAY.url}?c=${paper.code}`);
      }
      if (/-sans-legende/.test(name) && /Facile|Intermédiaire|Difficile/.test(slip)) problems.push(`${code} : le niveau est écrit sur un ticket « sans légende »`);
    }
    if (slips.length !== 80) problems.unshift(`${slips.length} tickets au lieu de 80`);
    if (seen.size !== 80 && slips.length === 80) problems.push(`${80 - seen.size} code(s) de papiers-seed.txt absent(s)`);
    if (!html.includes(`empreinte ${fp}`)) problems.push(`l'empreinte imprimée n'est pas ${fp}`);
    const pdf = path.join(dir, name.replace(/\.html$/, '.pdf'));
    const qrNote = withQr === 80 ? ', 80 QR codes corrects' : withQr === 0 ? ', sans QR code' : `, ${withQr} QR codes seulement`;
    if (problems.length) fail(`${name} : ${problems.length} problème(s) — ${problems.slice(0, 3).join(' ; ')}${problems.length > 3 ? '…' : ''}`, 'NE PAS imprimer cette feuille : régénérez-la avec « node scripts/generate-papers.mjs --seed papiers/papiers-seed.txt »');
    else ok(`${name} : 80 tickets = papiers-seed.txt, bons points${qrNote}`);
    if (!fs.existsSync(pdf)) warn(`${path.basename(pdf)} absent`, 'ouvrez la page .html dans un navigateur et imprimez-la en PDF (100 %, graphiques d’arrière-plan cochés)');
    else if (fs.statSync(pdf).mtimeMs + 60_000 < fs.statSync(path.join(dir, name)).mtimeMs) warn(`${path.basename(pdf)} est plus ancien que ${name}`, 'le PDF ne correspond peut-être plus : régénérez les tickets');
    else {
      // Qualité d'impression : une police « Type 3 » ou une image dans le PDF = texte ou QR pixelisés sur papier.
      const bytes = fs.readFileSync(pdf).toString('latin1');
      if (bytes.includes('/Type3')) warn(`${path.basename(pdf)} : ancienne version, son texte peut sortir pixelisé à l'impression`, 'régénérez les tickets avec la version actuelle de l’appli (même papiers-seed.txt, mêmes codes)');
      else if (/\/Subtype\s*\/Image/.test(bytes)) warn(`${path.basename(pdf)} contient des images : elles peuvent sortir floues à l'impression`);
      else ok(`${path.basename(pdf)} : 100 % vectoriel (texte et QR nets à toute résolution)`);
    }
  }
}

/* ================================================================ 3. la vraie base */
section('3. La vraie base (data/) — lecture seule');
const realDb = path.join(path.resolve(opt('data') ?? path.join(ROOT, 'data')), 'chasse.db');
if (!fs.existsSync(realDb)) ok('Pas encore de base : elle sera créée au premier lancement avec les codes de papiers-seed.txt');
else {
  try {
    const { default: Database } = await import('better-sqlite3');
    const { readPapers } = await import('../server/papers.js');
    const db = new Database(realDb, { readonly: true, fileMustExist: true });
    const stored = readPapers(db);
    const players = db.prepare('SELECT COUNT(*) AS n FROM players').get().n;
    const claims = db.prepare('SELECT COUNT(*) AS n FROM claims').get().n;
    db.close();
    if (papers) {
      check(fingerprint(stored) === fp, `La base contient les codes des tickets (empreinte ${fp})`, `La base contient D'AUTRES codes (empreinte ${fingerprint(stored)}) que les tickets (${fp})`, 'le lanceur refusera de démarrer : renommez le dossier data/ (ex. data-ancien/) avant le jour J');
    }
    if (players || claims) warn(`La base contient déjà ${players} joueur(s) et ${claims} papier(s) validé(s)`, 'si c’était un essai : renommez le dossier data/ en data-essai/ avant le jour J (sinon ces points compteront)');
    else ok('Aucun joueur ni papier validé : la base est prête');
  } catch (err) {
    warn(`Base illisible (${err.message.split('\n')[0]}) — le lanceur est peut-être ouvert`, 'fermez LANCER-LA-CHASSE puis relancez la vérification');
  }
}

/* ---------- serveur de répétition : le VRAI serveur, dans un dossier temporaire ---------- */
const ADMIN = randomBytes(18).toString('base64url');
async function startServer(dataDir) {
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dataDir, ADMIN_TOKEN: ADMIN, PAPERS_SEED: seedText, GAME_OPENS_AT: '', LIVE_MODE: 'poll', TRUST_PROXY: 'false', NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.add(proc);
  let log = '';
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`démarrage trop long :\n${log.slice(-800)}`)), 20_000);
    proc.stdout.on('data', (chunk) => {
      log += chunk;
      const m = /"port":(\d+)/.exec(log);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
    proc.stderr.on('data', (chunk) => {
      log += chunk;
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`serveur arrêté (code ${code}) :\n${log.slice(-800)}`));
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const stop = () =>
    new Promise((resolve) => {
      if (proc.exitCode !== null) return resolve();
      proc.once('exit', resolve);
      proc.kill('SIGTERM');
    }).then(() => servers.delete(proc));
  return { base, stop };
}
async function call(base, method, url, { token, body, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (admin) headers.authorization = `Bearer ${ADMIN}`;
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* CSV, HTML */
  }
  return { status: res.status, json, text };
}
// Prénoms en lettres seulement (règle du jeu) : « Eleve ba », « Eleve bb »…
const letters = (n) => String.fromCharCode(97 + Math.floor(n / 26) % 26) + String.fromCharCode(97 + (n % 26));
const register = (base, i, tag = 'rep') =>
  call(base, 'POST', '/api/register', { body: { prenom: `Eleve ${letters(i)}`, nom: `Repetition`, classe: `T${i % 9}`, nonce: `verif-${tag}-${i}-`.padEnd(24, 'x') } });

let dataDir = null;
let server = null;
if (papers) {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfa-verification-'));
  tmpDirs.push(dataDir);
  try {
    server = await startServer(dataDir);
  } catch (err) {
    section('4. Serveur de répétition');
    fail(`Le serveur ne démarre pas avec les vrais codes : ${err.message.split('\n')[0]}`, 'envoyez ce rapport à la personne qui a préparé l’appli');
  }
}

/* ================================================================ 4. navigateur */
const browserCode = papers?.find((p) => p.points === 85) ?? papers?.[0];
let browserClaimed = false; // ce ticket a-t-il vraiment été validé pendant l'étape navigateur ?
if (server) {
  section('4. Parcours d’un élève dans un vrai navigateur');
  if (flag('sans-navigateur')) warn('Étape sautée (--sans-navigateur)');
  else {
    let chromium = null;
    try {
      ({ chromium } = await import('playwright-core'));
    } catch {
      warn('Module de pilotage du navigateur absent : étape sautée', 'lancez VERIFIER-LA-CHASSE (il l’installe), ou « npm install » dans le dossier de l’appli');
    }
    let browser = null;
    if (chromium) {
      const tries = [{ channel: 'chrome' }, { channel: 'msedge' }, ...[process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'].filter((p) => p && fs.existsSync(p)).map((executablePath) => ({ executablePath }))];
      for (const t of tries) {
        try {
          browser = await chromium.launch({ ...t, headless: true, args: ['--no-sandbox'] });
          ok(`Navigateur : ${t.channel === 'msedge' ? 'Microsoft Edge' : t.channel === 'chrome' ? 'Google Chrome' : 'Chromium'} ${browser.version()}`);
          break;
        } catch {
          /* suivant */
        }
      }
      if (!browser) warn('Ni Chrome ni Edge trouvés sur ce PC : étape sautée', 'installez Google Chrome pour cette vérification (la chasse elle-même n’en a pas besoin)');
    }
    if (browser) {
      const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'fr-FR' };
      const T = 30_000;
      try {
        const link = new URL(ticketLink(browserCode.code)); // ce que contient le QR imprimé
        const target = `${server.base}/?c=${link.searchParams.get('c')}`; // ce vers quoi la page relais renvoie
        const a = await (await browser.newContext(phone)).newPage();
        const errors = [];
        a.on('pageerror', (e) => errors.push(e.message));
        await a.goto(target);
        await a.getByText(/scanné ! Inscris-toi/).waitFor({ timeout: T });
        ok(`QR pris en photo sans compte : l'appli s'ouvre et annonce le ticket ${formatCode(browserCode.code)}`);
        await a.locator('#f-prenom').fill('Léa');
        await a.locator('#f-nom').fill('Verification');
        await a.locator('#f-classe').fill('TEST');
        await a.getByRole('button', { name: "C'est parti !" }).click();
        await a.getByRole('button', { name: /J’ai noté mon code/ }).click({ timeout: T });
        await a.locator('.reveal').waitFor({ timeout: T });
        browserClaimed = true;
        const shownLevel = await a.locator('.reveal').getAttribute('data-level');
        await a.getByRole('button', { name: 'Continuer' }).click({ timeout: T });
        const pts = (await a.locator('.points-big').textContent()).replace(/\s/g, '');
        check(
          pts === String(browserCode.points) && shownLevel === browserCode.level,
          `Inscription puis validation automatique : animation « ${levelInfo(browserCode.level).place} », ${pts} pts`,
          `Validation incorrecte : ${pts} pts / niveau ${shownLevel} au lieu de ${browserCode.points} / ${browserCode.level}`,
        );

        const b = await (await browser.newContext(phone)).newPage();
        b.on('pageerror', (e) => errors.push(e.message));
        await b.goto(server.base);
        await b.locator('#f-prenom').fill('Tom');
        await b.locator('#f-nom').fill('Verification');
        await b.locator('#f-classe').fill('TEST');
        await b.getByRole('button', { name: "C'est parti !" }).click();
        await b.getByRole('button', { name: /J’ai noté mon code/ }).click({ timeout: T });
        await b.goto(target);
        const oops = b.getByRole('alertdialog', { name: 'Ticket déjà validé' });
        await oops.waitFor({ timeout: T });
        const anonymous = (await oops.getByText(/Léa|Verification/).count()) === 0;
        check(anonymous, 'Même ticket scanné par un autre élève : écran « Trop tard ! », sans dire qui l’a', 'L’écran « Trop tard ! » affiche le nom de l’élève qui a le ticket');
        await b.getByRole('button', { name: 'Continuer la chasse' }).click();
        await b.getByRole('button', { name: /Scanner le QR code/ }).click();
        await b.getByRole('dialog', { name: 'Scanner un ticket' }).waitFor({ timeout: T });
        await b.getByRole('dialog', { name: 'Scanner un ticket' }).getByRole('button').click(); // Fermer / Taper le code
        ok('Bouton « Scanner le QR code » : la fenêtre du scanner s’ouvre et se ferme');
        check(errors.length === 0, 'Aucune erreur dans la page', `Erreurs dans la page : ${errors.slice(0, 2).join(' | ')}`);
      } catch (err) {
        fail(`Parcours interrompu : ${err.message.split('\n')[0]}`, 'relancez la vérification ; si ça se reproduit, envoyez ce rapport');
      } finally {
        await browser.close();
      }
    }
  }
}

/* ================================================================ 5. répétition complète */
if (server) {
  section('5. Répétition complète (100 élèves, les 80 vrais codes, dossier temporaire)');
  try {
    const overview = await call(server.base, 'GET', '/api/admin/overview', { admin: true });
    check(overview.json?.fingerprint === fp, `Le serveur a chargé les codes des tickets (empreinte ${fp})`, `Empreinte du serveur ${overview.json?.fingerprint} ≠ ${fp}`);

    const N = 100;
    const students = (await Promise.all(Array.from({ length: N }, (_, i) => register(server.base, i)))).map((r) => r.json?.token);
    check(students.every(Boolean), `${N} inscriptions simultanées réussies`, `${students.filter((t) => !t).length} inscription(s) échouée(s)`);

    // Chaque code est tenté par 3 élèves EN MÊME TEMPS : un seul doit gagner.
    let winners = 0;
    let refusedOk = 0;
    const issues = [];
    const owner = new Map();
    let k = 0;
    await Promise.all(
      papers.map(async (p, idx) => {
        const rivals = [0, 1, 2].map(() => students[(k++ * 37 + idx) % N]);
        const results = await Promise.all(rivals.map((token) => call(server.base, 'POST', '/api/claim', { token, body: { code: formatCode(p.code).toLowerCase() } })));
        const won = results.filter((r) => r.status === 200 && !r.json.alreadyMine);
        const lost = results.filter((r) => r.status === 409);
        const alreadyTaken = browserClaimed && p === browserCode; // validé pendant l'étape navigateur
        if (won.length !== (alreadyTaken ? 0 : 1)) issues.push(`${formatCode(p.code)} : ${won.length} gagnant(s)`);
        for (const w of won) {
          winners += 1;
          owner.set(p.code, w.json.player.id);
          if (w.json.points !== p.points || w.json.level.key !== p.level) issues.push(`${formatCode(p.code)} : ${w.json.points} pts / ${w.json.level.key} au lieu de ${p.points} / ${p.level}`);
        }
        for (const l of lost) {
          if (l.json?.error === 'already_claimed' && typeof l.json.at === 'number' && !/Eleve|Repetition|Léa/.test(l.text)) refusedOk += 1;
          else issues.push(`${formatCode(p.code)} : refus mal formé`);
        }
        if (won.length + lost.length !== 3) issues.push(`${formatCode(p.code)} : réponse inattendue (${results.map((r) => r.status).join(', ')})`);
      }),
    );
    const expectedWinners = browserClaimed ? 79 : 80;
    check(issues.length === 0 && winners === expectedWinners, `Les 80 codes acceptés, chacun par UN seul élève (240 tentatives simultanées)`, `${issues.length} problème(s) : ${issues.slice(0, 3).join(' ; ')}`);
    check(refusedOk === 240 - expectedWinners, `${refusedOk} doublons refusés proprement (« Trop tard », sans nom)`, `${240 - expectedWinners - refusedOk} refus incorrects`);

    const wrong = await call(server.base, 'POST', '/api/claim', { token: students[0], body: { code: 'AAAA-AAAA' } });
    check(wrong.status === 404 && wrong.json?.error === 'unknown_code', 'Un code inventé est refusé (« ticket inconnu »)', `Code inventé : réponse ${wrong.status}`);
    const page = await call(server.base, 'GET', `/?c=${papers[0].code}`);
    check(page.status === 200 && page.text.includes('<div id="app">'), 'Les liens des QR codes ouvrent bien l’appli', `Lien de QR code : réponse ${page.status}`);

    const board = await call(server.base, 'GET', '/api/leaderboard');
    const totals = board.json?.totals;
    const sum = board.json?.players.reduce((a, p) => a + p.points, 0);
    const expectedTotal = papers.reduce((a, p) => a + p.points, 0);
    check(totals?.found === 80 && totals?.points === expectedTotal && sum === expectedTotal, `Classement : 80/80 papiers trouvés, ${expectedTotal} points distribués, sans erreur`, `Classement incohérent : ${totals?.found}/80 papiers, ${totals?.points} pts, somme des joueurs ${sum}`);

    const csv = await call(server.base, 'GET', '/api/admin/export/resultats.csv', { admin: true });
    check(csv.status === 200 && csv.text.split('\n').filter((l) => l.trim()).length >= N + 1, 'Export des résultats (CSV) opérationnel', `Export des résultats : réponse ${csv.status}`);

    // Panne simulée : le serveur s'arrête et redémarre (c'est ce que fait le lanceur) → rien ne doit être perdu.
    const before = JSON.stringify(board.json.players.map((p) => [p.id, p.points, p.found]));
    await server.stop();
    server = await startServer(dataDir);
    const after = await call(server.base, 'GET', '/api/leaderboard');
    const me = await call(server.base, 'GET', '/api/me', { token: students[1] });
    check(
      JSON.stringify(after.json.players.map((p) => [p.id, p.points, p.found])) === before && me.status === 200,
      'Redémarrage du serveur : classement identique, élèves toujours connectés',
      'Des données ont changé après le redémarrage',
    );
  } catch (err) {
    fail(`Répétition interrompue : ${err.message.split('\n')[0]}`, 'envoyez ce rapport à la personne qui a préparé l’appli');
  } finally {
    await server?.stop();
  }
}

/* ================================================================ 6. internet */
section('6. Internet : page relais des QR codes et tunnel');
if (flag('sans-internet')) warn('Étape sautée (--sans-internet)');
else {
  try {
    const res = await fetch(`${RELAY.url}?verification=${Date.now()}`, { signal: AbortSignal.timeout(10_000) });
    const text = await res.text();
    if (res.ok && text.includes('Page relais des QR codes')) {
      ok(`Page relais en ligne : ${RELAY.url}`);
      const addr = await fetch(`${RELAY.url}adresse.txt?t=${Date.now()}`, { signal: AbortSignal.timeout(10_000) });
      const current = (await addr.text()).split(/\r?\n/).map((l) => l.trim()).find((l) => /^https?:\/\//.test(l) && !l.includes('exemple'));
      if (addr.ok) ok(`adresse.txt lisible — elle renvoie actuellement vers : ${current ?? '(pas encore d’adresse : « chasse pas encore ouverte »)'}`);
      else fail(`adresse.txt introuvable (HTTP ${addr.status})`, 'le fichier docs/adresse.txt doit exister sur la branche main');
      ok('Le jour J, le lanceur donnera l’adresse à y coller et vérifiera toutes les 30 s');
    } else {
      fail(`Page relais des QR codes hors ligne (HTTP ${res.status}) : les QR des tickets ne mèneront nulle part`, `rendez le dépôt public, fusionnez la pull request, puis Settings → Pages → main /docs (voir docs/LISEZMOI.md). En attendant : bouton « Scanner » de l'appli ou saisie du code.`);
    }
  } catch (err) {
    warn(`Impossible de joindre ${RELAY.url} (${err.cause?.code ?? err.message})`, 'pas d’Internet sur ce PC ? Refaites la vérification connecté au réseau de l’école');
  }
  try {
    await fetch('https://api.trycloudflare.com/', { signal: AbortSignal.timeout(10_000) });
    ok('Cloudflare joignable depuis ce réseau (tunnel public gratuit)');
  } catch (err) {
    warn(`Cloudflare injoignable (${err.cause?.code ?? err.message}) : le tunnel public risque d’échouer sur ce réseau`, 'le lanceur passera alors sur le réseau local (Wi-Fi de l’école) ; testez avec REPETITION-GENERALE sur place');
  }
}

/* ================================================================ bilan */
const verdict = counts.fail ? `${counts.fail} PROBLÈME(S) À CORRIGER` : counts.warn ? 'PRÊT, avec des points à surveiller' : 'TOUT EST PRÊT POUR LE JOUR J';
section('Bilan');
line(
  `  ${counts.fail ? C.r : counts.warn ? C.y : C.g}${C.b}${verdict}${C.x} — ${counts.ok} ✔ · ${counts.warn} ⚠ · ${counts.fail} ✗`,
  `  ${verdict} — ${counts.ok} ✔ · ${counts.warn} ⚠ · ${counts.fail} ✗`,
);
line('  À faire aussi à la main (téléphones, imprimante, Wi-Fi) : voir REPETITION-GENERALE.md');
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const reportFile = path.resolve(opt('rapport') ?? path.join(ROOT, `verification-${stamp}.txt`));
fs.writeFileSync(reportFile, `${report.join('\n')}\n`);
console.log(`\n  Rapport enregistré : ${reportFile}\n`);
cleanup();
process.exitCode = counts.fail ? 1 : 0;
