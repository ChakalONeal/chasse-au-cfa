// Les 4 designs de tickets de la chasse (utilisés par scripts/generate-papers.mjs).
//
// Tous les designs gardent le même format — 63 × 38 mm, 21 tickets par A4, trait de coupe en pointillés —
// pour que le découpage soit identique quel que soit le design choisi.
// Aucun design ne colore les tickets selon le niveau : sur la version « sans légende », rien ne trahit la cachette.
// Avec un QR code (t.qr : un <svg>), chaque design lui réserve une colonne à droite (classe « has-qr »).

import QRCode from 'qrcode';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MONO = `ui-monospace, 'JetBrains Mono', 'DejaVu Sans Mono', Menlo, Consolas, monospace`;
const SERIF = `Georgia, 'Bitstream Charter', 'DejaVu Serif', 'Times New Roman', serif`;

/** Mise en page commune : A4, grille 3 × 7, traits de coupe. */
export const BASE_CSS = `
@page { size: A4; margin: 9mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #000; font-family: 'Bricolage Grotesque', system-ui, sans-serif;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.block { break-after: page; }
.block:last-child { break-after: auto; }
.meta { margin: 0 0 1.5mm; font-size: 7pt; color: #555; }
.sheet { display: grid; grid-template-columns: repeat(3, 63mm); justify-content: start; }
.slip { position: relative; width: 63mm; height: 38mm; border: 0.3mm dashed #888; overflow: hidden; break-inside: avoid; }
.qr { display: block; padding: 1.2mm; border-radius: 1mm; background: #fff; line-height: 0; }
.qr svg { display: block; width: 100%; height: auto; }
`;

// Le QR code (.qr, voir BASE_CSS) : modules foncés sur fond blanc, avec une marge (zone calme) pour qu'il se lise bien.
const qrBox = (t) => (t.qr ? `<div class="qr">${t.qr}</div>` : '');
const hasQr = (t) => (t.qr ? ' has-qr' : '');

const foot = (t) => `${t.legend ? `<span class="legend">${esc(t.legend)}</span>` : ''}<span class="how">${t.how}</span>`;

/* ---------------------------------------------------------------- 1. Classique */
const classique = {
  key: 'classique',
  name: 'Classique',
  description: 'Noir et blanc, sobre, très économe en encre. Parfait pour une imprimante de bureau.',
  css: `
.classique { display: grid; grid-template-rows: auto 1fr auto; height: 100%; padding: 3mm 3.5mm 2.5mm; }
.classique .top { display: flex; align-items: center; justify-content: space-between; font-size: 8pt; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
.classique .pts { padding: 0.6mm 2.6mm; border: 0.5mm solid #000; border-radius: 99mm; font-size: 12pt; letter-spacing: 0; }
.classique .code { align-self: center; font-family: ${MONO}; font-size: 17pt; font-weight: 800; letter-spacing: 0.08em; text-align: center; }
.classique .foot { display: grid; gap: 0.5mm; font-size: 6.5pt; font-weight: 600; color: #333; white-space: nowrap; }
.classique .legend { font-size: 7.5pt; font-weight: 800; color: #000; }
.classique .how b { color: #000; }
.classique.has-qr { grid-template-columns: 1fr 19mm; column-gap: 2.5mm; padding: 2.6mm 3mm 2.4mm 3.5mm; }
.classique.has-qr .top { grid-column: 1; display: grid; justify-items: start; gap: 1.2mm; font-size: 7pt; }
.classique.has-qr .pts { font-size: 11pt; }
.classique.has-qr .code { grid-column: 1; font-size: 14pt; letter-spacing: 0.05em; text-align: left; }
.classique.has-qr .foot { grid-column: 1; }
.classique.has-qr .qr { grid-column: 2; grid-row: 1 / -1; align-self: center; padding: 0.8mm; border: 0.3mm solid #000; }
`,
  slip: (t) => `<div class="classique${hasQr(t)}">
      <div class="top"><span>Chasse au CFA</span><span class="pts">${t.points} pts</span></div>
      <div class="code">${t.code}</div>
      <div class="foot">${foot(t)}</div>${qrBox(t)}
    </div>`,
};

