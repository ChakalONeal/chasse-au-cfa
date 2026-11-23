/*
 * Classement en direct.
 *  - Mode « stream » (par défaut) : flux SSE (/api/stream), un instantané COMPLET à chaque changement ;
 *    si le flux tombe, EventSource se reconnecte seul et on relit /api/leaderboard toutes les 8 s en attendant.
 *  - Mode « poll » (annoncé par le serveur via l'en-tête X-Live-Mode) : pas de flux, on relit le classement
 *    toutes les 4 s. Utilisé derrière un tunnel qui ne supporte pas le SSE.
 *  - Au retour sur l'onglet / retour du réseau : re-synchronisation immédiate.
 *  - Les instantanés portent une version `v` croissante : un message en retard est ignoré.
 */

const FALLBACK_POLL_MS = 8000;
const POLL_MODE_MS = 4000;

export function startLive({ onSnapshot, onStatus }) {
  let source = null;
  let pollTimer = null;
  let pollEvery = 0;
  let reconnectTimer = null;
  let lastVersion = 0;
  let status = '';
  let stopped = false;
  let pollMode = false;

  const setStatus = (next) => {
    if (next !== status) {
      status = next;
      onStatus(next);
    }
  };

  function accept(snapshot) {
    if (!snapshot || typeof snapshot.v !== 'number' || snapshot.v <= lastVersion) return;
    lastVersion = snapshot.v;
    onSnapshot(snapshot);
  }

  function enterPollMode() {
    if (pollMode) return;
    pollMode = true;
    clearTimeout(reconnectTimer);
    source?.close();
    source = null;
    startPolling(POLL_MODE_MS);
  }

  async function poll() {
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      if (res.headers.get('X-Live-Mode') === 'poll') enterPollMode();
      accept(await res.json());
      if (pollMode) setStatus('live');
      else if (!source || source.readyState !== EventSource.OPEN) setStatus('retry');
    } catch {
      setStatus(navigator.onLine === false ? 'offline' : 'retry');
    }
  }

  function startPolling(every = FALLBACK_POLL_MS) {
    if (pollTimer && pollEvery === every) return;
    clearInterval(pollTimer);
    pollEvery = every;
    pollTimer = setInterval(poll, every);
  }
  function stopPolling() {
    if (pollMode) return; // en mode « poll », l'interrogation EST le direct
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function connect() {
    if (stopped || pollMode) return;
    if (typeof EventSource === 'undefined') {
      startPolling();
      return;
    }
    clearTimeout(reconnectTimer);
    source?.close();
    source = new EventSource('/api/stream');
    source.addEventListener('snapshot', (event) => {
      try {
        accept(JSON.parse(event.data));
      } catch {
        /* message illisible : le suivant corrigera */
      }
      setStatus('live');
      stopPolling();
    });
    source.onopen = () => {
      setStatus('live');
      stopPolling();
    };
    source.onerror = () => {
      if (pollMode) return;
      setStatus(navigator.onLine === false ? 'offline' : 'retry');
      startPolling();
      // EventSource réessaie seul, sauf si le serveur a refusé la connexion (état CLOSED) : on relance nous-mêmes.
      if (source.readyState === EventSource.CLOSED) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, 4000);
      }
    };
  }

  const resync = () => {
    if (document.visibilityState === 'hidden') return;
    poll();
    if (!pollMode && (!source || source.readyState === EventSource.CLOSED)) connect();
  };
  document.addEventListener('visibilitychange', resync);
  window.addEventListener('online', resync);
  window.addEventListener('offline', () => setStatus('offline'));
  window.addEventListener('pageshow', (event) => event.persisted && resync()); // retour depuis le cache avant/arrière

  poll(); // apprend le mode du serveur dès la première réponse
  connect();

  return {
    /** Force une relecture (après une action de l'utilisateur, par exemple). */
    refresh: poll,
    stop() {
      stopped = true;
      source?.close();
      clearInterval(pollTimer);
      clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('online', resync);
    },
  };
}
