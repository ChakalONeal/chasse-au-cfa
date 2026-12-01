/*
 * Le QR code d'un ticket contient un lien « https://chakaloneal.github.io/chasse-au-cfa/?c=K7Q2M9XP ».
 * Ici on retrouve le code, que le QR ait été lu par l'appareil photo (lien ouvert) ou par le scanner de l'appli.
 */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // = server/codes.js (ni 0/O, ni 1/I/L)
const LENGTH = 8;

const clean = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const valid = (code) => code.length === LENGTH && [...code].every((ch) => ALPHABET.includes(ch));

/** « https://…/?c=K7Q2M9XP », « K7Q2-M9XP » → « K7Q2M9XP » ; tout autre contenu → null. */
export function codeFromText(text) {
  const raw = String(text ?? '').trim();
  let candidate = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      candidate = new URL(raw).searchParams.get('c') ?? '';
    } catch {
      candidate = '';
    }
  }
  const code = clean(candidate);
  return valid(code) ? code : null;
}

export const prettyCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
