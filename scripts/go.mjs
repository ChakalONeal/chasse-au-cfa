// ╔════════════════════════════════════════════════════════════════════════════╗
// ║  CHASSE AU CFA — LANCEUR « GO »                                             ║
// ║  Démarre tout sur CE PC : serveur + classement + tunnel public + affiche.   ║
// ╚════════════════════════════════════════════════════════════════════════════╝
//
//   node scripts/go.mjs                 la VRAIE chasse (exige papiers-seed.txt : les codes imprimés)
//   node scripts/go.mjs --test          une chasse d'essai (codes au hasard, données séparées dans data-test/)
//   node scripts/go.mjs --repetition    la RÉPÉTITION GÉNÉRALE : les vrais codes (tickets imprimés scannables avec de vrais
//                                       téléphones), mais dans data-repetition/ : la vraie chasse (data/) n'est jamais touchée
//   options : --sans-tunnel (réseau local uniquement)  --no-open (n'ouvre pas le navigateur)
//             --data <dossier>  --port <n>  --seed <fichier>
//
// Le tunnel est le « Quick Tunnel » gratuit de Cloudflare (sans compte). Ses limites, d'après Cloudflare :
// pas de SSE (l'appli passe donc en mode « mise à jour toutes les 4 s »), 200 requêtes simultanées au plus,
// aucune garantie de disponibilité, et une NOUVELLE adresse à chaque relance du tunnel.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { RELAY, JOUR_J_OPENS_AT, parseOpening } from '../server/config.js';
import { assertPrivateLocation, assertNoPublishedSecrets } from '../server/confidentiality.js';
import { fingerprint, parseSeed, PapersError } from '../server/papers.js';