/* ---------------------------------------------------------------- 2. Sticker */
const STICKER_COLORS = ['#ffd60a', '#19d3ff', '#b8ff3c', '#ff8ac4', '#ffb366', '#c9b8ff'];
const LOUPE = `<svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="56" cy="56" r="30" fill="#ffd60a" stroke="#1b0b4b" stroke-width="12"/><path d="M78 78 L108 108" stroke="#1b0b4b" stroke-width="18" stroke-linecap="round"/><path d="M42 50 a16 16 0 0 1 13 -10" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none"/></svg>`;
const sticker = {
  key: 'sticker',
  name: 'Sticker',
  description: 'Les couleurs de l’appli : bordures épaisses, ombre dure, pastille de points. Le plus fun.',
  css: `
.sticker { position: absolute; inset: 2.2mm 3.2mm 3.2mm 2.2mm; display: grid; grid-template-rows: auto 1fr auto;
  padding: 2mm 2.6mm 1.8mm; border: 0.7mm solid #1b0b4b; border-radius: 3.5mm; box-shadow: 1.1mm 1.1mm 0 #1b0b4b; color: #1b0b4b; }
.sticker .top { display: flex; align-items: center; gap: 1.2mm; font-size: 8.5pt; font-weight: 800; letter-spacing: 0.02em; text-transform: uppercase; }
.sticker .top svg { width: 4.6mm; height: 4.6mm; }
.sticker .top b { color: #6a3dff; }
.sticker .badge { position: absolute; top: -1.4mm; right: -1.4mm; display: grid; place-content: center; width: 13.5mm; height: 13.5mm;
  border: 0.7mm solid #1b0b4b; border-radius: 50%; background: #ff3d9a; color: #fff; text-align: center; transform: rotate(10deg);
  line-height: 0.9; box-shadow: 0.6mm 0.6mm 0 #1b0b4b; }
.sticker .badge strong { font-size: 14pt; font-weight: 800; }
.sticker .badge small { font-size: 6pt; font-weight: 800; text-transform: uppercase; }
.sticker .code { align-self: center; justify-self: start; padding: 0.8mm 2.4mm; border: 0.6mm solid #1b0b4b; border-radius: 2mm; background: #fff;
  font-family: ${MONO}; font-size: 15.5pt; font-weight: 800; letter-spacing: 0.06em; }
.sticker .foot { display: grid; gap: 0.3mm; font-size: 6.3pt; font-weight: 700; white-space: nowrap; }
.sticker .legend { font-size: 7pt; font-weight: 800; }
.sticker.has-qr { grid-template-columns: 1fr 19mm; column-gap: 1.6mm; }
.sticker.has-qr .top, .sticker.has-qr .code, .sticker.has-qr .foot { grid-column: 1; }
.sticker.has-qr .badge { width: 12mm; height: 12mm; }
.sticker.has-qr .badge strong { font-size: 12.5pt; }
.sticker.has-qr .code { padding: 0.7mm 1.5mm; font-size: 12.5pt; letter-spacing: 0.03em; }
.sticker.has-qr .qr { grid-column: 2; grid-row: 1 / -1; align-self: end; padding: 1.1mm; border: 0.5mm solid #1b0b4b; border-radius: 1.6mm; color: #1b0b4b; }
`,
  slip: (t) => `<div class="sticker${hasQr(t)}" style="background:${STICKER_COLORS[t.index % STICKER_COLORS.length]}">
      <div class="top">${LOUPE}<span>Chasse au <b>CFA</b></span></div>
      <div class="badge"><strong>${t.points}</strong><small>pts</small></div>
      <div class="code">${t.code}</div>
      <div class="foot">${foot(t)}</div>${qrBox(t)}
    </div>`,
};

/* ---------------------------------------------------------------- 3. Carte au trésor */
const COMPASS = `<svg class="compass" viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#6b4423" stroke-width="1.2" opacity="0.55">
  <circle cx="20" cy="20" r="13"/><path d="M20 3 L23 20 L20 37 L17 20 Z M3 20 L20 17 L37 20 L20 23 Z" fill="#6b4423" fill-opacity="0.25"/></g>
  <text x="20" y="9.5" text-anchor="middle" font-size="6" font-family="Georgia, serif" fill="#6b4423" opacity="0.8">N</text></svg>`;
