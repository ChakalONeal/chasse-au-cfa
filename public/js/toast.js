import { h } from './dom.js';

let quiet = false; // pas de toasts pendant la révélation plein écran
const queue = [];
let showing = 0;
const MAX_VISIBLE = 2;
const MIN_GAP_MS = 1800;
let lastShown = 0;

export function setQuiet(value) {
  quiet = value;
  if (!value) drain();
}

/** @param {{ emoji?: string, text: string, tone?: 'good'|'bad'|'', ms?: number }} t */
export function toast(t) {
  queue.push(t);
  if (queue.length > 4) queue.shift(); // on garde les plus récents
  drain();
}

function drain() {
  const host = document.getElementById('toasts');
  if (!host || quiet || showing >= MAX_VISIBLE || queue.length === 0) return;
  const wait = lastShown + MIN_GAP_MS - Date.now();
  if (wait > 0) {
    setTimeout(drain, wait);
    return;
  }
  const t = queue.shift();
  lastShown = Date.now();
  showing += 1;
  const el = h(
    'div',
    { class: `toast ${t.tone ? `toast--${t.tone}` : ''}`.trim() },
    t.emoji ? h('span', { class: 'toast__emoji', 'aria-hidden': 'true' }, t.emoji) : null,
    h('span', {}, t.text),
  );
  host.append(el);
  const remove = () => {
    el.classList.add('is-out');
    setTimeout(() => {
      el.remove();
      showing -= 1;
      drain();
    }, 320);
  };
  setTimeout(remove, t.ms ?? 4200);
}
