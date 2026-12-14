import { ago, h, reducedMotion, sleep, vibrate } from './dom.js';
import { setQuiet } from './toast.js';
import { prettyCode } from './ticket.js';

/*
 * L'écran « raté » : ticket déjà validé par quelqu'un d'autre (ou inconnu).
 * Même mise en scène que la victoire, version « dommage » : le ticket arrive, le tampon « DÉJÀ PRIS » s'abat dessus.
 */

const CHEER = ['Il en reste plein d’autres, fonce ! 🏃', 'La prochaine est pour toi ! 💪', 'Garde l’œil ouvert, ça repart ! 👀'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * @param {object} p
 * @param {'taken'|'unknown'} p.kind
 * @param {string} p.code   code du ticket (« K7Q2M9XP »)
 * @param {number|null} [p.at]  quand il a été validé (ms) — le serveur ne dit jamais par qui
 * @returns {Promise<void>} résolu quand l'élève ferme l'écran
 */
export function showOops({ kind, code, at = null }) {
  return new Promise((resolve) => {
    setQuiet(true);
    const previouslyFocused = document.activeElement;
    const taken = kind === 'taken';

    const who = taken
      ? h('p', { class: 'oops__who' }, 'Quelqu’un l’a validé avant toi', at ? [' ', h('b', {}, ago(at))] : '', '.')
      : h('p', { class: 'oops__who' }, 'Ce code ne correspond à aucun ticket de la chasse. Vérifie qu’il s’agit bien d’un ticket officiel.');
    const close = h('button', { class: 'btn btn--block', type: 'button' }, 'Continuer la chasse');

    const root = h(
      'div',
      { class: 'oops', dataset: { kind }, role: 'alertdialog', 'aria-modal': 'true', 'aria-label': taken ? 'Ticket déjà validé' : 'Ticket inconnu', tabindex: '-1' },
      h(
        'div',
        { class: 'oops__inner' },
        h('p', { class: 'oops__kicker' }, taken ? 'Trop tard !' : 'Ticket inconnu'),
        h(
          'div',
          { class: 'oops__ticket', 'aria-hidden': 'true' },
          h('span', { class: 'oops__brand' }, 'Chasse au CFA'),
          h('span', { class: 'oops__code num' }, prettyCode(code)),
          h('span', { class: 'oops__stamp' }, taken ? 'Déjà pris' : 'Inconnu'),
        ),
        h('p', { class: 'oops__emoji', 'aria-hidden': 'true' }, taken ? '😱' : '🤔'),
        who,
        h('p', { class: 'oops__tag' }, taken ? `Aucun point cette fois. ${pick(CHEER)}` : 'Aucun point n’a été compté.'),
        close,
      ),
    );

    document.body.append(root);
    document.body.style.overflow = 'hidden';
    const instant = reducedMotion();
    const stampTimer = setTimeout(() => vibrate([90, 50, 90]), instant ? 0 : 650); // au moment où le tampon frappe

    let closed = false;
    const finish = async () => {
      if (closed) return;
      closed = true;
      clearTimeout(stampTimer);
      root.classList.add('is-closing');
      await sleep(instant ? 0 : 260);
      root.remove();
      document.body.style.overflow = '';
      setQuiet(false);
      previouslyFocused?.focus?.({ preventScroll: true });
      resolve();
    };
    close.addEventListener('click', finish);
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') finish();
    });
    root.focus({ preventScroll: true });
    setTimeout(() => !closed && close.focus({ preventScroll: true }), instant ? 0 : 900);
  });
}