const tresor = {
  key: 'tresor',
  name: 'Carte au trésor',
  description: 'Parchemin, boussole, sceau de cire rouge et écriture à l’ancienne. L’esprit « chasse au trésor ».',
  css: `
.tresor { position: absolute; inset: 1.6mm; display: grid; grid-template-rows: auto 1fr auto; padding: 2.2mm 3mm 1.8mm;
  background: radial-gradient(ellipse at 30% 30%, #fbf0d4 0%, #f1dfb3 60%, #e6cc93 100%); color: #4a2c12;
  border: 0.45mm solid #6b4423; outline: 0.25mm solid #6b4423; outline-offset: -1.2mm; border-radius: 1.2mm; font-family: ${SERIF}; }
.tresor .compass { position: absolute; left: 2.4mm; bottom: 5.2mm; width: 9mm; height: 9mm; }
.tresor .top { position: relative; padding-right: 14mm; font-size: 9.5pt; font-style: italic; font-weight: 700; line-height: 1.1; }
.tresor .top span { display: block; font-size: 6.4pt; font-style: normal; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; opacity: 0.8; }
.tresor .top em { font-style: normal; color: #a3262a; font-weight: 800; margin-right: 0.8mm; }
.tresor .seal { position: absolute; top: 1.4mm; right: 1.6mm; display: grid; place-content: center; width: 13mm; height: 13mm; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #d2463f 0%, #a3262a 55%, #7d1a1f 100%); color: #fde9c8; text-align: center; line-height: 0.95;
  box-shadow: 0 0 0 0.6mm #a3262a, 0 0 0 0.9mm #7d1a1f; transform: rotate(-8deg); font-family: ${SERIF}; }
.tresor .seal strong { font-size: 13pt; font-weight: 700; }
.tresor .seal small { font-size: 5.5pt; letter-spacing: 0.08em; text-transform: uppercase; }
.tresor .code { position: relative; align-self: center; justify-self: center; padding: 0 1mm 0.4mm; border-bottom: 0.35mm dashed #6b4423;
  font-family: ${MONO}; font-size: 15.5pt; font-weight: 800; letter-spacing: 0.08em; color: #2e1a08; }
.tresor .foot { position: relative; display: grid; gap: 0.3mm; padding-left: 10.5mm; font-size: 6.3pt; font-style: italic; white-space: nowrap; }
.tresor .legend { font-style: normal; font-weight: 800; font-size: 6.8pt; }
.tresor .how b { font-style: normal; }
.tresor.has-qr { grid-template-columns: 1fr 17mm; column-gap: 2mm; }
.tresor.has-qr .compass { display: none; }
.tresor.has-qr .top, .tresor.has-qr .code, .tresor.has-qr .foot { grid-column: 1; }
.tresor.has-qr .top { padding-right: 0; }
.tresor.has-qr .seal { width: 11.5mm; height: 11.5mm; top: 1.2mm; right: 3.6mm; }
.tresor.has-qr .seal strong { font-size: 11.5pt; }
.tresor.has-qr .code { justify-self: start; font-size: 13pt; letter-spacing: 0.06em; }
.tresor.has-qr .foot { padding-left: 0; }
.tresor.has-qr .qr { grid-column: 2; grid-row: 1 / -1; align-self: end; padding: 1mm; border: 0.35mm solid #6b4423; background: #fffdf6; color: #2e1a08; }
`,
  slip: (t) => `<div class="tresor${hasQr(t)}">${COMPASS}
      <div class="top"><em>✕</em>Trésor caché<span>Chasse au CFA</span></div>
      <div class="seal"><strong>${t.points}</strong><small>pièces</small></div>
      <div class="code">${t.code}</div>
      <div class="foot">${foot(t)}</div>${qrBox(t)}
    </div>`,
};

