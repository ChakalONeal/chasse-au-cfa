/*
 * Classement en direct.
 *  - Flux SSE (/api/stream) : un instantané COMPLET à chaque changement.
 *  - Si le flux tombe : EventSource se reconnecte seul ; en attendant on interroge
 *    /api/leaderboard toutes les 8 s, pour que l'écran reste vivant.
 *  - Au retour sur l'onglet / retour du réseau : re-synchronisation immédiate.
 *  - Les instantanés portent une version `v` croissante : un message en retard
 *    (ex. réponse de polling arrivée après un message du flux) est ignoré.
 */

const POLL_MS = 8000;

export function startLive({ onSnapshot, onStatus }) {
  let source = null;
  let pollTimer = null;
  let reconnectTimer = null;
  let lastVersion = 0;
  let status = '';
  let stopped = false;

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

  async function poll() {
    try {
      const res = await fetch('/api/leaderboard', { cache: 'no-store' });
      if (res.ok) {
        accept(await res.json());
        if (!source || source.readyState !== EventSource.OPEN) setStatus('retry');
      }
    } catch {
      setStatus(navigator.onLine === false ? 'offline' : 'retry');
    }
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(poll, POLL_MS);
  }
  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function connect() {
    if (stopped || typeof EventSource === 'undefined') {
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
    if (!source || source.readyState === EventSource.CLOSED) connect();
  };
  document.addEventListener('visibilitychange', resync);
  window.addEventListener('online', resync);
  window.addEventListener('offline', () => setStatus('offline'));
  window.addEventListener('pageshow', (event) => event.persisted && resync()); // retour depuis le cache avant/arrière

  connect();
  poll();

  return {
    /** Force une relecture (après une action de l'utilisateur, par exemple). */
    refresh: poll,
    stop() {
      stopped = true;
      source?.close();
      stopPolling();
      clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('online', resync);
    },
  };
}