const ROOT = path.join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const TEST = flag('test');
const REHEARSAL = !TEST && flag('repetition');
const GAME_OPENS_AT = TEST || REHEARSAL ? '' : (process.env.GAME_OPENS_AT?.trim() || JOUR_J_OPENS_AT);
const scheduledOpening = parseOpening(GAME_OPENS_AT);
const exec = promisify(execFile);
const USE_TUNNEL = !flag('sans-tunnel');
const OPEN = !flag('no-open');
const DATA_DIR = path.resolve(opt('data') ?? path.join(ROOT, TEST ? 'data-test' : REHEARSAL ? 'data-repetition' : 'data'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- affichage ---------- */
const C = process.stdout.isTTY ? { b: '\x1b[1m', g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', m: '\x1b[35m', c: '\x1b[36m', x: '\x1b[0m' } : { b: '', g: '', y: '', r: '', m: '', c: '', x: '' };
const say = (msg = '') => console.log(msg);
const step = (msg) => say(`${C.c}›${C.x} ${msg}`);
const ok = (msg) => say(`${C.g}✓${C.x} ${msg}`);
const warn = (msg) => say(`${C.y}⚠ ${msg}${C.x}`);
/** Arrête tout avec un message. Ne rend jamais la main (shutdown termine le processus). */
async function die(msg) {
  say(`\n${C.r}${C.b}✗ ${msg}${C.x}\n`);
  await shutdown(1);
}

/* ---------- état ---------- */
let server = null;
let tunnel = null;
let keepAwake = null;
let stopping = false;
let publicUrl = null;
let port = 0;
let adminToken = '';
const timers = [];

/* ---------- 1. vérifications ---------- */
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  say(`${C.r}Node.js ${process.versions.node} est trop ancien : installez la version 22 ou plus (https://nodejs.org).${C.x}`);
  process.exit(1);
}

say(`\n${C.m}${C.b}  🔎  CHASSE AU CFA — ${TEST ? 'CHASSE D’ESSAI' : REHEARSAL ? 'RÉPÉTITION GÉNÉRALE (vrais tickets, fausse chasse)' : 'LA VRAIE CHASSE'}${C.x}\n`);
if (REHEARSAL) {
  // Données à part : les points de la répétition ne se mélangent jamais à la vraie chasse (data/).
  say(`  ${C.y}Répétition : données dans ${DATA_DIR} (pour repartir de zéro : supprimez ce dossier). La vraie chasse (data/) n'est pas touchée.${C.x}\n`);
}
try {
  assertPrivateLocation(ROOT, DATA_DIR);
} catch (err) {
  warn(err.message);
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });

// Les codes imprimés
let seedText = null;
let expectedFp = null;
if (!TEST) {
  const candidates = [opt('seed'), path.join(ROOT, 'papiers-seed.txt'), path.join(ROOT, 'papiers', 'papiers-seed.txt')].filter(Boolean);
  const seedFile = candidates.find((f) => fs.existsSync(f));
  if (!seedFile) {
    say(`${C.r}${C.b}✗ Fichier « papiers-seed.txt » introuvable.${C.x}
  C'est la liste des codes IMPRIMÉS sur les tickets. Placez-le dans le dossier de l'appli :
    ${ROOT}
  (pour un simple essai sans les vrais tickets : lancez TESTER-LA-CHASSE)`);
    process.exit(1);
  }
  try {
    assertPrivateLocation(ROOT, seedFile);
    seedText = fs.readFileSync(seedFile, 'utf8').trim();
    const papers = parseSeed(seedText);
    assertNoPublishedSecrets(ROOT, papers);
    expectedFp = fingerprint(papers);
    if (expectedFp !== 'C564-B1C2') throw new PapersError('Empreinte différente du lot imprimé pour le 15 décembre (C564-B1C2). Ne régénérez pas les codes.');
  } catch (err) {
    if (err instanceof PapersError) {
      say(`${C.r}✗ papiers-seed.txt est invalide : ${err.message}${C.x}`);
      process.exit(1);
    }
    warn('Impossible de charger les tickets : ' + err.message);
    process.exit(1);
  }
  ok(`Codes des tickets chargés (empreinte ${C.b}${expectedFp}${C.x}) — ${path.basename(seedFile)}`);
}

// Jeton organisateur : créé une fois, réutilisé ensuite
const tokenFile = path.join(DATA_DIR, 'admin-token.txt');
if (fs.existsSync(tokenFile)) adminToken = fs.readFileSync(tokenFile, 'utf8').trim();
if (!adminToken) {
  adminToken = randomBytes(18).toString('base64url');
  fs.writeFileSync(tokenFile, `${adminToken}\n`, { mode: 0o600 });
}

/* ---------- 2. port libre ---------- */
const isFree = (p) =>
  new Promise((resolve) => {
    const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
    s.listen(p, '0.0.0.0');
  });
port = Number(opt('port') ?? 3000);
for (let i = 0; i < 20 && !(await isFree(port)); i += 1) port += 1;

/* ---------- 3. le serveur (relancé automatiquement s'il tombe) ---------- */
const logFile = fs.createWriteStream(path.join(DATA_DIR, 'serveur.log'), { flags: 'a' });
let serverRestarts = 0;
// Réseau local : écoute sur toutes les interfaces + flux continu. Sinon (tunnel) : seulement ce PC + interrogation.
let lanMode = !USE_TUNNEL;
let restartTimer = null; // relance automatique en attente (annulée par un changement de mode)
function startServer() {
  const env = {
    ...process.env,
    PORT: String(port),
    DATA_DIR,
    ADMIN_TOKEN: adminToken,
    HOST: lanMode ? '0.0.0.0' : '127.0.0.1',
    LIVE_MODE: lanMode ? 'stream' : 'poll',
    NODE_ENV: 'production',
    GAME_OPENS_AT,
  };
  delete env.PAPERS_SEED;
  if (seedText) env.PAPERS_SEED = seedText;
  let output = '';
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server = proc;
  const onData = (chunk) => {
    logFile.write(chunk);
    if (output.length < 20_000) output += chunk;
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.once('exit', async (code) => {
    // Un serveur remplacé (changement de mode) ne déclenche rien : seul le serveur courant est relancé.
    if (server !== proc) return;
    server = null;
    if (stopping) return;
    // Refus volontaire (codes en base ≠ codes imprimés, seed invalide) : relancer ne servirait à rien.
    const refusal = /ne sont PAS ceux de PAPERS_SEED|PAPERS_SEED invalide/.exec(output);
    if (refusal) {
      const line = output.split('\n').find((l) => l.includes(refusal[0])) ?? '';
      let msg = line;
      try {
        msg = JSON.parse(line).msg;
      } catch {
        /* texte brut */
      }
      await die(`Le serveur refuse de démarrer : ${msg}\n  Dossier de données : ${DATA_DIR}`);
      return;
    }
    serverRestarts += 1;
    warn(`Le serveur s'est arrêté (code ${code}). Relance automatique… (les données sont conservées)`);
    if (serverRestarts > 5) return await die(`Le serveur s'arrête en boucle. Détails dans ${path.join(DATA_DIR, 'serveur.log')}`);
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!stopping && !server) startServer();
    }, 1500);
  });
}

async function waitHealthy(base, timeoutMs, giveUp = () => false) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until && !giveUp()) {
    try {
      const r = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(3000) });
      if (r.ok) return true;
    } catch {
      /* pas encore prêt */
    }
    await sleep(500);
  }
  return false;
}