/* ---------------------------------------------------------------- 4. Ticket d'or */
const ticketOr = {
  key: 'ticket-or',
  name: 'Ticket d’or',
  description: 'Billet doré avec talon détachable, perforation et numéro de série. Effet « ticket gagnant ».',
  css: `
.ticket-or { position: absolute; inset: 1.6mm; display: grid; grid-template-columns: 1fr 15mm; border-radius: 1.6mm; overflow: hidden; color: #3d2600;
  background: linear-gradient(120deg, #f6d77a 0%, #fff1b8 28%, #e9b949 55%, #fbe39a 78%, #d9a233 100%);
  box-shadow: inset 0 0 0 0.9mm rgba(255,255,255,0.35), inset 0 0 0 1.25mm #8a5d06; }
.ticket-or .main { display: grid; grid-template-rows: auto 1fr auto; padding: 2.4mm 2mm 2mm 3mm; min-width: 0; }
.ticket-or .top { font-size: 8.6pt; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; white-space: nowrap; line-height: 1.1; }
.ticket-or .top span { display: block; font-size: 6pt; letter-spacing: 0.2em; opacity: 0.85; }
.ticket-or .code { align-self: center; justify-self: start; font-family: ${MONO}; font-size: 14.5pt; font-weight: 800; letter-spacing: 0.05em;
  color: #2a1a00; text-shadow: 0 0.2mm 0 rgba(255,255,255,0.6); }
.ticket-or .foot { display: grid; gap: 0.3mm; font-size: 6pt; font-weight: 700; white-space: nowrap; }
.ticket-or .legend { font-size: 6.6pt; font-weight: 800; }
.ticket-or .stub { position: relative; display: grid; align-content: center; justify-items: center; gap: 0.4mm;
  border-left: 0.4mm dashed #8a5d06; text-align: center; line-height: 0.9; }
.ticket-or .stub::before, .ticket-or .stub::after { content: ''; position: absolute; left: -1.9mm; width: 3.4mm; height: 3.4mm; border-radius: 50%;
  background: #fff; box-shadow: inset 0 0 0 0.35mm #8a5d06; }
.ticket-or .stub::before { top: -1.9mm; }
.ticket-or .stub::after { bottom: -1.9mm; }
.ticket-or .stub small { font-size: 5.2pt; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
.ticket-or .stub strong { font-size: 17pt; font-weight: 800; }
.ticket-or .stub .num { margin-top: 1.2mm; font-family: ${MONO}; font-size: 5.6pt; font-weight: 700; opacity: 0.8; }
.ticket-or.has-qr { grid-template-columns: 1fr 21mm; }
.ticket-or.has-qr .main { grid-template-rows: auto 1fr auto auto; padding: 2.4mm 1.6mm 2mm 3mm; }
.ticket-or.has-qr .top { font-size: 8pt; letter-spacing: 0.1em; }
.ticket-or.has-qr .code { font-size: 13pt; letter-spacing: 0.04em; }
.ticket-or.has-qr .value { margin-bottom: 0.6mm; font-size: 7pt; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; }
.ticket-or.has-qr .value strong { font-size: 13pt; letter-spacing: 0; }
.ticket-or.has-qr .stub { gap: 0.8mm; padding: 0 0.6mm 0 1mm; }
.ticket-or.has-qr .stub .num { margin-top: 0; }
.ticket-or.has-qr .qr { width: 17mm; padding: 1mm; background: #fffdf2; color: #2a1a00; box-shadow: 0 0 0 0.3mm #8a5d06; }
`,
  slip: (t) => {
    const num = `<span class="num">N° ${String(t.serial).padStart(2, '0')}/${t.total}</span>`;
    // Avec QR code : le QR prend le talon, la valeur passe sur le billet.
    const stub = t.qr ? `<small>Scanne-moi</small>${qrBox(t)}${num}` : `<small>Valeur</small><strong>${t.points}</strong><small>points</small>${num}`;
    return `<div class="ticket-or${hasQr(t)}">
      <div class="main">
        <div class="top">★ Ticket d’or ★<span>Chasse au CFA</span></div>
        <div class="code">${t.code}</div>${t.qr ? `\n        <div class="value"><strong>${t.points}</strong> points</div>` : ''}
        <div class="foot">${foot(t)}</div>
      </div>
      <div class="stub">${stub}</div>
    </div>`;
  },
};

