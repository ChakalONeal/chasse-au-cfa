import { api, session } from './api.js';
import { $, h } from './dom.js';
import { startLive } from './live.js';
import { showOops } from './oops.js';
import { showReveal } from './reveal.js';
import { openScanner } from './scan.js';
import { codeFromText, prettyCode } from './ticket.js';
import { toast } from './toast.js';
import { livePill, logo } from './ui.js';
import { createBoard } from './views/board.js';
import { createHome } from './views/home.js';
import { createProfile } from './views/profile.js';
import { createWelcome } from './views/welcome.js';

/*
 * Chasse au CFA — le navigateur n'est qu'un écran : tout (profil, points, codes utilisés)
 * vit sur le serveur. Fermer la page, recharger ou changer de téléphone ne perd rien.
 */

const root = $('#app');
const openingNotice = document.createElement('p');
openingNotice.className = 'opening-notice';
openingNotice.setAttribute('role', 'status');
openingNotice.hidden = true;
root.before(openingNotice);
let openingTimer;
async function refreshOpening() {
  clearTimeout(openingTimer);
  try {
    const status = await api('/api/status', { retries: 0 });
    if (typeof status.open !== 'boolean') throw new Error('status');
    openingNotice.hidden = status.open;
    if (status.open) return;
    const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(status.opensAt);
    openingNotice.textContent = '⏳ Ouverture à ' + time + ' (heure de Paris). Tu peux déjà t’inscrire ; garde tes tickets.';
    openingTimer = setTimeout(refreshOpening, Math.max(250, Math.min(10_000, status.opensAt - status.serverTime)));
  } catch {
    openingTimer = setTimeout(refreshOpening, 10_000);
  }
}
void refreshOpening();
const state = {
  me: null, // { player, claims }
  snapshot: null, // dernier classement reçu
  status: 'retry', // live | retry | offline
  tab: 'home',
};
const pills = new Set();
let screen = null;
let lastFeedId = null;
let guard = null; // protège l'affichage des points juste après une validation (voir syncMe)
let lastMeRefresh = 0;
let offlineTimer = 0;

/* ------------------------------------------------------------------ */
/* Ticket arrivé par un lien (QR code pris en photo)                    */
/* ------------------------------------------------------------------ */

// « …/?c=K7Q2M9XP » : la page relais des QR codes nous envoie le code du ticket. On le garde (sessionStorage : survit à
// l'inscription et à un rechargement) et on nettoie l'adresse, pour qu'un rechargement ne le revalide pas.
const PENDING_KEY = 'cfa.pendingTicket';
const pending = {
  get() {
    try {
      return sessionStorage.getItem(PENDING_KEY);
    } catch {
      return pendingMemory;
    }
  },
  set(code) {
    pendingMemory = code;
    try {
      if (code) sessionStorage.setItem(PENDING_KEY, code);
      else sessionStorage.removeItem(PENDING_KEY);
    } catch {
      /* stockage bloqué : la variable suffit pour cette page */
    }
  },
};
let pendingMemory = null;
{
  const params = new URLSearchParams(location.search);
  if (params.has('c')) {
    const code = codeFromText(params.get('c'));
    if (code) pending.set(code);
    params.delete('c');
    const rest = params.toString();
    history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  }
}

/* ------------------------------------------------------------------ */
/* Rendu                                                               */
/* ------------------------------------------------------------------ */

function makePill() {
  const pill = livePill();
  pill.set(state.status);
  pills.add(pill);
  return pill;
}

/** À appeler en première ligne de chaque show*() : repart d'un écran vierge. */
function beginScreen() {
  clearTimeout(offlineTimer);
  pills.clear();
}

function mount(node, nextScreen) {
  screen = nextScreen;
  root.replaceChildren(node);
  window.scrollTo(0, 0);
  screen?.update?.(state);
}

const renderAll = () => screen?.update?.(state);

/** Mon entrée dans un classement. L'identifiant SEUL ne suffit pas : SQLite peut le réattribuer à un nouvel élève
 *  si mon profil (le dernier créé) a été supprimé, il faut donc que le nom corresponde aussi. */
const findMe = (snapshot) => snapshot.players.find((p) => p.id === state.me.player.id && p.name === state.me.player.name);

let missingCheckAt = 0;
/** Si le classement ne me contient plus (profil supprimé par l'admin), on revalide la session au lieu de rester « connecté » à un fantôme. */
function checkStillRegistered() {
  if (!state.me || !state.snapshot || findMe(state.snapshot)) return;
  if (Date.now() - missingCheckAt < 5000) return; // pas de rafale de /api/me si le réseau est instable
  missingCheckAt = Date.now();
  refreshMe(); // 401 → écran d'accueil ; autre erreur → on garde l'écran, rien n'est perdu
}

