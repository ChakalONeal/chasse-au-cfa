import { burst, cannons, clearConfetti } from './confetti.js';
import { countUp, fmt, h, reducedMotion, sleep, vibrate } from './dom.js';
import { plural } from './ui.js';
import { setQuiet } from './toast.js';

/*
 * « Révélation » : la grande animation quand un code est validé.
 *   0.0 s  l'écran s'ouvre depuis le bas, le badge « PAPIER VALIDÉ ! » tombe
 *   0.3 s  la carte mystère arrive et se secoue
 *   1.0 s  elle se retourne → le type de cachette apparaît (+ confettis, vibration)
 *   1.5 s  les points « +85 » montent de 0 à 85
 *   2.5 s  ton nouveau total et ta nouvelle place
 *   2.9 s  bouton « Continuer »
 * Les durées CSS (styles.css) et les délais JS ci-dessous sont alignés.
 */

const FLAVOR = {
  facile: ['Bien vu ! 👀', 'Dans la poche ! 😎', 'Et de un de plus ! 🎯'],
  intermediaire: ['Joli flair ! 🔥', 'Tu as l’œil ! 🕵️', 'Pas mal du tout ! 💪'],
  difficile: ['INCROYABLE ! 🤯', 'Légendaire ! 🏆', 'Cachette de boss ! 👑'],
};
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * @param {object} p
 * @param {object} p.result      réponse de POST /api/claim
 * @param {{points:number, rank:number}} p.before  état du joueur avant la validation
 * @returns {Promise<void>} résolu quand le joueur ferme l'écran
 */
export function showReveal({ result, before }) {
  return new Promise((resolve) => {
    const { level, school, points } = result;
    const previousRank = result.player.previousRank ?? before.rank;
    const gained = Math.max(0, previousRank - result.player.rank);
    const heavy = level.key === 'difficile' || points >= 55;

    setQuiet(true);
    const previouslyFocused = document.activeElement;

    const plus = h('span', { class: 'reveal__plus num' }, '+0');
    const totalEl = h('b', { class: 'num' }, fmt(before.points));
    // Désactivé tant qu'il est invisible : un double-tap sur « Valider » ne doit pas fermer l'animation.
    const close = h('button', { class: 'btn btn--block', type: 'button', disabled: true }, 'Continuer');

    const rankLine = h('span', { class: `reveal__rank ${gained > 0 ? 'up' : ''}` });
    if (gained > 0) rankLine.textContent = `↑ +${plural(gained, 'place', 'places')} · tu es #${result.player.rank}`;
    else rankLine.textContent = `Tu es #${result.player.rank} au classement`;

    const root = h(
      'div',
      {
        class: 'reveal',
        dataset: { level: level.key },
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `Papier validé : ${level.place}, ${points} points`,
        tabindex: '-1',
      },
      h(
        'div',
        { class: 'reveal__inner' },
        h('p', { class: 'reveal__kicker' }, 'Papier validé !'),
        h(
          'div',
          { class: 'flip', 'aria-hidden': 'true' },
          h(
            'div',
            { class: 'flip__card' },
            h('div', { class: 'flip__face flip__face--front' }, h('span', {}, '?')),
            h(
              'div',
              { class: 'flip__face flip__face--back' },
              h('span', { class: 'flip__emoji' }, level.emoji),
              h('span', { class: 'flip__place' }, level.place),
              school ? h('span', { class: 'flip__school' }, school.name) : null,
            ),
          ),
        ),
        h('div', { class: 'reveal__gain' }, plus, h('span', { class: 'reveal__pts' }, 'pts')),
        h('p', { class: 'reveal__tag' }, pick(FLAVOR[level.key] ?? FLAVOR.facile)),
        h('div', { class: 'reveal__sum' }, h('span', {}, 'Ton total'), totalEl, rankLine),
        close,
      ),
    );

    document.body.append(root);
    document.body.style.overflow = 'hidden';

    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    const instant = reducedMotion();
    const t = (ms) => (instant ? 0 : ms);
    let stopCounters = [];

    // 1.0 s : la carte se retourne
    later(t(1000), () => {
      vibrate(heavy ? [30, 40, 30, 40, 80] : [25, 30, 25]);
      burst({ x: 0.5, y: 0.42, count: level.key === 'facile' ? 55 : level.key === 'intermediaire' ? 100 : 150, power: 17 });
      if (heavy) cannons({ count: level.key === 'difficile' ? 80 : 45 });
    });
    // 1.5 s : les points montent
    later(t(1550), () => {
      stopCounters.push(
        countUp(plus, 0, points, {
          duration: Math.min(1100, 500 + points * 9),
          format: (n) => `+${fmt(n)}`,
          onDone: () => plus.classList.add('done'),
        }),
      );
    });
    // 2.5 s : le total monte
    later(t(2500), () => {
      stopCounters.push(countUp(totalEl, before.points, result.player.points, { duration: 900 }));
    });

    // 2.9 s : le bouton apparaît, on peut le valider
    later(t(2900), () => {
      close.disabled = false;
      close.focus({ preventScroll: true });
    });

    let closed = false;
    const finish = async () => {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout);
      stopCounters.forEach((stop) => stop());
      root.classList.add('is-closing');
      await sleep(instant ? 0 : 280);
      root.remove();
      document.body.style.overflow = '';
      clearConfetti();
      setQuiet(false);
      previouslyFocused?.focus?.({ preventScroll: true });
      resolve();
    };

    close.addEventListener('click', finish);
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !close.disabled) finish();
    });
    root.focus({ preventScroll: true }); // les lecteurs d'écran annoncent le dialogue
  });
}
