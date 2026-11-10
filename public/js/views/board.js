import { fmt, h, pulse, reducedMotion } from '../dom.js';
import { avatar, setAvatar } from '../ui.js';

const PAGE = 100;

/**
 * Classement en direct : podium + liste. Les lignes sont des éléments persistants (clé = id joueur),
 * réordonnés avec une animation FLIP quand le classement change.
 * @param {{ livePill?: HTMLElement }} opts  pastille « en direct » à afficher dans le titre (classement public sans en-tête)
 */
export function createBoard({ livePill = null } = {}) {
  let meId = null;
  let query = '';
  let limit = PAGE;
  let snapshot = null;

  /* ---------- en-tête & totaux ---------- */
  const summary = h('p', { class: 'muted num', style: { margin: '0', fontWeight: '700' } });
  const head = h('div', { class: 'board-head' }, h('h2', { class: 'board-title', 'aria-label': 'Classement' }, h('span', { 'aria-hidden': 'true' }, 'Classe-', h('br'), 'ment')), livePill);
  const totalFill = h('div', { class: 'progress__fill' });
  const totalBar = h('div', { class: 'progress progress--total' }, h('div', { class: 'progress__bar', role: 'presentation' }, totalFill));

  /* ---------- podium ---------- */
  const spot = (place) => {
    const name = h('span', { class: 'podium__name' });
    const pts = h('span', { class: 'podium__pts num' });
    const holder = h('span', { class: 'avatar', 'aria-hidden': 'true' });
    const el = h(
      'li',
      { class: 'podium__spot is-empty', dataset: { place } },
      place === 1 ? h('span', { class: 'podium__crown', 'aria-hidden': 'true' }, '👑') : null,
      holder,
      h('span', { class: 'podium__place' }, place === 1 ? '1er' : `${place}e`),
      name,
      pts,
    );
    return { el, name, pts, holder, last: null };
  };
  const spots = [spot(2), spot(1), spot(3)]; // ordre visuel : 2 · 1 · 3
  const podium = h('ol', { class: 'podium', 'aria-label': 'Podium' }, ...spots.map((s) => s.el));
  const spotByPlace = { 1: spots[1], 2: spots[0], 3: spots[2] };

  /* ---------- recherche & liste ---------- */
  const search = h('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Chercher un élève',
    'aria-label': 'Chercher dans le classement',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const list = h('ol', { class: 'board-list', 'aria-label': 'Classement complet' });
  const empty = h('p', { class: 'empty', hidden: true });
  const more = h('button', { class: 'btn btn--cyan btn--block board-more btn--small', type: 'button', hidden: true });
  const meBtn = h('button', { class: 'btn btn--small', type: 'button', hidden: true }, 'Voir ma place');

  search.addEventListener('input', () => {
    query = search.value.trim().toLocaleLowerCase('fr');
    limit = PAGE;
    render();
  });
  more.addEventListener('click', () => {
    limit += PAGE;
    render();
  });
  meBtn.addEventListener('click', () => {
    list.querySelector('.is-me')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  });

  const card = h(
    'section',
    { class: 'card board-wrap' },
    h('div', { class: 'stack' }, summary, totalBar),
    podium,
    h('div', { class: 'search' }, search),
    list,
    empty,
    more,
  );
  const el = h('div', { class: 'board' }, head, card, h('div', { style: { display: 'flex', justifyContent: 'center', marginTop: '18px' } }, meBtn));

  /* ---------- lignes ---------- */
  const rows = new Map(); // id → { el, rank, name, classe, pts, found, data }

  function makeRow(p) {
    const rank = h('span', { class: 'board-row__rank num' });
    const nameEl = h('span', { class: 'board-row__name' });
    const classeEl = h('small', {});
    const pts = h('span', { class: 'board-row__pts num' });
    const found = h('small', {});
    const av = avatar(p.id, p.name);
    const li = h(
      'li',
      { class: 'board-row' },
      rank,
      av,
      h('span', { class: 'board-row__who' }, nameEl, classeEl),
      h('span', { class: 'board-row__pts' }, pts, found),
    );
    return { el: li, rank, nameEl, classeEl, pts, found, av, data: null };
  }

  function fillRow(row, p) {
    const prev = row.data;
    if (!prev || prev.name !== p.name) {
      row.nameEl.textContent = p.name;
      setAvatar(row.av, p.id, p.name);
    }
    if (!prev || prev.classe !== p.classe) row.classeEl.textContent = p.classe;
    if (!prev || prev.rank !== p.rank) row.rank.textContent = p.rank;
    if (!prev || prev.points !== p.points) {
      row.pts.textContent = fmt(p.points);
      if (prev) pulse(row.pts);
    }
    if (!prev || prev.found !== p.found) row.found.textContent = `${p.found} papier${p.found > 1 ? 's' : ''}`;
    row.el.classList.toggle('is-me', p.id === meId);
    if (prev && p.rank < prev.rank) {
      row.el.classList.remove('up');
      void row.el.offsetWidth;
      row.el.classList.add('up');
    }
    row.data = p;
  }

  function matches(p) {
    return !query || p.name.toLocaleLowerCase('fr').includes(query) || p.classe.toLocaleLowerCase('fr').includes(query);
  }

  function renderPodium(players) {
    for (const place of [1, 2, 3]) {
      const s = spotByPlace[place];
      const p = players[place - 1];
      if (!p || p.points === 0) {
        s.el.classList.add('is-empty');
        s.name.textContent = place === 1 ? 'À prendre !' : '—';
        s.pts.textContent = '';
        s.holder.hidden = true;
        s.last = null;
        s.el.classList.remove('is-me');
        continue;
      }
      s.el.classList.remove('is-empty');
      s.holder.hidden = false;
      setAvatar(s.holder, p.id, p.name);
      s.name.textContent = p.name;
      s.pts.textContent = `${fmt(p.points)} pts`;
      if (s.last !== null && s.last !== p.points) pulse(s.pts);
      s.last = p.points;
      s.el.classList.toggle('is-me', p.id === meId);
    }
  }

  function render() {
    if (!snapshot) return;
    const players = snapshot.players;
    const { totals } = snapshot;

    summary.textContent = `${fmt(totals.players)} chasseur${totals.players > 1 ? 's' : ''} · ${fmt(totals.found)}/${fmt(totals.papers)} papiers · ${fmt(totals.points)}/${fmt(totals.pointsTotal)} pts`;
    totalFill.style.setProperty('--p', totals.pointsTotal ? (totals.points / totals.pointsTotal) * 100 : 0);
    renderPodium(players);

    const visible = players.filter(matches);
    let shown = visible.slice(0, limit);
    const mine = meId == null ? null : players.find((p) => p.id === meId);
    const pinMine = mine && !query && !shown.includes(mine);

    // FLIP : positions avant
    const before = new Map();
    for (const [id, row] of rows) if (row.el.isConnected) before.set(id, row.el.getBoundingClientRect().top);

    const wanted = new Set(shown.map((p) => p.id));
    if (pinMine) wanted.add(mine.id);
    for (const [id, row] of rows) {
      if (!wanted.has(id)) {
        row.el.remove();
        rows.delete(id);
      }
    }

    const nodes = [];
    for (const p of shown) {
      let row = rows.get(p.id);
      if (!row) {
        row = makeRow(p);
        rows.set(p.id, row);
      }
      fillRow(row, p);
      nodes.push(row.el);
    }
    if (pinMine) {
      let row = rows.get(mine.id);
      if (!row) {
        row = makeRow(mine);
        rows.set(mine.id, row);
      }
      fillRow(row, mine);
      nodes.push(h('li', { class: 'board-gap', 'aria-hidden': 'true' }, '···'), row.el);
    }

    const current = [...list.children];
    const same = current.length === nodes.length && current.every((n, i) => n === nodes[i]);
    if (!same) list.replaceChildren(...nodes);

    // FLIP : on rejoue le déplacement (sauf mouvement réduit ou gros bouleversement)
    if (!same && !reducedMotion() && before.size > 0) {
      const moved = [];
      for (const [id, row] of rows) {
        const oldTop = before.get(id);
        if (oldTop === undefined || !row.el.isConnected) continue;
        const delta = oldTop - row.el.getBoundingClientRect().top;
        if (Math.abs(delta) > 1 && Math.abs(delta) < window.innerHeight * 1.5) moved.push([row.el, delta]);
      }
      if (moved.length <= 60) {
        for (const [node, delta] of moved) {
          node.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], {
            duration: 650,
            easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
          });
        }
      }
    }

    // états vides & pagination
    if (players.length === 0) {
      empty.hidden = false;
      empty.replaceChildren(h('b', {}, 'Personne pour l’instant'), 'Les premiers inscrits apparaîtront ici. Sois le premier ! 🚀');
    } else if (visible.length === 0) {
      empty.hidden = false;
      empty.replaceChildren(h('b', {}, 'Aucun résultat'), `Personne ne correspond à « ${search.value.trim()} ».`);
    } else {
      empty.hidden = true;
    }
    more.hidden = visible.length <= limit;
    more.textContent = `Afficher ${Math.min(PAGE, visible.length - limit)} de plus (${fmt(visible.length - limit)} restants)`;
    meBtn.hidden = !mine;
  }

  return {
    el,
    update({ snapshot: next, meId: id }) {
      if (id !== undefined) meId = id;
      if (next) snapshot = next;
      render();
    },
  };
}
