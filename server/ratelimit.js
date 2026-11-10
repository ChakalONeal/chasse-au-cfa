/**
 * Limiteurs en mémoire. Volontairement simples : un seul processus, ~100 joueurs.
 *
 * ⚠️ Pas de limite « par IP » sur les routes élèves : au CFA tout le monde partage
 * la même IP (Wi-Fi de l'école). On limite par appareil / par profil.
 */

/** Fenêtre fixe : au plus `max` appels par `windowMs` pour une clé donnée. */
export function createWindowLimiter({ windowMs, max, now = Date.now }) {
  const buckets = new Map();
  const sweep = setInterval(() => {
    const t = now();
    for (const [key, b] of buckets) if (b.resetAt <= t) buckets.delete(key);
  }, Math.max(windowMs, 10_000));
  sweep.unref();

  return {
    /** Regarde sans compter : { ok, retryAfterMs }. */
    peek(key) {
      const t = now();
      const b = buckets.get(key);
      if (!b || b.resetAt <= t || b.count < max) return { ok: true, retryAfterMs: 0 };
      return { ok: false, retryAfterMs: b.resetAt - t };
    },
    /** Renvoie { ok, retryAfterMs } et compte l'appel. */
    hit(key) {
      const t = now();
      let b = buckets.get(key);
      if (!b || b.resetAt <= t) {
        b = { count: 0, resetAt: t + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      return b.count > max ? { ok: false, retryAfterMs: b.resetAt - t } : { ok: true, retryAfterMs: 0 };
    },
    reset(key) {
      buckets.delete(key);
    },
    stop() {
      clearInterval(sweep);
    },
  };
}

/**
 * Frein sur les mauvais codes : `free` essais ratés tolérés (fautes de frappe),
 * puis blocage de plus en plus long (baseMs, 2×, 4×… plafonné à maxMs).
 * Un code valide remet le compteur à zéro. Le compteur s'efface seul après resetMs.
 */
export function createFailureGate({ free = 8, baseMs = 5_000, maxMs = 60_000, resetMs = 10 * 60_000, now = Date.now } = {}) {
  const state = new Map();
  const sweep = setInterval(() => {
    const t = now();
    for (const [key, s] of state) if (t - s.lastFailAt > resetMs && s.blockedUntil <= t) state.delete(key);
  }, 60_000);
  sweep.unref();

  return {
    /** { ok:true } ou { ok:false, retryAfterMs } */
    check(key) {
      const s = state.get(key);
      const t = now();
      if (s && s.blockedUntil > t) return { ok: false, retryAfterMs: s.blockedUntil - t };
      return { ok: true, retryAfterMs: 0 };
    },
    fail(key) {
      const t = now();
      let s = state.get(key);
      if (!s || t - s.lastFailAt > resetMs) s = { fails: 0, blockedUntil: 0, lastFailAt: t };
      s.fails += 1;
      s.lastFailAt = t;
      if (s.fails > free) {
        const step = Math.min(s.fails - free - 1, 10);
        s.blockedUntil = t + Math.min(baseMs * 2 ** step, maxMs);
      }
      state.set(key, s);
    },
    success(key) {
      state.delete(key);
    },
    stop() {
      clearInterval(sweep);
    },
  };
}