const local = `http://127.0.0.1:${port}`;

/** Tunnel impossible : redémarre le serveur pour qu'il soit joignable depuis le Wi-Fi (sinon il n'écoute que ce PC). */
async function switchToLan() {
  if (lanMode) return;
  step('Passage en mode réseau local…');
  lanMode = true;
  clearTimeout(restartTimer);
  restartTimer = null;
  const old = server;
  server = null; // l'ancien serveur est remplacé : son arrêt ne doit pas déclencher de relance
  if (old) {
    const exited = new Promise((r) => old.once('exit', r));
    old.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
  }
  startServer();
  if (await waitHealthy(local, 30_000)) ok('Serveur joignable depuis le réseau local de ce PC');
  else await die(`Le serveur ne redémarre pas. Détails dans ${path.join(DATA_DIR, 'serveur.log')}`);
}
const admin = async (p) => {
  const r = await fetch(`${local}/api/admin${p}`, { headers: { authorization: `Bearer ${adminToken}` }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`admin ${p} : ${r.status}`);
  return p.endsWith('.csv') ? r.text() : r.json();
};

step('Démarrage du serveur…');
startServer();
if (!(await waitHealthy(local, 20_000))) await die(`Le serveur ne répond pas. Détails dans ${path.join(DATA_DIR, 'serveur.log')}`);
const overview = await admin('/overview');
if (expectedFp && overview.fingerprint !== expectedFp) {
  await die(`Empreinte du serveur ${overview.fingerprint} ≠ empreinte des tickets ${expectedFp}. Les tickets ne fonctionneraient pas.`);
}
if (scheduledOpening !== null) {
  const status = await fetch(local + '/api/status', { signal: AbortSignal.timeout(5000) }).then(r => r.json());
  if (status.opensAt !== scheduledOpening) await die('Horaire du serveur incorrect : arrêt de sécurité.');
  ok('Ouverture automatique : ' + new Date(scheduledOpening).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + ' (heure de Paris).');
  if (status.open) warn('L’heure d’ouverture est déjà passée : les validations sont autorisées.');
  else say('Les inscriptions sont ouvertes ; les tickets seront bloqués côté serveur jusqu’à cette heure.');
}
ok(`Serveur prêt — 80 papiers, empreinte ${C.b}${overview.fingerprint}${C.x}${expectedFp ? ' = tickets imprimés ✔' : ''} — ${overview.totals.players} joueur(s), ${overview.totals.found} papier(s) trouvé(s)`);

/* ---------- 4. empêcher la mise en veille ---------- */
function preventSleep() {
  try {
    if (process.platform === 'darwin') {
      keepAwake = spawn('caffeinate', ['-dims', '-w', String(process.pid)], { stdio: 'ignore' });
    } else if (process.platform === 'win32') {
      const ps =
        'Add-Type -Namespace W -Name P -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\';' +
        'while ($true) { [W.P]::SetThreadExecutionState(2147483651) | Out-Null; Start-Sleep -Seconds 30 }';
      keepAwake = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { stdio: 'ignore', windowsHide: true });
    } else {
      keepAwake = spawn('systemd-inhibit', ['--what=sleep:idle', '--why=Chasse au CFA', 'sleep', 'infinity'], { stdio: 'ignore' });
    }
    keepAwake.once('spawn', () => ok('Mise en veille du PC bloquée tant que la chasse tourne'));
    keepAwake.once('error', () => warn('Impossible d’empêcher la mise en veille : réglez le PC pour qu’il ne se mette pas en veille.'));
  } catch {
    warn('Impossible d’empêcher la mise en veille : réglez le PC pour qu’il ne se mette pas en veille.');
  }
}
preventSleep();

