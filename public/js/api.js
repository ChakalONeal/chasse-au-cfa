import { sleep } from './dom.js';

/*
 * Tout ce qui compte est côté serveur. Ici on ne garde que :
 *  - le jeton de CET appareil (localStorage — le serveur pose aussi un cookie en double filet) ;
 *  - l'identité saisie (pour pré-remplir si l'appareil est un jour « oublié ») ;
 *  - un nonce d'inscription (rend l'inscription rejouable si la réponse se perd).
 * Chaque accès au stockage est protégé : mode privé, quota, stockage bloqué…
 */

const KEYS = { token: 'cfa.token', identity: 'cfa.identity', nonce: 'cfa.nonce', pendingLogout: 'cfa.pendingLogout' };

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible : le cookie prend le relais */
  }
}

export const session = {
  get token() {
    return read(KEYS.token);
  },
  set token(value) {
    write(KEYS.token, value);
  },
  get identity() {
    try {
      return JSON.parse(read(KEYS.identity) ?? 'null');
    } catch {
      return null;
    }
  },
  set identity(value) {
    write(KEYS.identity, value ? JSON.stringify(value) : null);
  },
  /** Nonce d'inscription : créé une fois, gardé jusqu'au succès. */
  get nonce() {
    let n = read(KEYS.nonce);
    if (!n || n.length < 16) {
      const bytes = new Uint8Array(18);
      crypto.getRandomValues(bytes);
      n = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, 'x');
      write(KEYS.nonce, n);
    }
    return n;
  },
  clearNonce() {
    write(KEYS.nonce, null);
  },
  forgetDevice() {
    write(KEYS.token, null);
  },
  /**
   * Déconnexion demandée mais pas encore confirmée par le serveur (réseau coupé). Le cookie HttpOnly ne peut pas
   * être effacé par JavaScript : sans ce drapeau, il reconnecterait en silence le profil que l'élève vient de quitter.
   */
  get pendingLogout() {
    return read(KEYS.pendingLogout) === '1';
  },
  set pendingLogout(value) {
    write(KEYS.pendingLogout, value ? '1' : null);
  },
};

export class ApiError extends Error {
  constructor({ status = 0, code = 'error', message, retryAfterMs = 0, network = false, data = null }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.network = network;
    this.data = data;
  }
}

const backoff = (attempt) => Math.min(400 * 2 ** (attempt - 1), 3000) + Math.random() * 250;

/**
 * Appel JSON. `retries` = nombre de nouvelles tentatives sur erreur réseau / 5xx.
 * À n'activer que sur des appels rejouables sans risque : lecture, validation de code
 * (idempotente côté serveur) et inscription (idempotente grâce au nonce).
 */
export async function api(path, { method = 'GET', body, retries = method === 'GET' ? 2 : 0, timeoutMs = 10_000 } = {}) {
  let attempt = 0;
  for (;;) {
    attempt += 1;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      const token = session.token;
      if (token) headers.authorization = `Bearer ${token}`;
      const res = await fetch(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (res.ok) return Object.assign(data ?? {}, { _attempts: attempt });
      const err = new ApiError({
        status: res.status,
        code: data?.error ?? 'error',
        message: data?.message ?? 'Oups, une erreur est survenue.',
        retryAfterMs: data?.retryAfterMs ?? (Number(res.headers.get('retry-after')) || 0) * 1000,
        data,
      });
      if (res.status >= 500 && attempt <= retries) {
        await sleep(backoff(attempt));
        continue;
      }
      throw err;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (attempt <= retries) {
        await sleep(backoff(attempt));
        continue;
      }
      throw new ApiError({
        network: true,
        code: 'network',
        message: 'Pas de connexion pour le moment. Ta progression est en sécurité : réessaie dans un instant.',
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
