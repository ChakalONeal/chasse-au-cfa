// Worker de test : un « élève » qui tente de valider un code, dans un thread à part,
// avec sa propre connexion SQLite au même fichier (comme deux processus distincts).
import { parentPort, workerData } from 'node:worker_threads';
import { openDb } from '../server/db.js';
import { createGame } from '../server/game.js';

const { file, code, index, total, barrier } = workerData;
const db = openDb(file);
const game = createGame(db);
const { profile } = game.register({ prenom: `Worker${String.fromCharCode(97 + index)}`, nom: 'Race', classe: `W${index}` }, 'worker');

// barrière : tout le monde part en même temps
const flag = new Int32Array(barrier);
Atomics.add(flag, 0, 1);
while (Atomics.load(flag, 0) < total) {
  /* attente active volontaire */
}

let outcome;
try {
  game.claim(profile.player.id, code);
  outcome = 'won';
} catch (err) {
  outcome = err.code ?? String(err);
}
db.close();
parentPort.postMessage(outcome);