/* ---------- 5. le tunnel public (Cloudflare, gratuit, sans compte) ---------- */
function cloudflaredAsset() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  if (process.platform === 'win32') return { name: `cloudflared-windows-${arch}.exe`, bin: 'cloudflared.exe' };
  if (process.platform === 'darwin') return { name: `cloudflared-darwin-${arch}.tgz`, bin: 'cloudflared', tgz: true };
  return { name: `cloudflared-linux-${arch}`, bin: 'cloudflared' };
}

async function findOrInstallCloudflared() {
  const which = await new Promise((resolve) => {
    const p = spawn(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(null));
    p.on('exit', (code) => resolve(code === 0 ? out.split(/\r?\n/)[0].trim() : null));
  });
  if (which) return which;

  const asset = cloudflaredAsset();
  const dir = path.join(ROOT, 'tools');
  const bin = path.join(dir, asset.bin);
  if (fs.existsSync(bin)) return bin;

  step('Premier lancement : téléchargement de l’outil de tunnel Cloudflare (une seule fois)…');
  fs.mkdirSync(dir, { recursive: true });
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset.name}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`téléchargement impossible (${res.status}) depuis ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (asset.tgz) {
    const tgz = path.join(dir, asset.name);
    fs.writeFileSync(tgz, buf);
    await new Promise((resolve, reject) => {
      const t = spawn('tar', ['-xzf', tgz, '-C', dir], { stdio: 'ignore' });
      t.on('exit', (c) => (c === 0 ? resolve() : reject(new Error('extraction impossible'))));
    });
    fs.rmSync(tgz);
  } else {
    fs.writeFileSync(bin, buf);
  }
  fs.chmodSync(bin, 0o755);
  ok('Outil de tunnel installé');
  return bin;
}

let tunnelRestarts = 0;
let tunnelReason = '';
/**
 * Une tentative de tunnel. Rend l'adresse publique, ou null (raison dans tunnelReason).
 * Si un tunnel déjà annoncé se coupe pendant la chasse, onLost() est appelé.
 */
async function startTunnel(bin, onLost) {
  tunnelReason = '';
  return new Promise((resolve) => {
    let found = false;
    const proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    tunnel = proc;
    const tlog = fs.createWriteStream(path.join(DATA_DIR, 'tunnel.log'), { flags: 'a' });
    const onData = (chunk) => {
      tlog.write(chunk);
      const text = String(chunk);
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
      if (m && !found) {
        found = true;
        resolve(m[0]);
      }
      const failure = /(?:failed|error=|ERR )[^\n]*/.exec(text);
      if (failure) tunnelReason = failure[0].replace(/^ERR\s+/, '').slice(0, 140);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.once('error', (err) => {
      tunnelReason = err.message;
      if (!found) resolve(null);
    });
    proc.once('exit', () => {
      if (tunnel === proc) tunnel = null;
      if (!found) return resolve(null);
      if (!stopping && !proc.abandoned) onLost?.();
    });
    setTimeout(() => {
      if (found) return;
      tunnelReason ||= 'aucune adresse reçue en 60 s';
      proc.abandoned = true;
      proc.kill();
      resolve(null);
    }, 60_000);
  });
}

/**
 * Ouvre un tunnel QUI RÉPOND depuis Internet, en réessayant : un refus passager (429, réseau qui hoquette)
 * ne doit pas priver la chasse d'Internet, et une adresse morte ne doit jamais être annoncée aux élèves.
 */
const TUNNEL_RETRY_DELAYS_S = [5, 15, 30];
async function openTunnel(bin) {
  for (let attempt = 0; ; attempt += 1) {
    if (stopping) return null;
    step(attempt === 0 ? 'Ouverture du tunnel public…' : `Ouverture du tunnel public (essai ${attempt + 1})…`);
    let lost = false;
    let confirmed = false;
    const url = await startTunnel(bin, () => {
      if (lost) return;
      lost = true;
      // Seul un tunnel déjà vérifié et annoncé est relancé ; pendant la vérification, c'est cette boucle qui réessaie.
      if (confirmed) onTunnelLost(bin);
    });
    if (url) {
      step('Vérification depuis Internet…');
      if (await waitHealthy(url, 60_000, () => lost)) {
        confirmed = true;
        ok('Le site répond depuis Internet');
        return url;
      }
      lost = true; // ce tunnel est abandonné : sa coupure ne doit pas déclencher une relance
      if (tunnel) {
        tunnel.abandoned = true;
        tunnel.kill();
      }
      tunnelReason = tunnelReason || 'l’adresse publique ne répond pas';
    }
    const delay = TUNNEL_RETRY_DELAYS_S[attempt];
    if (delay === undefined || stopping) return null;
    warn(`Tunnel indisponible (${tunnelReason || 'raison inconnue'}) : nouvel essai dans ${delay} s…`);
    await sleep(delay * 1000);
  }
}

/** Un tunnel annoncé s'est coupé : on en rouvre un, sinon la chasse passe sur le réseau local. */
async function onTunnelLost(bin) {
  if (stopping) return;
  tunnelRestarts += 1;
  warn('Le tunnel s’est coupé : relance… ⚠ L’ADRESSE VA CHANGER.');
  await sleep(2000);
  const next = tunnelRestarts <= 10 ? await openTunnel(bin) : null;
  if (stopping) return;
  if (next) return announce(next, { changed: true });
  warn(`Tunnel impossible à rouvrir (${tunnelReason || 'raison inconnue'}) : la chasse passe sur le réseau local de ce PC.`);
  await switchToLan();
  await announce(lanUrls()[0] ?? local, { changed: true });
}

/* ---------- 6. affiche + annonce ---------- */
function lanUrls() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}`);
}