/** Garde « moi » (points, rang) cohérent avec le dernier classement reçu. */
function syncMe() {
  if (!state.me || !state.snapshot) return;
  const mine = findMe(state.snapshot);
  if (!mine) return;
  // Un instantané parti AVANT ma validation peut arriver APRÈS la réponse : on n'affiche pas de recul fugitif.
  if (guard && Date.now() < guard.until && mine.points < guard.points) return;
  Object.assign(state.me.player, { points: mine.points, found: mine.found, rank: mine.rank });
}

function announceFeed(snapshot) {
  const feed = snapshot.feed ?? [];
  const newest = feed.reduce((max, f) => Math.max(max, f.id), 0);
  if (lastFeedId === null) {
    lastFeedId = newest; // premier instantané : on ne notifie pas l'historique
    return;
  }
  const fresh = feed.filter((f) => f.id > lastFeedId && f.playerId !== state.me?.player.id).sort((a, b) => a.id - b.id);
  lastFeedId = Math.max(lastFeedId, newest);
  if (document.visibilityState !== 'visible') return;
  for (const f of fresh.slice(-2)) {
    toast({ emoji: f.level.emoji, text: `${f.name} vient de trouver une ${f.level.place.toLowerCase()} · +${f.points} pts` });
  }
}

/* ------------------------------------------------------------------ */
/* Données en direct                                                   */
/* ------------------------------------------------------------------ */

const live = startLive({
  onSnapshot(snapshot) {
    if (state.snapshot && snapshot.v <= state.snapshot.v) return;
    state.snapshot = snapshot;
    syncMe();
    checkStillRegistered();
    announceFeed(snapshot);
    renderAll();
  },
  onStatus(status) {
    const wasDown = state.status !== 'live';
    state.status = status;
    for (const pill of pills) pill.set(status);
    if (status === 'live' && wasDown && state.me) refreshMe();
  },
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.me && Date.now() - lastMeRefresh > 20_000) refreshMe();
});

/* ------------------------------------------------------------------ */
/* Session                                                             */
/* ------------------------------------------------------------------ */

function adopt(res) {
  session.pendingLogout = false; // une (re)connexion réussie remplace le cookie : l'ancienne déconnexion en attente est caduque
  if (res.token) session.token = res.token; // restaure le localStorage si seul le cookie avait survécu
  session.identity = { prenom: res.player.prenom, nom: res.player.nom, classe: res.player.classe };
  state.me = { player: res.player, claims: res.claims };
  if (res.snapshot && (!state.snapshot || res.snapshot.v > state.snapshot.v)) state.snapshot = res.snapshot;
  syncMe();
  if (lastFeedId === null && state.snapshot) announceFeed(state.snapshot);
}

async function refreshMe() {
  lastMeRefresh = Date.now();
  try {
    const res = await api('/api/me', { retries: 1 });
    adopt(res);
    renderAll();
  } catch (err) {
    if (err.status === 401) {
      session.forgetDevice();
      state.me = null;
      showWelcome({ notice: 'On ne reconnaît plus cet appareil. Retrouve ton profil avec ton code de secours.' });
    }
    /* autre erreur (réseau) : on garde l'écran actuel, rien n'est perdu */
  }
}

/** Termine une déconnexion restée en attente. Renvoie false si le réseau est toujours coupé. */
async function flushPendingLogout() {
  if (!session.pendingLogout) return true;
  try {
    await api('/api/logout', { method: 'POST', retries: 1 }); // le cookie encore présent identifie l'appareil à retirer ; le serveur l'efface aussi
    session.pendingLogout = false;
    return true;
  } catch (err) {
    if (err.network) return false;
    session.pendingLogout = false; // réponse du serveur (autre qu'une coupure) : il n'y a plus rien à retirer
    return true;
  }
}

async function boot() {
  if (!(await flushPendingLogout())) return showOffline();
  const hadDevice = Boolean(session.token || session.identity);
  try {
    const res = await api('/api/me', { retries: 2 });
    adopt(res);
    lastMeRefresh = Date.now();
    state.tab = location.hash === '#classement' ? 'board' : 'home';
    showApp();
  } catch (err) {
    if (err.status === 401) {
      session.forgetDevice();
      if (location.hash === '#classement') return showPublicBoard();
      showWelcome({
        notice: hadDevice
          ? 'On ne reconnaît plus cet appareil. Retrouve ton profil avec ton code de secours, ou crée-en un nouveau.'
          : '',
      });
    } else {
      showOffline();
    }
  }
}

function onAuth(res, { created = false } = {}) {
  adopt(res);
  state.tab = 'home';
  if (created) showRecoveryIntro();
  else {
    showApp();
    toast({ emoji: '🎉', text: `Re-bienvenue ${res.player.prenom} ! Tes ${res.player.points} pts sont là.`, tone: 'good' });
  }
}

