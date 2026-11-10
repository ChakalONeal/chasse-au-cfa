import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Migrations versionnées par PRAGMA user_version.
 * Règle : on ajoute à la fin, on ne modifie jamais une migration déjà jouée.
 */
const MIGRATIONS = [
  /* v1 — schéma initial */
  `
  CREATE TABLE players (
    id            INTEGER PRIMARY KEY,
    identity_key  TEXT    NOT NULL UNIQUE,
    nom           TEXT    NOT NULL,
    prenom        TEXT    NOT NULL,
    classe        TEXT    NOT NULL,
    recovery_code TEXT    NOT NULL,
    reg_nonce_hash TEXT,            -- rend l'inscription idempotente si la réponse se perd
    points        INTEGER NOT NULL DEFAULT 0,
    found         INTEGER NOT NULL DEFAULT 0,
    reached_at    INTEGER NOT NULL,
    created_at    INTEGER NOT NULL
  );

  CREATE TABLE devices (
    id           INTEGER PRIMARY KEY,
    player_id    INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    token_hash   TEXT    NOT NULL UNIQUE,
    user_agent   TEXT,
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX devices_player ON devices(player_id);

  CREATE TABLE codes (
    id     INTEGER PRIMARY KEY,
    code   TEXT    NOT NULL UNIQUE,
    school TEXT    NOT NULL,
    level  TEXT    NOT NULL,
    points INTEGER NOT NULL
  );

  -- Un code ne peut apparaître qu'UNE fois ici : c'est le verrou « usage unique ».
  CREATE TABLE claims (
    id         INTEGER PRIMARY KEY,
    code_id    INTEGER NOT NULL UNIQUE REFERENCES codes(id),
    player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    points     INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX claims_player ON claims(player_id);
  CREATE INDEX players_ranking ON players(points DESC, reached_at ASC, id ASC);
  `,

  /* v2 — les identifiants de trouvailles ne sont plus jamais réutilisés.
     Sans AUTOINCREMENT, libérer la dernière trouvaille puis la revalider redonnait le même id :
     le fil en direct (qui s'en sert comme curseur) n'affichait pas le changement.
     `claims` n'est référencée par aucune autre table : on peut la recréer sans effet de bord
     (ne JAMAIS faire ça pour `players` : foreign_keys=ON supprimerait en cascade appareils et trouvailles). */
  `
  CREATE TABLE claims_v2 (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    code_id    INTEGER NOT NULL UNIQUE REFERENCES codes(id),
    player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    points     INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  INSERT INTO claims_v2 (id, code_id, player_id, points, created_at)
    SELECT id, code_id, player_id, points, created_at FROM claims;
  DROP TABLE claims;
  ALTER TABLE claims_v2 RENAME TO claims;
  CREATE INDEX claims_player ON claims(player_id);
  `,
];

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL'); // une validation confirmée ne se perd jamais, même si la machine saute
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

export function migrate(db) {
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    const apply = db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    });
    apply.immediate();
  }
  return db.pragma('user_version', { simple: true });
}