/* ---------------------------------------------------------------- 5. Cadeau */
// Un paquet cadeau : nœud, couvercle, ruban vertical. Une couleur par nombre de points (le nombre est de toute façon
// imprimé sur le ticket : la couleur ne révèle rien de plus). Valeur inconnue → gris neutre.
export const GIFT_COLORS = Object.freeze({
  10: { name: 'Vert menthe', box: '#9af3d0', lid: '#2ee6a6', ribbon: '#ff3d9a' },
  15: { name: 'Bleu ciel', box: '#8fe6ff', lid: '#19d3ff', ribbon: '#ffd60a' },
  20: { name: 'Vert pomme', box: '#dcff9c', lid: '#b8ff3c', ribbon: '#6a3dff' },
  30: { name: 'Orange', box: '#ffc285', lid: '#ff8a1f', ribbon: '#19d3ff' },
  45: { name: 'Rose', box: '#ffa3cf', lid: '#ff3d9a', ribbon: '#ffd60a' },
  55: { name: 'Violet', box: '#c3b0ff', lid: '#6a3dff', ribbon: '#b8ff3c', lidInk: '#ffffff' },
  60: { name: 'Rouge', box: '#ffa3a3', lid: '#ff4545', ribbon: '#ffd60a', lidInk: '#ffffff' },
  85: { name: 'Or', box: '#ffe98a', lid: '#f2b705', ribbon: '#e0115f' },
});
const GIFT_DEFAULT = { box: '#e6e1f5', lid: '#b9b0d9', ribbon: '#ff3d9a' };
const giftBow = (ribbon) => `<svg class="bow" viewBox="0 0 64 30" aria-hidden="true"><g stroke="#1b0b4b" stroke-width="2.4" stroke-linejoin="round">
  <path d="M30 22 C 20 30, 4 28, 3 17 C 2 6, 18 4, 30 18 Z" fill="${ribbon}"/>
  <path d="M34 22 C 44 30, 60 28, 61 17 C 62 6, 46 4, 34 18 Z" fill="${ribbon}"/>
  <path d="M11 15 C 15 12, 22 14, 28 19 M53 15 C 49 12, 42 14, 36 19" fill="none" stroke-width="1.6" opacity="0.55"/>
  <rect x="26" y="15" width="12" height="11" rx="3" fill="${ribbon}"/></g></svg>`;
