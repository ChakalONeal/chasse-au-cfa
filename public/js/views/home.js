import { ago, fmt, h, pulse } from '../dom.js';
import { LEVELS } from '../levels.js';
import { avatar, levelChip } from '../ui.js';

const CODE_LENGTH = 8;
const normalize = (value) => String(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
const pretty = (code) => (code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

/**
 * Vue « Code » : mes points, la saisie d'un code, ce qu'il reste à trouver, le fil en direct.
 * Les éléments sont créés UNE fois puis mis à jour en place (la saisie en cours n'est jamais perdue).
 * @param {{ onClaim: (code:string)=>Promise<void>, onScan: ()=>Promise<void> }} opts
 */
export function createHome({ onClaim, onScan }) {
  /* ---------- carte « moi » ---------- */
  const hello = h('p', { class: 'me-card__hello' });
  const points = h('span', { class: 'points-big num' }, '0');
  const rankChip = h('span', { class: 'chip chip--yellow num' });
  const foundChip = h('span', { class: 'chip chip--cyan num' });
  const meCard = h(
    'section',
    { class: 'card card--violet me-card', 'aria-label': 'Mes points' },
    hello,
    h('div', { class: 'me-card__points' }, points, h('span', { class: 'points-unit' }, 'pts')),
    h('div', { class: 'chips' }, rankChip, foundChip),
  );

  /* ---------- saisie du code ---------- */
  const input = h('input', {
    class: 'code-input',
    id: 'code',
    type: 'text',
    inputmode: 'text',
    autocomplete: 'off',
    autocapitalize: 'characters',
    autocorrect: 'off',
    spellcheck: 'false',
    // pas de maxlength : le navigateur tronquerait un collage (« Code : K7Q2-M9XP ») avant la normalisation ci-dessous
    placeholder: 'XXXX-XXXX',
    'aria-label': 'Code du papier',
    'aria-describedby': 'code-msg',
  });
  const message = h('p', { class: 'code-msg form-note', id: 'code-msg', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn btn--pink btn--block', type: 'submit' }, 'Valider le code');
  const scan = h('button', { class: 'btn btn--cyan btn--block scan-btn', type: 'button', onclick: () => onScan() }, h('span', { 'aria-hidden': 'true' }, '📷'), 'Scanner le QR code');
  const form = h(
    'form',
    { class: 'card code-card', novalidate: true },
    h('p', { class: 'eyebrow' }, 'Un papier trouvé ?'),
    h('h2', { class: 'h2' }, 'Scanne-le'),
    scan,
    h('p', { class: 'code-or' }, h('span', {}, 'ou tape son code')),
    input,
    message,
    button,
  );

  let cooldownTimer = 0;

  const showMessage = (text, tone = 'error') => {
    message.hidden = !text;
    message.textContent = text;
    message.classList.toggle('form-note--error', tone === 'error');
    form.classList.toggle('has-error', Boolean(text) && tone === 'error');
  };

  function shake() {
    form.classList.remove('shake');
    void form.offsetWidth;
    form.classList.add('shake');
  }

  function startCooldown(ms) {
    clearInterval(cooldownTimer);
    const until = Date.now() + ms;
    button.disabled = true;
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(cooldownTimer);
        button.disabled = false;
        button.textContent = 'Valider le code';
        showMessage('');
        return;
      }
      button.textContent = `Réessaie dans ${left} s`;
    };
    tick();
    cooldownTimer = setInterval(tick, 250);
  }

  input.addEventListener('input', () => {
    input.value = pretty(normalize(input.value).slice(0, CODE_LENGTH));
    if (message.hidden === false) showMessage('');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = normalize(input.value);
    if (code.length < CODE_LENGTH) {
      showMessage(
        code.length === 0 ? 'Tape le code écrit sur ton papier.' : `Il manque ${CODE_LENGTH - code.length} caractère${CODE_LENGTH - code.length > 1 ? 's' : ''}. Vérifie le papier !`,
      );
      shake();
      input.focus();
      return;
    }
    button.disabled = true;
    button.classList.add('is-busy');
    let cooldown = 0;
    try {
      await onClaim(code);
      input.value = '';
      showMessage('');
    } catch (err) {
      showMessage(err.message);
      shake();
      if (err.code === 'rate_limited' && err.retryAfterMs) cooldown = err.retryAfterMs;
      else input.focus(); // curseur à la fin : on corrige un caractère sans tout retaper
    } finally {
      button.classList.remove('is-busy');
      if (cooldown) startCooldown(cooldown);
      else button.disabled = false;
    }
  });

  /* ---------- ce qu'il reste à trouver ---------- */
  const levelRows = new Map();
  const progressRow = (key, left, level) => {
    const count = h('span', { class: 'num' });
    const fill = h('div', { class: 'progress__fill' });
    const el = h(
      'li',
      { class: `progress ${key === 'total' ? 'progress--total' : ''}`.trim(), dataset: { level: key } },
      h('div', { class: 'progress__top' }, left, count),
      h('div', { class: 'progress__bar', role: 'presentation' }, fill),
    );
    levelRows.set(key, { el, count, fill });
    return el;
  };
  const progressList = h(
    'ul',
    { class: 'progress-list' },
    progressRow('total', h('strong', {}, 'Papiers trouvés')),
    ...LEVELS.map((l) => progressRow(l.key, levelChip(l, { short: true }), l)),
  );
  const progressCard = h('section', { class: 'card' }, h('p', { class: 'eyebrow' }, 'La chasse'), h('h2', { class: 'h2' }, 'Il en reste combien ?'), progressList);

  /* ---------- fil en direct ---------- */
  const feed = h('ul', { class: 'feed', 'aria-live': 'off' });
  const feedEmpty = h('p', { class: 'empty' }, h('b', {}, 'Ça va démarrer 🏁'), 'Aucune trouvaille pour l’instant. Sois le premier à marquer des points !');
  const feedCard = h('section', { class: 'card' }, h('p', { class: 'eyebrow' }, 'En direct'), h('h2', { class: 'h2' }, 'Les dernières trouvailles'), feed, feedEmpty);
  const seenFeed = new Set();
  let feedKey = '';

  function renderFeed(items) {
    const key = items.map((i) => i.id).join(',');
    if (key === feedKey) return;
    feedKey = key;
    feed.replaceChildren(
      ...items.slice(0, 6).map((item) => {
        const old = seenFeed.has(item.id);
        seenFeed.add(item.id);
        const when = h('small', { dataset: { at: item.at } }, `${item.level.place} · ${item.school ?? ''} · ${ago(item.at)}`);
        return h(
          'li',
          { class: 'feed__item', style: old ? { animation: 'none' } : {} },
          avatar(item.playerId, item.name),
          h('span', { class: 'feed__who' }, item.name, when),
          h('span', { class: 'feed__pts num' }, `+${item.points}`),
        );
      }),
    );
    feedEmpty.hidden = items.length > 0;
  }

  // les « il y a 3 min » restent justes sans re-rendre toute la liste
  setInterval(() => {
    for (const small of feed.querySelectorAll('small[data-at]')) {
      const parts = small.textContent.split(' · ');
      parts[parts.length - 1] = ago(Number(small.dataset.at));
      small.textContent = parts.join(' · ');
    }
  }, 30_000);

  /* ---------- mise à jour ---------- */
  let shownPoints = null;

  function update({ me, snapshot }) {
    if (me) {
      const p = me.player;
      hello.textContent = `Salut ${p.prenom} 👋`;
      if (shownPoints !== p.points) {
        points.textContent = fmt(p.points);
        if (shownPoints !== null) pulse(points);
        shownPoints = p.points;
      }
      const total = snapshot?.totals.players;
      rankChip.textContent = `#${p.rank}${total ? ` sur ${fmt(total)}` : ''}`;
      foundChip.textContent = `${p.found} papier${p.found > 1 ? 's' : ''}`;
    }
    if (snapshot) {
      const { totals } = snapshot;
      const total = levelRows.get('total');
      total.count.textContent = `${fmt(totals.found)} / ${fmt(totals.papers)}`;
      total.fill.style.setProperty('--p', totals.papers ? (totals.found / totals.papers) * 100 : 0);
      for (const l of LEVELS) {
        const row = levelRows.get(l.key);
        const lv = totals.levels[l.key] ?? { total: 0, found: 0 };
        const left = lv.total - lv.found;
        row.count.textContent = left === 0 ? 'Tous trouvés !' : `${fmt(left)} encore caché${left > 1 ? 's' : ''}`;
        row.fill.style.setProperty('--p', lv.total ? (lv.found / lv.total) * 100 : 0);
      }
      renderFeed(snapshot.feed ?? []);
    }
  }

  const el = h('div', { class: 'stack' }, meCard, form, progressCard, feedCard);
  return { el, update, focusInput: () => input.focus() };
}
