import { avatarColors, h, initials } from './dom.js';

const LIVE_TEXT = { live: 'En direct', retry: 'Reconnexion…', offline: 'Hors ligne' };

/** Pastille « EN DIRECT » : verte qui bat, orange qui clignote, rouge quand hors ligne. */
export function livePill() {
  const label = h('span', {}, LIVE_TEXT.retry);
  const el = h('span', { class: 'live', dataset: { state: 'retry' } }, label);
  return {
    el,
    set(state) {
      const s = LIVE_TEXT[state] ? state : 'retry';
      el.dataset.state = s;
      label.textContent = LIVE_TEXT[s];
    },
  };
}

export function avatar(id, name, size = '') {
  const [bg, fg] = avatarColors(id);
  const el = h('span', { class: `avatar ${size}`.trim(), 'aria-hidden': 'true' }, initials(name));
  el.style.setProperty('--c', bg);
  el.style.setProperty('--fc', fg);
  return el;
}

export function setAvatar(el, id, name) {
  const [bg, fg] = avatarColors(id);
  el.textContent = initials(name);
  el.style.setProperty('--c', bg);
  el.style.setProperty('--fc', fg);
}

/** Puce « 🔥 Cachette intermédiaire » */
export function levelChip(level, { short = false } = {}) {
  return h(
    'span',
    { class: 'lvl', dataset: { level: level.key } },
    h('span', { 'aria-hidden': 'true' }, level.emoji),
    h('span', {}, short ? level.label : level.place),
  );
}

/** Mot-symbole « CHASSE AU CFA » dont les lettres arrivent en rebondissant. */
export function logo() {
  const letters = (text, offset) =>
    [...text].map((ch, i) => h('span', { class: 'logo__ch', style: { '--i': offset + i }, 'aria-hidden': 'true' }, ch));
  return h(
    'h1',
    { class: 'logo', 'aria-label': 'Chasse au CFA' },
    h('span', { class: 'logo__line' }, letters('CHASSE', 0)),
    h('span', { class: 'logo__line' }, letters('AU', 6)),
    h('span', { class: 'logo__line logo__line--cfa' }, letters('CFA', 8)),
  );
}

/** « 3 places » / « 1 place » */
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