const sparkle = (variant) => `<svg class="sparkle sparkle--${variant}" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 0 L12.4 7.6 L20 10 L12.4 12.4 L10 20 L7.6 12.4 L0 10 L7.6 7.6 Z" fill="#fff" stroke="#1b0b4b" stroke-width="1.2"/></svg>`;
const cadeau = {
  key: 'cadeau',
  name: 'Cadeau',
  description: 'Un paquet cadeau avec nœud et ruban, une couleur par nombre de points. Ambiance fêtes !',
  css: `
.cadeau { position: absolute; inset: 1.2mm 1.6mm 1.9mm 1.4mm; display: grid; grid-template-columns: 1fr 4mm 24mm;
  grid-template-rows: 6.2mm 6mm 1fr; color: #1b0b4b; }
.cadeau .bow { grid-column: 2; grid-row: 1 / 3; justify-self: center; align-self: start; z-index: 3; width: 18mm; height: 8.4mm; margin-top: -0.4mm; }
.cadeau .lid { grid-column: 1 / -1; grid-row: 2; z-index: 1; border: 0.6mm solid #1b0b4b; border-radius: 1.4mm; background: var(--lid);
  box-shadow: 0 0.7mm 0 rgba(27, 11, 75, 0.35); }
.cadeau .box { grid-column: 1 / -1; grid-row: 3; margin: -0.2mm 1.3mm 0; border: 0.6mm solid #1b0b4b; border-top: 0; border-radius: 0 0 1.4mm 1.4mm;
  background: var(--box); box-shadow: 1mm 1mm 0 #1b0b4b; }
.cadeau .ribbon { grid-column: 2; grid-row: 2 / -1; z-index: 2; margin-bottom: 0.6mm; border-inline: 0.5mm solid #1b0b4b; background: var(--ribbon); }
.cadeau .brand, .cadeau .scan { grid-row: 2; z-index: 2; align-self: center; font-size: 6.6pt; font-weight: 800; letter-spacing: 0.08em;
  text-transform: uppercase; white-space: nowrap; color: var(--lid-ink); }
.cadeau .brand { grid-column: 1; padding-left: 2.4mm; }
.cadeau .scan { grid-column: 3; justify-self: center; font-size: 5.8pt; letter-spacing: 0.12em; }
.cadeau .content { grid-column: 1; grid-row: 3; z-index: 2; display: grid; align-content: center; gap: 1mm; padding: 0.6mm 0.8mm 1.2mm 3mm; min-width: 0; }
.cadeau .pts { display: flex; align-items: baseline; gap: 0.8mm; line-height: 0.9; }
.cadeau .pts strong { font-size: 19pt; font-weight: 800; letter-spacing: -0.02em; }
.cadeau .pts small { font-size: 8pt; font-weight: 800; text-transform: uppercase; }
.cadeau .code { justify-self: start; padding: 0.6mm 1.5mm; border: 0.5mm solid #1b0b4b; border-radius: 1.4mm; background: #fff;
  font-family: ${MONO}; font-size: 11.5pt; font-weight: 800; letter-spacing: 0.02em; white-space: nowrap; }
.cadeau .foot { display: grid; gap: 0.2mm; font-size: 6pt; font-weight: 700; white-space: nowrap; }
.cadeau .legend { font-size: 6.6pt; font-weight: 800; }
.cadeau .side { grid-column: 3; grid-row: 3; z-index: 2; align-self: center; justify-self: center; margin-right: 1.1mm; }
.cadeau .qr { width: 20.6mm; padding: 1.5mm; border: 0.4mm solid #1b0b4b; border-radius: 1.4mm; color: #000; }
.cadeau .side.pts { display: grid; justify-items: center; }
.cadeau .side.pts strong { font-size: 24pt; }
.cadeau .sparkle { position: absolute; z-index: 3; width: 3.4mm; height: 3.4mm; }
.cadeau .sparkle--a { left: 0.4mm; top: 3.2mm; transform: rotate(12deg); }
.cadeau .sparkle--b { right: 0.2mm; top: 2.4mm; width: 2.6mm; height: 2.6mm; }
`,
  slip: (t) => {
    const c = GIFT_COLORS[t.points] ?? GIFT_DEFAULT;
    const vars = `--box:${c.box};--lid:${c.lid};--ribbon:${c.ribbon};--lid-ink:${c.lidInk ?? '#1b0b4b'}`;
    const pts = `<strong>${t.points}</strong><small>pts</small>`;
    // Avec QR : les points vont dans le paquet à gauche, le QR à droite du ruban. Sans QR : les points prennent sa place.
    const footer = t.qr ? (t.legend ? `<div class="foot"><span class="legend">${esc(t.legend)}</span></div>` : '') : `<div class="foot">${foot(t)}</div>`;
    return `<div class="cadeau" style="${vars}">${t.points >= 85 ? sparkle('a') + sparkle('b') : ''}
      ${giftBow(c.ribbon)}<div class="lid"></div><div class="box"></div><div class="ribbon"></div>
      <span class="brand">Chasse au CFA</span>${t.qr ? '<span class="scan">Scanne-moi</span>' : ''}
      <div class="content">${t.qr ? `<div class="pts">${pts}</div>` : ''}<div class="code">${t.code}</div>${footer}</div>
      ${t.qr ? `<div class="side">${qrBox(t)}</div>` : `<div class="side pts">${pts}</div>`}
    </div>`;
  },
};

/** QR code en SVG (modules foncés regroupés par lignes : fichier léger, bords nets à l'impression). */
export function qrSvg(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  let d = '';
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; ) {
      if (!modules.data[y * n + x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < n && modules.data[y * n + x + run]) run += 1;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  // Un léger contour de la même couleur (0,04 module de chaque côté) soude les modules voisins : sans lui, les bords
  // des rectangles adjacents laissent des filets blancs à l'impression et le QR devient difficile à lire.
  return `<svg viewBox="0 0 ${n} ${n}" aria-hidden="true"><path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="0.08" stroke-linejoin="miter"/></svg>`;
}
export const DESIGNS = Object.freeze([classique, sticker, tresor, ticketOr, cadeau]);
export const designByKey = (key) => DESIGNS.find((d) => d.key === key);