async function logout() {
  try {
    await api('/api/logout', { method: 'POST', retries: 1 });
    session.pendingLogout = false;
  } catch {
    // Hors ligne : le serveur n'a pas retiré l'appareil et le cookie HttpOnly survit. On le mémorise pour finir le travail
    // au prochain chargement (voir flushPendingLogout), AVANT de redemander /api/me.
    session.pendingLogout = true;
  }
  session.forgetDevice();
  state.me = null;
  showWelcome({ notice: 'Tu as quitté ce profil. Retrouve-le quand tu veux avec ton code de secours.' });
}

/* ------------------------------------------------------------------ */
/* Écrans                                                              */
/* ------------------------------------------------------------------ */

function showWelcome({ notice = '' } = {}) {
  beginScreen();
  const ticket = pending.get();
  const ticketLine = ticket ? `📸 Ticket ${prettyCode(ticket)} scanné ! Inscris-toi (ou retrouve ton profil) : il sera validé juste après.` : '';
  const welcome = createWelcome({
    // Un appareil « oublié » reste sur « retrouver mon profil » ; sinon, un ticket scanné ouvre l'inscription.
    notice: [notice, ticketLine].filter(Boolean).join(' '),
    mode: notice ? 'reconnect' : 'register',
    onAuth,
    onShowBoard: showPublicBoard,
  });
  mount(welcome.el, { update: (s) => welcome.update(s.snapshot) });
}

function showPublicBoard() {
  beginScreen();
  const pill = makePill();
  const board = createBoard({ livePill: pill.el });
  const back = h('button', { class: 'btn btn--small', type: 'button', onclick: () => showWelcome() }, '← Retour');
  mount(h('div', { class: 'stack' }, h('div', {}, back), board.el), { update: (s) => board.update({ snapshot: s.snapshot, meId: null }) });
}

/** Juste après l'inscription : on s'assure que le code de secours a été vu. */
function showRecoveryIntro() {
  beginScreen();
  const { player } = state.me;
  const go = h('button', { class: 'btn btn--pink btn--block', type: 'button' }, 'J’ai noté mon code, on y va !');
  const copy = h('button', { class: 'btn btn--cyan btn--small', type: 'button' }, 'Copier le code');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(player.recoveryCode);
      toast({ emoji: '📋', text: 'Code copié !', tone: 'good', ms: 2000 });
    } catch {
      toast({ emoji: '👆', text: 'Copie le code à la main ou prends-le en photo.', ms: 2600 });
    }
  });
  go.addEventListener('click', () => showApp());
  const card = h(
    'section',
    { class: 'card card--yellow intro' },
    h('p', { class: 'eyebrow' }, `Bienvenue ${player.prenom} ! 🎉`),
    h('h1', { class: 'h2' }, 'Voici ton code de secours'),
    h('output', { class: 'recovery', 'aria-label': 'Ton code de secours' }, player.recoveryCode),
    h('p', { class: 'hint', style: { color: 'var(--ink)' } }, 'Ton téléphone est déjà enregistré. Ce code ne sert que si tu changes d’appareil ou si tu vides ton navigateur : prends-le en photo 📸'),
    h('div', { class: 'intro__actions' }, copy),
    go,
  );
  mount(h('div', { class: 'stack' }, h('div', { class: 'hero' }, logo()), card), { update() {} });
  go.focus({ preventScroll: true });
}

function showOffline() {
  beginScreen();
  const retry = h('button', { class: 'btn btn--block', type: 'button' }, 'Réessayer maintenant');
  retry.addEventListener('click', boot);
  mount(
    h(
      'div',
      { class: 'stack' },
      h('div', { class: 'hero' }, logo()),
      h('section', { class: 'card' }, h('p', { class: 'eyebrow' }, 'Pas de réseau'), h('h2', { class: 'h2' }, 'On n’arrive pas à te joindre'), h('p', { class: 'hint' }, 'Rien n’est perdu : ton profil et tes points sont gardés sur le serveur. On réessaie tout seul dans quelques secondes.'), retry),
    ),
    { update() {} },
  );
  offlineTimer = setTimeout(boot, 6000);
  window.addEventListener('online', boot, { once: true });
}

const TABS = [
  { key: 'home', icon: '🔎', label: 'Code' },
  { key: 'board', icon: '🏆', label: 'Classement' },
  { key: 'me', icon: '😎', label: 'Moi' },
];

