import { api, session } from '../api.js';
import { fmt, h } from '../dom.js';
import { logo } from '../ui.js';

/**
 * Écran d'accueil : création du profil, ou « retrouver mon profil » (nouvel appareil).
 * @param {{ onAuth: (res:object, opts:{created:boolean})=>void, onShowBoard: ()=>void, notice?: string, mode?: 'register'|'reconnect' }} opts
 */
export function createWelcome({ onAuth, onShowBoard, notice = '', mode: initialMode = notice ? 'reconnect' : 'register' }) {
  let mode = 'register';
  const known = session.identity ?? {};

  const refs = {};
  const field = (name, label, props) => {
    const input = h('input', {
      class: 'input',
      id: `f-${name}`,
      name,
      type: 'text',
      required: true,
      autocomplete: props.autocomplete ?? 'off',
      autocapitalize: props.autocapitalize ?? 'words',
      spellcheck: 'false',
      maxlength: props.maxlength ?? 40,
      placeholder: props.placeholder,
      'aria-describedby': `e-${name}`,
    });
    if (known[name]) input.value = known[name];
    const error = h('p', { class: 'field__error', id: `e-${name}`, role: 'alert' });
    const wrap = h('div', { class: 'field' }, h('label', { for: `f-${name}` }, label), input, error);
    refs[name] = { input, error, wrap };
    return wrap;
  };

  const recoveryField = field('recoveryCode', 'Code de secours', {
    placeholder: 'LION-4821',
    maxlength: 20,
    autocapitalize: 'characters',
  });

  const title = h('h2', { class: 'h2' }, 'Crée ton profil');
  const banner = h('p', { class: 'form-note', role: 'status' });
  const formError = h('p', { class: 'form-note form-note--error', role: 'alert' });
  const submit = h('button', { class: 'btn btn--pink btn--block', type: 'submit' }, "C'est parti !");
  const toggle = h('button', { class: 'btn btn--ghost', type: 'button' }, "J'ai déjà un profil");
  const hint = h('p', { class: 'hint' }, '');

  const form = h(
    'form',
    { class: 'card welcome-card', novalidate: true },
    title,
    banner,
    h(
      'div',
      { class: 'fields' },
      h('div', { class: 'fields fields--2' }, field('prenom', 'Prénom', { placeholder: 'Léa', autocomplete: 'given-name' }), field('nom', 'Nom', { placeholder: 'Martin', autocomplete: 'family-name' })),
      field('classe', 'Classe', { placeholder: 'BTS MCO 1', maxlength: 24, autocapitalize: 'characters', autocomplete: 'off' }),
      recoveryField,
    ),
    formError,
    submit,
    hint,
  );

  const stats = {
    players: h('span', { class: 'stat__n num' }, '–'),
    found: h('span', { class: 'stat__n num' }, '–'),
    points: h('span', { class: 'stat__n num' }, '–'),
  };
  const statsEl = h(
    'div',
    { class: 'stats', 'aria-label': 'La chasse en ce moment' },
    h('div', { class: 'stat' }, stats.players, h('span', { class: 'stat__l' }, 'chasseurs')),
    h('div', { class: 'stat' }, stats.found, h('span', { class: 'stat__l' }, 'papiers trouvés')),
    h('div', { class: 'stat' }, stats.points, h('span', { class: 'stat__l' }, 'points gagnés')),
  );

  const boardLink = h('button', { class: 'btn btn--ghost', type: 'button', onclick: onShowBoard }, 'Voir le classement 🏆');

  const el = h(
    'section',
    { class: 'view-welcome' },
    h(
      'header',
      { class: 'hero' },
      h('span', { class: 'sticker' }, 'BDA BACCHUS · Montsouris × Montrouge'),
      logo(),
      h('p', { class: 'lead' }, 'Des papiers sont cachés dans les deux CFA. Trouve-les, tape leur code, grimpe au classement !'),
    ),
    form,
    h('div', { class: 'welcome-links' }, toggle, boardLink),
    statsEl,
  );

  /* ---------- mode inscription / reconnexion ---------- */

  function setMode(next, { message = '', focus = true } = {}) {
    mode = next;
    const reconnect = mode === 'reconnect';
    title.textContent = reconnect ? 'Retrouve ton profil' : 'Crée ton profil';
    submit.textContent = reconnect ? 'Retrouver mon profil' : "C'est parti !";
    toggle.textContent = reconnect ? 'Créer un nouveau profil' : "J'ai déjà un profil";
    recoveryField.hidden = !reconnect;
    refs.recoveryCode.input.required = reconnect;
    hint.textContent = reconnect
      ? 'Ton code de secours est affiché dans l’onglet « Moi » de ton ancien appareil. Tu l’as perdu ? Demande à un membre du BDA.'
      : 'Un seul profil par élève. Ton téléphone est mémorisé : tu ne perds rien si tu quittes la page.';
    banner.hidden = !message;
    banner.textContent = message;
    clearErrors();
    if (!focus) return; // au chargement on ne fait pas surgir le clavier sur téléphone
    (reconnect && refs.prenom.input.value && refs.nom.input.value && refs.classe.input.value ? refs.recoveryCode : refs.prenom).input.focus({ preventScroll: true });
  }

  function clearErrors() {
    formError.hidden = true;
    formError.textContent = '';
    for (const r of Object.values(refs)) {
      r.wrap.classList.remove('has-error');
      r.error.textContent = '';
    }
  }

  function showFieldError(name, message) {
    const r = refs[name];
    if (!r) {
      formError.hidden = false;
      formError.textContent = message;
      return;
    }
    r.wrap.classList.add('has-error');
    r.error.textContent = message;
    r.input.focus();
  }

  toggle.addEventListener('click', () => setMode(mode === 'register' ? 'reconnect' : 'register'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();
    const value = (name) => refs[name].input.value.trim();
    const identity = { prenom: value('prenom'), nom: value('nom'), classe: value('classe') };
    const missing = Object.entries(identity).find(([, v]) => !v);
    if (missing) return showFieldError(missing[0], 'Ce champ est obligatoire.');
    if (mode === 'reconnect' && !value('recoveryCode')) return showFieldError('recoveryCode', 'Entre ton code de secours.');

    submit.disabled = true;
    submit.classList.add('is-busy');
    try {
      const res =
        mode === 'register'
          ? await api('/api/register', { method: 'POST', body: { ...identity, nonce: session.nonce }, retries: 2 })
          : await api('/api/reconnect', { method: 'POST', body: { ...identity, recoveryCode: value('recoveryCode') } });
      session.clearNonce();
      onAuth(res, { created: mode === 'register' });
    } catch (err) {
      if (err.code === 'exists') {
        const id = err.data?.identity ?? identity;
        for (const k of ['prenom', 'nom', 'classe']) refs[k].input.value = id[k] ?? identity[k];
        setMode('reconnect', { message: 'Ce profil existe déjà ! Entre ton code de secours pour le retrouver sur cet appareil.' });
      } else if (err.code === 'invalid_identity') {
        showFieldError(err.data?.field ?? 'prenom', err.message);
      } else if (err.code === 'bad_recovery') {
        showFieldError('recoveryCode', 'Profil ou code de secours incorrect. Vérifie l’orthographe de tes nom, prénom et classe.');
      } else {
        formError.hidden = false;
        formError.textContent = err.message;
      }
    } finally {
      submit.disabled = false;
      submit.classList.remove('is-busy');
    }
  });

  setMode(initialMode, { message: notice, focus: false });

  return {
    el,
    update(snapshot) {
      if (!snapshot) return;
      stats.players.textContent = fmt(snapshot.totals.players);
      stats.found.textContent = `${fmt(snapshot.totals.found)}/${fmt(snapshot.totals.papers)}`;
      stats.points.textContent = fmt(snapshot.totals.points);
    },
    focus() {
      refs.prenom.input.focus({ preventScroll: true });
    },
  };
}
