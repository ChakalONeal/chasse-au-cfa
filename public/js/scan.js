import { h, vibrate } from './dom.js';
import { codeFromText } from './ticket.js';

/*
 * Scanner de QR code des tickets, dans l'appli : la caméra s'ouvre, on vise le ticket, c'est validé.
 * Lecture du QR : BarcodeDetector quand le navigateur le propose (Chrome Android), sinon jsQR (iPhone…),
 * chargé seulement au premier scan. Tout se passe sur le téléphone : aucune image n'est envoyée.
 */

let jsqrPromise = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsqrPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/jsQR.js';
    script.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('jsQR absent')));
    script.onerror = () => {
      jsqrPromise = null;
      reject(new Error('jsQR introuvable'));
    };
    document.head.append(script);
  });
  return jsqrPromise;
}

async function makeDecoder() {
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      return async (canvas) => (await detector.detect(canvas)).map((b) => b.rawValue);
    }
  } catch {
    /* on passe à jsQR */
  }
  const jsQR = await loadJsQR();
  return async (canvas, ctx) => {
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    return found ? [found.data] : [];
  };
}

function cameraProblem(err) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'Le scanner a besoin d’une adresse sécurisée (https). Tape le code du ticket à la main, ou prends le QR en photo avec l’appareil photo du téléphone.';
  }
  if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
    return 'Tu as refusé l’accès à la caméra. Autorise-la dans les réglages du navigateur, ou tape le code du ticket à la main.';
  }
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return 'Aucune caméra trouvée sur cet appareil. Tape le code du ticket à la main.';
  return 'Impossible d’ouvrir la caméra. Tape le code du ticket à la main.';
}

/** Ouvre le scanner. Résolu avec le code lu (« K7Q2M9XP »), ou null si l'élève ferme sans scanner. */
export function openScanner() {
  return new Promise((resolve) => {
    const video = h('video', { class: 'scanner__video', playsinline: true, muted: true, autoplay: true, 'aria-hidden': 'true' });
    video.muted = true; // iOS : obligatoire pour la lecture automatique
    const status = h('p', { class: 'scanner__status', role: 'status' }, 'Ouverture de la caméra…');
    const close = h('button', { class: 'btn btn--block', type: 'button' }, 'Fermer');
    const root = h(
      'div',
      { class: 'scanner', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Scanner un ticket', tabindex: '-1' },
      h(
        'div',
        { class: 'scanner__inner' },
        h('p', { class: 'scanner__kicker' }, '📷 Scanner un ticket'),
        h('div', { class: 'scanner__view' }, video, h('div', { class: 'scanner__frame', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('div', { class: 'scanner__laser', 'aria-hidden': 'true' })),
        status,
        close,
      ),
    );

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let stream = null;
    let done = false;
    let timer = 0;
    let lastWrong = 0;

    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      root.classList.add('is-closing');
      setTimeout(() => root.remove(), 220);
      document.body.style.overflow = '';
      resolve(code);
    };

    close.addEventListener('click', () => finish(null));
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') finish(null);
    });
    document.body.append(root);
    document.body.style.overflow = 'hidden';
    root.focus({ preventScroll: true });

    (async () => {
      let decode;
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('insecure');
        [stream, decode] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }),
          makeDecoder(),
        ]);
      } catch (err) {
        stream?.getTracks().forEach((t) => t.stop());
        if (done) return;
        root.classList.add('is-error');
        status.textContent = cameraProblem(err);
        close.textContent = 'Taper le code';
        return;
      }
      if (done) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      status.textContent = 'Vise le QR code du ticket';

      const tick = async () => {
        if (done) return;
        if (video.readyState >= 2 && video.videoWidth) {
          // Image réduite (640 px max) : plus rapide, et largement assez pour un QR qui remplit le cadre.
          const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          let texts = [];
          try {
            texts = await decode(canvas, ctx);
          } catch {
            /* image illisible : on réessaie */
          }
          for (const text of texts) {
            const code = codeFromText(text);
            if (code) {
              vibrate([30, 40, 30]);
              root.classList.add('is-found');
              status.textContent = 'Ticket détecté !';
              setTimeout(() => finish(code), 250);
              return;
            }
            if (Date.now() - lastWrong > 2500) {
              lastWrong = Date.now();
              status.textContent = 'Ce QR code n’est pas un ticket de la chasse 🤔';
              setTimeout(() => !done && (status.textContent = 'Vise le QR code du ticket'), 2200);
            }
          }
        }
        timer = setTimeout(tick, 120);
      };
      tick();
    })();
  });
}
