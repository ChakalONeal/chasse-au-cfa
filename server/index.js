import path from 'node:path';
import { assertPrivateLocation, assertNoPublishedSecrets } from './confidentiality.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { PapersError, fingerprint, parseSeed, readPapers, seedCodes } from './papers.js';

const log = (level, data) => console.log(JSON.stringify({ t: new Date().toISOString(), level, ...data }));

const config = loadConfig();

/** Arrêt net avec un message clair : mieux vaut ne pas démarrer que d'ouvrir la chasse avec de faux tickets. */
function fail(msg, extra = {}) {
  log('error', { msg, ...extra });
  process.exit(1);
}

// Tickets imprimés à l'avance : leur liste est vérifiée AVANT d'ouvrir la base.
let imposed = null;
if (config.papersSeed) {
  try {
    imposed = parseSeed(config.papersSeed);
  } catch (err) {
    if (err instanceof PapersError) fail(`PAPERS_SEED invalide : ${err.message}`);
    throw err;
  }
}

const root = path.join(import.meta.dirname, '..');
try {
  assertPrivateLocation(root, config.dataDir);
  assertNoPublishedSecrets(root, imposed ?? []);
} catch (err) {
  fail('Confidentialité : ' + err.message);
}
const db = openDb(config.dbFile);
const seeded = seedCodes(db, { papers: imposed });
const storedPapers = readPapers(db);
const stored = fingerprint(storedPapers);
try {
  assertNoPublishedSecrets(root, storedPapers);
} catch (err) {
  db.close();
  fail('Confidentialité : ' + err.message);
}

if (imposed && fingerprint(imposed) !== stored) {
  fail(
    `Les papiers déjà enregistrés dans la base (empreinte ${stored}) ne sont PAS ceux de PAPERS_SEED (empreinte ${fingerprint(imposed)}) : ` +
      'les tickets imprimés ne fonctionneraient pas. Videz le dossier de données (DATA_DIR) avant l\'ouverture de la chasse, puis redémarrez.',
    { stored, expected: fingerprint(imposed), db: config.dbFile },
  );
}

log('info', {
  msg: seeded.seeded ? (imposed ? 'papiers chargés depuis PAPERS_SEED' : 'papiers créés au hasard') : 'papiers déjà présents',
  papers: seeded.count,
  empreinte: stored,
  db: config.dbFile,
});
if (!config.adminToken) {
  log('warn', { msg: 'ADMIN_TOKEN absent : /admin est désactivé (impossible d’imprimer les papiers).' });
}

const { app, hub, close } = createApp({ db, config, log });
const server = app.listen(config.port, config.host, () => {
  log('info', { msg: 'Chasse au CFA en ligne', port: server.address().port });
});
server.keepAliveTimeout = 65_000; // > timeout des proxys classiques (60 s)
server.headersTimeout = 66_000;

let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log('info', { msg: 'arrêt en cours', signal });
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  close(); // coupe les flux en direct et les limiteurs
  server.close(() => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
    } finally {
      log('info', { msg: 'arrêté proprement' });
      process.exit(0);
    }
  });
  server.closeAllConnections?.();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => log('error', { msg: 'unhandledRejection', err: String(err?.stack ?? err) }));
process.on('uncaughtException', (err) => {
  log('error', { msg: 'uncaughtException', err: String(err?.stack ?? err) });
  shutdown('uncaughtException');
});

export { hub };
