/**
 * Diffusion en direct (Server-Sent Events).
 *
 * - Chaque message est un instantané COMPLET du classement : idempotent, un
 *   client qui rate un message se remet à jour au suivant.
 * - Les changements rapprochés sont regroupés (≤ 1 instantané / minIntervalMs)
 *   et le JSON n'est sérialisé qu'une seule fois pour tous les clients.
 * - Un client trop lent (tampon d'écriture qui gonfle) est déconnecté : il se
 *   reconnectera tout seul sans pénaliser les autres.
 */
export function createHub({
  getSnapshot,
  minIntervalMs = 400,
  heartbeatMs = 15_000,
  maxClients = 1500,
  maxBufferedBytes = 512 * 1024,
  now = Date.now,
} = {}) {
  const clients = new Set();
  let lastFlush = 0;
  let timer = null;
  let pending = false;
  let closed = false;

  const sse = (json) => `event: snapshot\ndata: ${json}\n\n`;

  function send(res, chunk) {
    if (res.writableLength > maxBufferedBytes) {
      drop(res);
      return;
    }
    res.write(chunk);
  }

  function drop(res) {
    clients.delete(res);
    try {
      res.end();
    } catch {
      /* déjà fermé */
    }
  }

  function flush() {
    timer = null;
    pending = false;
    lastFlush = now();
    if (clients.size === 0) return;
    const chunk = sse(getSnapshot().json);
    for (const res of [...clients]) send(res, chunk);
  }

  /** À appeler à chaque changement du classement. */
  function publish() {
    if (closed || pending) return;
    pending = true;
    const wait = Math.max(0, lastFlush + minIntervalMs - now());
    timer = setTimeout(flush, wait);
  }

  function addClient(req, res) {
    if (closed || clients.size >= maxClients) {
      res.status(503).json({ error: 'busy', message: 'Trop de connexions en direct, réessaie dans un instant.' });
      return false;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 3000\n\n${sse(getSnapshot().json)}`);
    clients.add(res);
    // ⚠️ `res` et non `req` : depuis Node 16, `req` émet « close » dès que la requête est lue
    // (donc tout de suite pour un GET), pas quand le client se déconnecte.
    const cleanup = () => clients.delete(res);
    res.on('close', cleanup);
    res.on('error', cleanup);
    return true;
  }

  const heartbeat = setInterval(() => {
    for (const res of [...clients]) send(res, ': ping\n\n');
  }, heartbeatMs);
  heartbeat.unref();

  function close() {
    closed = true;
    clearInterval(heartbeat);
    if (timer) clearTimeout(timer);
    for (const res of [...clients]) drop(res);
  }

  return { addClient, publish, close, get size() { return clients.size; } };
}