async function writePoster(url) {
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  const file = path.join(DATA_DIR, 'AFFICHE.html');
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  fs.writeFileSync(
    file,
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Chasse au CFA — affiche</title><style>
@page{size:A4;margin:12mm}body{margin:0;font-family:system-ui,sans-serif;text-align:center;color:#1b0b4b;background:#fff}
h1{font-size:64px;margin:20px 0 4px;letter-spacing:-2px}h1 b{background:#ffd60a;padding:0 14px;border:4px solid #1b0b4b;border-radius:16px}
p{font-size:22px;margin:10px 0}.qr{width:340px;margin:18px auto;border:6px solid #1b0b4b;border-radius:24px;padding:10px}
.url{font-size:26px;font-weight:800;word-break:break-all;background:#f3efff;border-radius:14px;padding:12px 16px;display:inline-block}
ol{font-size:20px;text-align:left;display:inline-block;margin-top:16px}</style></head><body>
<h1>CHASSE AU <b>CFA</b></h1><p>La chasse aux papiers du BDA BACCHUS — Montsouris × Montrouge</p>
<div class="qr">${svg}</div><p>Scanne le QR code ou va sur :</p><div class="url">${esc(url)}</div>
<ol><li>Inscris-toi (prénom, nom, classe) et <b>photographie ton code de secours</b>.</li>
<li>Trouve un papier caché, tape son code.</li><li>Grimpe au classement en direct !</li></ol>
<p style="font-size:16px;margin-top:20px">Un code ne marche qu'une fois : le premier qui le tape gagne. Ne déplace pas les papiers.</p>
</body></html>`,
  );
  return file;
}

function openInBrowser(target) {
  if (!OPEN) return;
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  try {
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsHide: true }).unref();
  } catch {
    /* pas de navigateur : l'adresse est affichée */
  }
}

async function announce(url, { changed = false } = {}) {
  publicUrl = url;
  const poster = await writePoster(url);
  const qr = await QRCode.toString(url, { type: 'terminal', small: true });
  const adminLocal = `${local}/admin/#token=${adminToken}`;
  say(`
${C.g}${C.b}════════════════════════════════════════════════════════════════════
  ${changed ? '⚠  NOUVELLE ADRESSE — la chasse continue ici' : scheduledOpening !== null && Date.now() < scheduledOpening ? '✅  SITE EN LIGNE — OUVERTURE AUTOMATIQUE À 8H30' : '✅  LA CHASSE EST EN LIGNE — READY TO PLAY'}
════════════════════════════════════════════════════════════════════${C.x}
${qr}
  ${C.b}Adresse pour les élèves :${C.x}  ${C.c}${C.b}${url}${C.x}
  Affiche à imprimer (QR code) :  ${poster}

  ${C.b}Espace organisateur${C.x} (sur CE PC) : ${adminLocal}
  Jeton organisateur : ${adminToken}   (gardé dans ${tokenFile})
  Empreinte des papiers : ${overview.fingerprint}${expectedFp ? '  ✔ identique aux tickets imprimés' : ''}
${changed ? `\n  ${C.y}${C.b}Les élèves doivent rouvrir le NOUVEAU lien et retrouver leur profil avec leur code de secours\n  (leurs points sont intacts).${C.x}\n` : ''}
  ${C.y}Ne fermez pas cette fenêtre et laissez le PC branché et connecté.${C.x}
  Pour arrêter : Ctrl+C (les résultats sont sauvegardés automatiquement).
`);
  if (changed) openInBrowser(poster);
  if (!TEST) watchRelay(url);
  if (!TEST && !REHEARSAL && !flag('no-publish-relay') && /^https:\/\//.test(url)) {
    void publishRelay(url);
  }
}

/* ---------- 6 bis. QR codes des tickets : la page relais doit pointer ICI ---------- */
// Les QR codes imprimés mènent à une page à adresse fixe (GitHub Pages) qui lit « adresse.txt » et y renvoie l'élève.
// Cette adresse-là, c'est l'organisateur qui la met à jour (1 clic sur GitHub). On vérifie toutes les 30 s.
async function relayAddress() {
  const res = await fetch(`${RELAY.url}adresse.txt?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const line = (await res.text()).split(/\r?\n/).map((l) => l.trim()).find((l) => /^https?:\/\/\S+$/i.test(l) && !l.includes('exemple'));
  return line ? line.replace(/\/+$/, '') : null;
}

// GitHub CLI est facultatif. Utilise sa session locale existante (aucun secret dans le dépôt
// ni dans les paramètres de la commande). En cas d'échec, la procédure manuelle reste disponible.
async function publishRelay(url) {
  try {
    const endpoint = 'repos/ChakalONeal/chasse-au-cfa/contents/docs/adresse.txt';
    const opts = { cwd: ROOT, timeout: 15_000, windowsHide: true, maxBuffer: 1024 * 1024 };
    const { stdout } = await exec('gh', ['api', endpoint + '?ref=main'], opts);
    const file = JSON.parse(stdout);
    if (!file.sha || !file.content) throw new Error('adresse.txt introuvable');
    const before = Buffer.from(file.content, 'base64').toString('utf8');
    const existing = before.split(/\r?\n/).map(s => s.trim()).find(s => /^https?:\/\/\S+$/.test(s));
    if (existing === url) return;
    if (stopping || publicUrl !== url) return;
    await exec('gh', ['api', '--method', 'PUT', endpoint,
      '-f', 'branch=main', '-f', 'message=Adresse publique du jour',
      '-f', 'sha=' + file.sha, '-f', 'content=' + Buffer.from(url + '\n').toString('base64')], opts);
    if (publicUrl === url) ok('Adresse du relais envoyée sur GitHub ; attente de sa publication par Pages.');
  } catch {
    warn('Publication automatique du relais indisponible (GitHub CLI ou permissions). Mettez à jour adresse.txt manuellement si nécessaire.');
  }
}

let relayTimer = null;
let relayState = '';
function watchRelay(url) {
  clearInterval(relayTimer);
  relayState = '';
  const target = url.replace(/\/+$/, '');
  const check = async () => {
    let current;
    let state;
    try {
      current = await relayAddress();
      state = current === target ? 'ok' : 'wrong';
    } catch (err) {
      state = `down:${err.message}`;
    }
    if (state === relayState) return; // on ne répète un message que si la situation change
    relayState = state;
    if (state === 'ok') {
      ok(`QR codes des tickets : la page relais pointe bien ici ✔ (${RELAY.url})`);
      return;
    }
    if (state === 'wrong') {
      say(`
  ${C.y}${C.b}📷 QR CODES DES TICKETS — À FAIRE MAINTENANT (1 minute)${C.x}
  La page relais envoie encore les élèves vers : ${current ?? '(aucune adresse)'}
  1. Ouvrez : ${C.c}${RELAY.editUrl}${C.x}
  2. Remplacez l'adresse par : ${C.c}${C.b}${target}${C.x}
  3. Cliquez sur « Commit changes ». Les QR codes marcheront 1 à 2 minutes après (ce message passera au vert).
  En attendant, les élèves peuvent scanner les tickets avec le bouton « Scanner » de l'appli, ou taper les codes.
`);
      return;
    }
    warn(`Page relais des QR codes injoignable (${state.slice(5)}) : ${RELAY.url} — les élèves peuvent toujours scanner dans l'appli ou taper les codes.`);
  };
  check();
  relayTimer = setInterval(check, 30_000);
  timers.push(relayTimer);
}

if (USE_TUNNEL) {
  let bin;
  try {
    bin = await findOrInstallCloudflared();
  } catch (err) {
    warn(`Tunnel impossible : ${err.message}`);
  }
  const url = bin ? await openTunnel(bin) : null;
  if (url) await announce(url);
  else {
    warn(`Pas de tunnel (${tunnelReason || 'raison inconnue'}, détails dans ${path.join(DATA_DIR, 'tunnel.log')}) : la chasse n’est joignable que sur le réseau local de ce PC.`);
    await switchToLan();
    await announce(lanUrls()[0] ?? local);
  }
} else {
  await announce(lanUrls()[0] ?? local);
  const others = lanUrls().slice(1);
  if (others.length) say(`  Autres adresses locales : ${others.join('  ')}\n`);
}

openInBrowser(`${local}/admin/#token=${adminToken}`);
openInBrowser(path.join(DATA_DIR, 'AFFICHE.html'));

/* ---------- 7. pendant la chasse : sauvegardes + point d'étape ---------- */
const backupDir = path.join(DATA_DIR, 'sauvegardes');
async function backup(label = '') {
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    const csv = await admin('/export/resultats.csv');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    fs.writeFileSync(path.join(backupDir, `resultats-${stamp}${label}.csv`), csv, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}
timers.push(setInterval(backup, 5 * 60_000));
timers.push(
  setInterval(async () => {
    try {
      const o = await admin('/overview');
      const t = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      say(`  ${t} · ${o.totals.players} joueurs · ${o.totals.found}/${o.totals.papers} papiers trouvés · ${o.totals.points} pts distribués`);
    } catch {
      /* serveur en relance */
    }
  }, 60_000),
);

/* ---------- 8. arrêt propre ---------- */
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  timers.forEach(clearInterval);
  if (server && code === 0) {
    say('\nSauvegarde finale des résultats…');
    if (await backup('-final')) ok(`Résultats sauvegardés dans ${backupDir}`);
  }
  tunnel?.kill();
  keepAwake?.kill();
  if (server) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await Promise.race([exited, sleep(5000)]);
  }
  if (code === 0 && REHEARSAL) {
    say(`Répétition terminée. Le jour J, lancez ${C.b}LANCER-LA-CHASSE${C.x} : il démarre de zéro avec les mêmes codes,
et il vous redonnera l'adresse à coller dans la page relais des QR codes (sinon ils mèneraient à cette répétition).`);
  } else say(code === 0 ? 'Chasse arrêtée. Les données sont conservées : relancez quand vous voulez.' : '');
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
