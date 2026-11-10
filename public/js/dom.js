/* Petits utilitaires DOM. Tout texte passe par des nœuds texte : jamais d'innerHTML avec des données joueurs. */

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    // `style` en objet, via le CSSOM : un attribut style="…" serait bloqué par la CSP (pas de 'unsafe-inline').
    else if (key === 'style' && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.startsWith('--')) el.style.setProperty(k, String(v)); // variable CSS
        else el.style[k] = String(v); // propriété classique, en camelCase
      }
    }
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export function clear(el) {
  el.replaceChildren();
  return el;
}

const nf = new Intl.NumberFormat('fr-FR');
export const fmt = (n) => nf.format(Math.round(n));

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** « Léa Martin » → « LM » */
export function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...parts[0]][0];
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0] : '';
  return (first + last).toLocaleUpperCase('fr');
}

// [fond, texte]
const AVATARS = [
  ['#ff3d9a', '#fff'],
  ['#6a3dff', '#fff'],
  ['#19d3ff', '#1b0b4b'],
  ['#2ee6a6', '#1b0b4b'],
  ['#ffd60a', '#1b0b4b'],
  ['#ff8a1f', '#1b0b4b'],
  ['#b8ff3c', '#1b0b4b'],
  ['#ff5d5d', '#fff'],
];
export const avatarColors = (id) => AVATARS[Math.abs(Number(id) || 0) % AVATARS.length];

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const hours = Math.round(m / 60);
  if (hours < 24) return `il y a ${hours} h`;
  return new Date(ms).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Fait grimper un nombre de `from` à `to` (instantané si l'utilisateur préfère moins de mouvement). */
export function countUp(el, from, to, { duration = 900, format = fmt, onDone } = {}) {
  if (reducedMotion() || from === to) {
    el.textContent = format(to);
    onDone?.();
    return () => {};
  }
  let raf = 0;
  const start = performance.now();
  const ease = (t) => 1 - (1 - t) ** 3; // easeOutCubic
  const tick = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = format(from + (to - from) * ease(t));
    if (t < 1) raf = requestAnimationFrame(tick);
    else onDone?.();
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    el.textContent = format(to);
  };
}

/** Rejoue une animation CSS « ponctuelle » sur un élément. */
export function pulse(el, className = 'bump') {
  el.classList.remove(className);
  void el.offsetWidth; // force le recalcul pour relancer l'animation
  el.classList.add(className);
}

export function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* non supporté */
  }
}
