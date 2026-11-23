import { ago, fmt, h } from '/js/dom.js';
import { toast } from '/js/toast.js';

/* Espace admin — le jeton ADMIN_TOKEN reste dans sessionStorage (effacé à la fermeture de l'onglet). */

const root = document.getElementById('admin');
const KEY = 'cfa.admin';
const store = {
  get: () => {
    try {
      return sessionStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      if (v) sessionStorage.setItem(KEY, v);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};

class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(path, { method = 'GET', raw = false } = {}) {
  const res = await fetch(`/api/admin${path}`, { method, headers: { authorization: `Bearer ${store.get() ?? ''}` }, cache: 'no-store' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new AdminError(res.status, data.message ?? `Erreur ${res.status}`);
  }
  return raw ? res : res.json();
}

async function download(path, filename) {
  const res = await call(path, { raw: true });
  const url = URL.createObjectURL(await res.blob());
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const state = { tab: 'overview', overview: null, players: [], papers: [], filters: { q: '', school: '', level: '', status: '', legend: true } };
let timer = 0;

/* ---------------- connexion ---------------- */

function showLogin(message = '') {
  clearInterval(timer);
  const input = h('input', { class: 'input', type: 'password', id: 'token', autocomplete: 'current-password', placeholder: 'ADMIN_TOKEN', 'aria-label': 'Jeton admin' });
  const error = h('p', { class: 'form-note form-note--error', role: 'alert', hidden: !message }, message);
  const form = h(
    'form',
    { class: 'card login' },
    h('p', { class: 'eyebrow' }, 'Chasse au CFA'),
    h('h1', { class: 'h2' }, 'Espace admin'),
    h('div', { class: 'field', style: { margin: '14px 0' } }, h('label', { for: 'token' }, 'Jeton admin'), input),
    error,
    h('button', { class: 'btn btn--pink btn--block', type: 'submit' }, 'Se connecter'),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    store.set(input.value.trim());
    try {
      await refresh();
      showApp();
    } catch (err) {
      store.set(null);
      error.hidden = false;
      error.textContent = err.status === 429 ? err.message : err.status === 404 ? 'L’admin est désactivé : définis ADMIN_TOKEN sur le serveur.' : 'Jeton invalide.';
    }
  });
  root.replaceChildren(h('div', { class: 'wrap' }, form));
  input.focus();
}

/* ---------------- données ---------------- */

async function refresh() {
  const [overview, players, papers] = await Promise.all([call('/overview'), call('/players'), call('/papers')]);
  state.overview = overview;
  state.players = players.players;
  state.papers = papers.papers;
}

const levelBadge = (l) => h('span', { class: 'lvl', dataset: { level: l.key } }, `${l.emoji} ${l.label}`);
const time = (ms) => (ms ? ago(ms) : '—');

/* ---------------- onglets ---------------- */

function overviewTab() {
  const { totals, schools, printList, levels, devices, fingerprint } = state.overview;
  const tile = (value, label) => h('div', { class: 'tile' }, h('b', { class: 'num' }, value), h('span', {}, label));
  const levelLabel = new Map(levels.map((l) => [l.key, l]));
  return h(
    'div',
    {},
    h('div', { class: 'tiles' }, tile(fmt(totals.players), 'joueurs inscrits'), tile(fmt(devices), 'appareils enregistrés'), tile(`${totals.found} / ${totals.papers}`, 'papiers trouvés'), tile(`${fmt(totals.points)} / ${fmt(totals.pointsTotal)}`, 'points distribués')),
    h('p', { class: 'note fingerprint' }, 'Empreinte des papiers : ', h('code', {}, fingerprint), ' — elle doit être identique à celle imprimée sur la feuille des tickets. Si elle est différente, les tickets imprimés ne correspondent pas aux codes du site.'),
    h(
      'section',
      { class: 'panel' },
      h('h2', {}, 'Par école'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'École'), h('th', { class: 'n' }, 'Papiers trouvés'), h('th', { class: 'n' }, 'Points distribués'))), h('tbody', {}, ...schools.map((s) => h('tr', {}, h('td', {}, s.name), h('td', { class: 'n' }, `${s.found} / ${s.total}`), h('td', { class: 'n' }, `${fmt(s.points)} / ${fmt(s.pointsTotal)}`)))))),
    ),
    h(
      'section',
      { class: 'panel' },
      h('h2', {}, 'Par niveau'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Niveau'), h('th', { class: 'n' }, 'Trouvés'))), h('tbody', {}, ...levels.map((l) => h('tr', {}, h('td', {}, levelBadge(l)), h('td', { class: 'n' }, `${totals.levels[l.key].found} / ${totals.levels[l.key].total}`)))))),
    ),
    h(
      'section',
      { class: 'panel' },
      h('h2', {}, 'À imprimer (les deux écoles)'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Difficulté'), h('th', { class: 'n' }, 'Points'), h('th', { class: 'n' }, 'Quantité'))), h('tbody', {}, ...printList.map((r) => h('tr', {}, h('td', {}, levelBadge(levelLabel.get(r.level))), h('td', { class: 'n' }, r.points), h('td', { class: 'n' }, r.quantity))), h('tr', {}, h('td', {}, h('strong', {}, 'Total')), h('td', {}), h('td', { class: 'n' }, h('strong', {}, printList.reduce((a, r) => a + r.quantity, 0))))))),
    ),
  );
}

function playersTab() {
  const q = state.filters.q.toLowerCase();
  const rows = state.players.filter((p) => !q || `${p.name} ${p.classe}`.toLowerCase().includes(q));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Chercher un joueur ou une classe', value: state.filters.q, 'aria-label': 'Chercher un joueur' });
  search.addEventListener('input', () => {
    state.filters.q = search.value;
    render({ keepFocus: 'search' });
  });
  search.dataset.keep = 'search';
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, `Joueurs (${rows.length})`),
    h('p', { class: 'note' }, 'Le code de secours permet à un élève de retrouver son profil sur un nouvel appareil. Supprimer un joueur libère tous ses papiers.'),
    h('div', { class: 'tools' }, search, h('button', { class: 'btn btn--small btn--cyan', type: 'button', onclick: () => download('/export/resultats.csv', 'chasse-au-cfa-resultats.csv') }, 'Exporter les résultats (CSV)')),
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ...['#', 'Joueur', 'Classe', 'Points', 'Papiers', 'Code de secours', 'Appareils', 'Dernière activité', ''].map((t, i) => h('th', { class: i === 0 || i === 3 || i === 4 || i === 6 ? 'n' : '' }, t)))),
        h(
          'tbody',
          {},
          ...rows.map((p, i) =>
            h(
              'tr',
              {},
              h('td', { class: 'n' }, state.players.indexOf(p) + 1),
              h('td', {}, h('strong', {}, p.name)),
              h('td', {}, p.classe),
              h('td', { class: 'n' }, fmt(p.points)),
              h('td', { class: 'n' }, p.found),
              h('td', {}, h('code', {}, p.recoveryCode)),
              h('td', { class: 'n' }, p.devices),
              h('td', {}, time(p.lastSeenAt)),
              h(
                'td',
                {},
                h(
                  'button',
                  {
                    class: 'btn btn--small danger',
                    type: 'button',
                    onclick: async () => {
                      if (!confirm(`Supprimer ${p.name} (${p.classe}) ?\n\nSes ${p.found} papier(s) redeviendront disponibles. Action irréversible.`)) return;
                      await call(`/players/${p.id}`, { method: 'DELETE' });
                      toast({ emoji: '🗑️', text: `${p.name} supprimé·e`, tone: 'good', ms: 2500 });
                      await reload();
                    },
                  },
                  'Supprimer',
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

function papersTab() {
  const f = state.filters;
  const rows = state.papers.filter((p) => (!f.school || p.school.key === f.school) && (!f.level || p.level.key === f.level) && (!f.status || (f.status === 'found') === Boolean(p.claimedAt)));
  const select = (key, label, options) => {
    const el = h('select', { class: 'input', 'aria-label': label }, h('option', { value: '' }, label), ...options.map(([v, t]) => h('option', { value: v, selected: f[key] === v }, t)));
    el.addEventListener('change', () => {
      f[key] = el.value;
      render();
    });
    return el;
  };
  const schools = [...new Map(state.papers.map((p) => [p.school.key, p.school.name]))];
  const levels = [...new Map(state.papers.map((p) => [p.level.key, p.level.label]))];
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, `Papiers (${rows.length} / ${state.papers.length})`),
    h('p', { class: 'note' }, '« Libérer » annule une validation erronée : le joueur perd les points et le code redevient utilisable.'),
    h('div', { class: 'tools' }, select('school', 'Toutes les écoles', schools), select('level', 'Tous les niveaux', levels), select('status', 'Tous les statuts', [['found', 'Trouvés'], ['free', 'Encore cachés']]), h('button', { class: 'btn btn--small btn--cyan', type: 'button', onclick: () => download('/export/papiers.csv', 'chasse-au-cfa-papiers.csv') }, 'Exporter (CSV)')),
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, ...['Code', 'École', 'Niveau', 'Points', 'Statut', 'Trouvé par', 'Quand', ''].map((t, i) => h('th', { class: i === 3 ? 'n' : '' }, t)))),
        h(
          'tbody',
          {},
          ...rows.map((p) =>
            h(
              'tr',
              { class: p.claimedAt ? '' : 'is-free' },
              h('td', {}, h('code', {}, p.code)),
              h('td', {}, p.school.short),
              h('td', {}, levelBadge(p.level)),
              h('td', { class: 'n' }, p.points),
              h('td', {}, h('span', { class: `badge ${p.claimedAt ? 'badge--ok' : 'badge--free'}` }, p.claimedAt ? 'Trouvé' : 'Caché')),
              h('td', {}, p.claimedBy ? `${p.claimedBy.name} · ${p.claimedBy.classe}` : '—'),
              h('td', {}, time(p.claimedAt)),
              h(
                'td',
                {},
                p.claimedAt
                  ? h(
                      'button',
                      {
                        class: 'btn btn--small danger',
                        type: 'button',
                        onclick: async () => {
                          if (!confirm(`Libérer le papier ${p.code} ?\n\n${p.claimedBy.name} perdra ${p.points} points et le code redeviendra utilisable.`)) return;
                          await call(`/papers/${p.id}/release`, { method: 'POST' });
                          toast({ emoji: '♻️', text: `Papier ${p.code} libéré`, tone: 'good', ms: 2500 });
                          await reload();
                        },
                      },
                      'Libérer',
                    )
                  : null,
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

const LEVEL_ORDER = { facile: 1, intermediaire: 2, difficile: 3 };

function printTab() {
  const legend = h('input', { type: 'checkbox', id: 'legend', checked: state.filters.legend });
  legend.addEventListener('change', () => {
    state.filters.legend = legend.checked;
    render();
  });
  const host = location.host;
  const bySchool = new Map();
  for (const p of state.papers) {
    if (!bySchool.has(p.school.key)) bySchool.set(p.school.key, { school: p.school, papers: [] });
    bySchool.get(p.school.key).papers.push(p);
  }
  const blocks = [...bySchool.values()].map(({ school, papers }) => {
    const sorted = [...papers].sort((a, b) => LEVEL_ORDER[a.level.key] - LEVEL_ORDER[b.level.key] || a.points - b.points);
    return h(
      'div',
      { class: 'sheet-block' },
      h('h3', { class: 'no-print' }, `${school.name} — ${sorted.length} papiers · ${sorted.reduce((a, p) => a + p.points, 0)} pts`),
      h('div', { class: 'sheet-meta' }, `Chasse au CFA · ${school.name} · ${sorted.length} papiers · empreinte ${state.overview.fingerprint}`),
      h(
        'div',
        { class: 'sheet' },
        ...sorted.map((p) =>
          h(
            'div',
            { class: 'slip' },
            h('div', { class: 'slip__top' }, h('span', {}, 'Chasse au CFA'), h('span', { class: 'slip__pts' }, `${p.points} pts`)),
            h('div', { class: 'slip__code' }, p.code),
            h('div', { class: 'slip__foot' }, h('span', { class: 'slip__url' }, host), state.filters.legend ? h('span', {}, `${school.short} · ${p.level.label}`) : null),
          ),
        ),
      ),
    );
  });
  return h(
    'section',
    { class: 'panel' },
    h(
      'div',
      { class: 'no-print' },
      h('h2', {}, 'Imprimer les papiers'),
      h('p', { class: 'note' }, `${state.papers.length} papiers, 21 par page A4, prêts à découper. Chaque papier porte son code et ses points. La légende (école · niveau) t’aide à placer les papiers au bon endroit : décoche-la si tu veux la masquer.`),
      h('div', { class: 'tools' }, h('button', { class: 'btn btn--pink', type: 'button', onclick: () => window.print() }, 'Imprimer / enregistrer en PDF'), h('label', { for: 'legend', style: { display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: '700' } }, legend, 'Afficher école · niveau sur chaque papier'), h('button', { class: 'btn btn--small btn--cyan', type: 'button', onclick: () => download('/export/papiers.csv', 'chasse-au-cfa-papiers.csv') }, 'Exporter (CSV)')),
      h('p', { class: 'form-note' }, '⚠️ Ces codes sont les vrais : ne partage pas cette page et n’imprime pas à l’école si l’imprimante garde un historique.'),
    ),
    ...blocks,
  );
}

const TABS = [
  ['overview', 'Aperçu', overviewTab],
  ['players', 'Joueurs', playersTab],
  ['papers', 'Papiers', papersTab],
  ['print', 'Imprimer', printTab],
];

/* ---------------- rendu ---------------- */

const body = h('div', {});
function render({ keepFocus } = {}) {
  const active = TABS.find(([k]) => k === state.tab);
  body.replaceChildren(active[2]());
  if (keepFocus) {
    const el = body.querySelector(`[data-keep="${keepFocus}"]`);
    if (el) {
      el.focus();
      el.setSelectionRange?.(el.value.length, el.value.length);
    }
  }
}

async function reload() {
  try {
    await refresh();
    render();
  } catch (err) {
    if (err.status === 401) showLogin('Session expirée.');
  }
}

function showApp() {
  const tabs = h(
    'nav',
    { class: 'tabs no-print', 'aria-label': 'Sections' },
    ...TABS.map(([key, label]) =>
      h('button', {
        type: 'button',
        'aria-current': key === state.tab ? 'page' : null,
        onclick: (e) => {
          state.tab = key;
          for (const b of e.currentTarget.parentElement.children) b.removeAttribute('aria-current');
          e.currentTarget.setAttribute('aria-current', 'page');
          render();
        },
      }, label),
    ),
  );
  root.replaceChildren(
    h(
      'div',
      { class: 'wrap' },
      h(
        'header',
        { class: 'bar no-print' },
        h('h1', {}, 'Chasse au ', h('b', {}, 'CFA'), ' · admin'),
        h('div', { class: 'tools', style: { margin: '0' } }, h('button', { class: 'btn btn--small', type: 'button', onclick: reload }, 'Actualiser'), h('button', { class: 'btn btn--small', type: 'button', onclick: () => { store.set(null); showLogin(); } }, 'Se déconnecter')),
      ),
      tabs,
      body,
    ),
  );
  render();
  clearInterval(timer);
  // actualisation douce, sauf sur l'onglet d'impression
  timer = setInterval(() => {
    if (document.visibilityState === 'visible' && state.tab !== 'print' && !document.activeElement?.matches?.('input, select')) reload();
  }, 15_000);
}

(async function start() {
  // Le lanceur local ouvre /admin/#token=… : on mémorise le jeton puis on l'efface de la barre d'adresse.
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('token');
  if (fromHash) {
    store.set(fromHash);
    history.replaceState(null, '', location.pathname);
  }
  if (!store.get()) return showLogin();
  try {
    await refresh();
    showApp();
  } catch (err) {
    store.set(null);
    showLogin(err.status === 404 ? 'L’admin est désactivé : définis ADMIN_TOKEN sur le serveur.' : '');
  }
})();
