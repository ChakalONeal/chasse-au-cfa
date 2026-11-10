import { ago, fmt, h } from '../dom.js';
import { avatar, levelChip } from '../ui.js';
import { toast } from '../toast.js';

/**
 * Vue « Moi » : profil, code de secours, mes trouvailles, appareil.
 * @param {{ onLogout: ()=>void }} opts
 */
export function createProfile({ onLogout }) {
  const avatarHost = h('div', { 'aria-hidden': 'true' });
  const name = h('h2', {});
  const classe = h('span', { class: 'chip' });
  const stat = (label) => {
    const n = h('span', { class: 'stat__n num' }, '0');
    return { n, el: h('div', { class: 'stat' }, n, h('span', { class: 'stat__l' }, label)) };
  };
  const sPoints = stat('points');
  const sRank = stat('classement');
  const sFound = stat('papiers');

  const head = h(
    'section',
    { class: 'card' },
    h('div', { class: 'profile-head' }, avatarHost, name, classe),
    h('div', { class: 'profile-stats' }, sPoints.el, sRank.el, sFound.el),
  );

  /* code de secours */
  const recovery = h('output', { class: 'recovery', 'aria-label': 'Ton code de secours' }, '—');
  const copy = h('button', { class: 'btn btn--cyan btn--small', type: 'button' }, 'Copier le code');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(recovery.textContent);
      toast({ emoji: '📋', text: 'Code de secours copié !', tone: 'good', ms: 2200 });
    } catch {
      const range = document.createRange();
      range.selectNodeContents(recovery);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      toast({ emoji: '👆', text: 'Code sélectionné : copie-le à la main.', ms: 2600 });
    }
  });
  const recoveryCard = h(
    'section',
    { class: 'card card--yellow' },
    h('p', { class: 'eyebrow' }, 'À garder précieusement'),
    h('h2', { class: 'h2' }, 'Ton code de secours'),
    recovery,
    h('p', { class: 'hint', style: { color: 'var(--ink)', margin: '0 0 12px' } }, 'Il te permet de retrouver tes points sur un autre téléphone ou si tu vides ton navigateur. Prends-le en photo 📸'),
    copy,
  );

  /* trouvailles */
  const finds = h('ul', { class: 'finds' });
  const findsEmpty = h('p', { class: 'empty' }, h('b', {}, 'Rien pour l’instant'), 'Tes trouvailles s’afficheront ici. Bonne chasse ! 🔎');
  const findsCard = h('section', { class: 'card' }, h('p', { class: 'eyebrow' }, 'Mon butin'), h('h2', { class: 'h2' }, 'Mes trouvailles'), finds, findsEmpty);

  /* appareil */
  const deviceText = h('p', { class: 'device-note' });
  const logout = h('button', { class: 'btn btn--small btn--pink', type: 'button' }, 'Changer de profil sur cet appareil');
  logout.addEventListener('click', () => {
    if (confirm('Quitter ce profil sur cet appareil ?\n\nTu ne perds aucun point : tu pourras le retrouver avec ton code de secours.')) onLogout();
  });
  const deviceCard = h(
    'section',
    { class: 'card' },
    h('p', { class: 'eyebrow' }, 'Sécurité'),
    h('h2', { class: 'h2', style: { marginBottom: '12px' } }, 'Cet appareil'),
    deviceText,
    h('div', { style: { marginTop: '16px' } }, logout),
  );

  const el = h('div', { class: 'stack' }, head, recoveryCard, findsCard, deviceCard);

  let shownFinds = '';
  return {
    el,
    update({ me, snapshot }) {
      if (!me) return;
      const p = me.player;
      if (avatarHost.dataset.id !== String(p.id) || name.textContent !== p.name) {
        avatarHost.replaceChildren(avatar(p.id, p.name, 'avatar--lg'));
        avatarHost.dataset.id = String(p.id);
      }
      name.textContent = p.name;
      classe.textContent = p.classe;
      sPoints.n.textContent = fmt(p.points);
      sRank.n.textContent = `#${p.rank}`;
      sFound.n.textContent = fmt(p.found);
      recovery.textContent = p.recoveryCode;
      const others = Math.max(0, (p.devices ?? 1) - 1);
      deviceText.textContent = `Cet appareil est enregistré. ${others > 0 ? `${others} autre${others > 1 ? 's' : ''} appareil${others > 1 ? 's sont liés' : ' est lié'} à ton profil.` : 'Même si tu fermes la page ou vides le cache, tu seras reconnu.'}`;

      const key = me.claims.map((c) => c.id).join(',');
      if (key !== shownFinds) {
        shownFinds = key;
        finds.replaceChildren(
          ...me.claims.map((c) =>
            h(
              'li',
              { class: 'find' },
              h('span', { class: 'find__what' }, levelChip(c.level), h('small', {}, `${c.school?.name ?? ''} · ${ago(c.at)}`)),
              h('span', { class: 'find__pts num' }, `+${c.points}`),
            ),
          ),
        );
      }
      findsEmpty.hidden = me.claims.length > 0;
    },
  };
}