function showApp() {
  beginScreen();
  const topPill = makePill();
  const home = createHome({ onClaim: claim, onScan: scanTicket });
  const board = createBoard();
  const profile = createProfile({ onLogout: logout });

  const views = {
    home: h('section', { class: 'view view-home', tabindex: '-1', 'aria-label': 'Valider un code' }, home.el),
    board: h('section', { class: 'view view-board', tabindex: '-1', 'aria-label': 'Classement' }, board.el),
    me: h('section', { class: 'view view-me', tabindex: '-1', 'aria-label': 'Mon profil' }, profile.el),
  };
  const tabButtons = new Map(
    TABS.map((t) => [
      t.key,
      h(
        'button',
        { class: 'tab', type: 'button', 'aria-label': t.label, dataset: { tab: t.key }, onclick: () => setTab(t.key, { focus: true }) },
        h('span', { class: 'tab__icon', 'aria-hidden': 'true' }, t.icon),
        h('span', {}, t.label),
      ),
    ]),
  );

  function setTab(key, { focus = false } = {}) {
    state.tab = key;
    document.body.dataset.tab = key;
    for (const [k, button] of tabButtons) {
      if (k === key) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (focus) {
      window.scrollTo({ top: 0 });
      views[key === 'board' && window.innerWidth >= 980 ? 'home' : key].focus({ preventScroll: true });
    }
  }

  const shell = h(
    'div',
    { class: 'shell' },
    h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand', 'aria-label': 'Chasse au CFA' }, h('span', { 'aria-hidden': 'true' }, 'Chasse', h('br'), 'au ', h('b', {}, 'CFA'))),
      topPill.el,
    ),
    h('main', { class: 'layout' }, views.home, views.board, views.me),
    h('nav', { class: 'tabbar', 'aria-label': 'Navigation' }, ...tabButtons.values()),
  );

  mount(shell, {
    update(s) {
      home.update(s);
      board.update({ snapshot: s.snapshot, meId: s.me?.player.id ?? null });
      profile.update(s);
    },
  });
  setTab(state.tab);
  runPendingTicket();
}

/* ------------------------------------------------------------------ */
/* Validation d'un code                                                */
/* ------------------------------------------------------------------ */

async function claim(code) {
  const before = { points: state.me.player.points, rank: state.me.player.rank };
  let result;
  try {
    // Rejouable sans risque : côté serveur, valider deux fois SON propre code ne rapporte rien de plus.
    result = await api('/api/claim', { method: 'POST', body: { code }, retries: 2 });
  } catch (err) {
    if (err.code !== 'already_claimed') throw err;
    if (pending.get() === code) pending.set(null);
    // Pris par quelqu'un d'autre : grand écran « Trop tard ! » plutôt qu'une petite ligne rouge.
    await showOops({ kind: 'taken', code, at: err.data?.at ?? null });
    return;
  }
  // Si une tentative précédente a réussi sans que la réponse nous parvienne, c'est le retry qui répond « déjà à toi » :
  // l'élève n'a jamais vu l'animation, donc on la lui montre.
  if (pending.get() === code) pending.set(null);
  const neverSeen = result.alreadyMine && result._attempts > 1;
  if (result.alreadyMine && !neverSeen) {
    toast({ emoji: '✔️', text: 'Ce papier est déjà à toi ! Aucun point en double.', tone: 'good' });
    return;
  }

  guard = { points: result.player.points, until: Date.now() + 3000 };
  Object.assign(state.me.player, { points: result.player.points, found: result.player.found, rank: result.player.rank });
  renderAll();
  live.refresh();

  await showReveal({ result, before });
  refreshMe(); // récupère la liste complète de mes trouvailles
}

/** Valide un ticket scanné (caméra de l'appli ou lien du QR code) : ici, pas de formulaire pour afficher l'erreur. */
async function claimTicket(code) {
  try {
    await claim(code);
  } catch (err) {
    if (err.code === 'unknown_code') await showOops({ kind: 'unknown', code });
    else {
      if (err.code === 'not_open' || err.network) {
        // Un QR lu avant l'heure ou pendant une panne ne disparaît pas : l'élève peut réessayer manuellement.
        pending.set(code);
        const input = document.getElementById('code');
        if (input) input.value = prettyCode(code);
        if (err.code === 'not_open') void refreshOpening();
      }
      toast({ emoji: '⚠️', text: err.message, tone: 'bad', ms: 5000 });
    }
  }
}

let scanning = false;
async function scanTicket() {
  if (scanning) return;
  scanning = true;
  try {
    const code = await openScanner();
    if (code) await claimTicket(code);
    else document.getElementById('code')?.focus(); // « Taper le code » / fermé : on passe à la saisie
  } finally {
    scanning = false;
  }
}

function runPendingTicket() {
  const code = pending.get();
  if (!code || !state.me) return;
  pending.set(null); // une seule tentative : un rechargement ne relance pas la validation
  claimTicket(code);
}

/* ------------------------------------------------------------------ */

boot();
