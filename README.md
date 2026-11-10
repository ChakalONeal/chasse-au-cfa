# 🔎 Chasse au CFA

La chasse aux papiers du **BDA BACCHUS** — CFA Montsouris × CFA Montrouge.

Des papiers portant un **code** et des **points** sont cachés dans les deux écoles. Les élèves s'inscrivent
(nom, prénom, classe), tapent le code de chaque papier trouvé, cumulent des points et suivent un
**classement commun en direct**. Un code ne peut être utilisé **qu'une seule fois, par un seul élève**.

- Mobile d'abord, très coloré, animé : à chaque code validé, une carte se retourne et révèle le **type de cachette**, les **points** montent en rebondissant, confettis, nouvelle place au classement.
- **Aucune progression perdue** : tout est enregistré côté serveur. Recharger, fermer la page, vider le cache ou changer de téléphone ne fait rien perdre (voir « Appareils »).
- Prévu pour ~100 élèves en même temps (testé avec 150, voir « Tests »).

## Répartition des papiers

40 papiers par école, 80 au total, **2 500 points** en circulation (source unique : [`server/config.js`](server/config.js)).

| Niveau | Papiers / école | Valeurs (quantité) | Points / école |
| --- | --- | --- | --- |
| 🌱 1 — Facile | 14 | 10 (×8) · 20 (×4) · 55 (×2) | 270 |
| 🔥 2 — Intermédiaire | 12 | 15 (×5) · 30 (×4) · 60 (×3) | 375 |
| 💎 3 — Difficile | 14 | 30 (×7) · 45 (×5) · 85 (×2) | 605 |

À imprimer (deux écoles) : **Facile** 10→16, 20→8, 55→4 · **Intermédiaire** 15→10, 30→8, 60→6 · **Difficile** 30→14, 45→10, 85→4 · total **80**.
Le niveau est enregistré avec chaque code (les points seuls ne suffisent pas : 30 pts existe en Intermédiaire *et* en Difficile).

## Démarrer en local

Prérequis : Node.js 22 ou plus.

```bash
npm install
ADMIN_TOKEN=un-secret-long npm start
```

- Application élèves : <http://localhost:3000>
- Espace admin : <http://localhost:3000/admin/> (jeton = `ADMIN_TOKEN`)

Au **premier démarrage**, les 80 codes sont générés au hasard et enregistrés dans la base (`data/chasse.db`).
Ils ne sont **jamais régénérés** ensuite : les papiers imprimés restent valides, même après un redémarrage.

### Variables d'environnement

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ADMIN_TOKEN` | *(aucun)* | Jeton de l'espace admin. **Sans lui, `/admin` est désactivé** (404) et tu ne pourras pas imprimer les papiers. Mets une longue phrase aléatoire. |
| `DATA_DIR` | `./data` | Dossier de la base SQLite. **À monter sur un disque persistant.** |
| `PORT` | `3000` | Port d'écoute. |
| `TRUST_PROXY` | réseaux privés | Quels proxys croire pour `X-Forwarded-*` (`1`, `true`, `false`, ou une liste d'adresses). Le défaut convient aux hébergeurs (Render, Railway, Fly…). |
| `MAX_STREAM_CLIENTS` | `1500` | Plafond de connexions « classement en direct ». |

## Déployer

Un Dockerfile est fourni ([`Dockerfile`](Dockerfile)). Principe valable chez Render, Railway, Fly.io ou sur un VPS :

1. Crée un service web à partir de ce dépôt (Dockerfile détecté automatiquement).
2. **Ajoute un disque persistant** monté sur `/data` (la base y vit : profils, points *et* codes des papiers).
3. Définis `ADMIN_TOKEN` (et laisse `DATA_DIR=/data`, déjà réglé dans l'image).
4. **Une seule instance** : la base est un fichier SQLite, ne pas répliquer le service.
5. Ouvre `https://ton-site/healthz` : tu dois voir `{"ok":true,…}`.

```bash
docker build -t chasse-au-cfa .
docker run -p 3000:3000 -v chasse-data:/data -e ADMIN_TOKEN=un-secret-long chasse-au-cfa
```

> ⚠️ Ne **réinitialise ni ne supprime jamais le volume** pendant la chasse : les papiers imprimés dépendent des codes qu'il contient.
> Si tu changes d'hébergeur, copie `chasse.db` (et ses éventuels fichiers `-wal`/`-shm`, après avoir arrêté le serveur).

## Imprimer les papiers

1. Ouvre `/admin/` → onglet **Imprimer**.
2. **Imprimer / enregistrer en PDF** : 21 papiers par A4, prêts à découper, un saut de page entre les deux écoles. Chaque papier porte son **code**, ses **points** et l'adresse du site.
3. La légende *école · niveau* sous chaque papier t'aide à les placer au bon endroit ; décoche-la pour la masquer.

Ces codes sont les vrais : ne partage pas la page admin.

## Appareils et reconnexion

- À l'inscription, le téléphone reçoit un **jeton d'appareil** secret, gardé **deux fois** : dans le navigateur (`localStorage`) et dans un **cookie** valable un an. Perdre l'un des deux ne déconnecte pas.
- Chaque élève reçoit aussi un **code de secours** personnel (ex. `LION-4821`), affiché juste après l'inscription et dans l'onglet *Moi*.
- **Nouveau téléphone / navigateur vidé** : « J'ai déjà un profil » → nom, prénom, classe + code de secours. Les anciens appareils restent valides.
- Si la réponse d'une inscription se perd (Wi-Fi saturé), le navigateur la rejoue sans créer de doublon.
- Un élève qui a perdu aussi son code de secours : l'admin le retrouve dans **Joueurs**.

## Le jour J

- Garde l'onglet **Admin → Aperçu** ouvert : joueurs, appareils, papiers trouvés, points distribués.
- **Validation erronée** (un élève a saisi le code d'un autre, triche…) : **Papiers → Libérer** retire les points et rend le code utilisable.
- **Profil de test / farces** : **Joueurs → Supprimer** (ses papiers redeviennent disponibles). Les noms sont affichés tels que saisis : surveille le classement.
- **Sauvegarde** : **Joueurs → Exporter les résultats (CSV)** régulièrement, en plus du snapshot du disque.
- Rien à faire au redémarrage : tout est rechargé depuis la base.

### Limites à connaître

- Un code est **à usage unique**, pas « à usage physique » : un élève qui photographie un papier peut le partager, et le premier à le saisir gagne. La répartition de la valeur (quelques gros papiers faciles, d'autres difficiles) limite l'intérêt de tricher ; l'admin peut corriger a posteriori.
- Les nom, prénom et classe sont **visibles de tous** dans le classement public. Informe les élèves, et supprime la base (`chasse.db`) après l'événement.

## Sous le capot

Node 22 · Express 5 · SQLite (`better-sqlite3`, mode WAL, écritures durables) · front sans build (HTML, JS, CSS). Police Bricolage Grotesque auto-hébergée (licence OFL) : aucune requête vers un tiers.

- **Un code = une seule fois** : la table `claims` a une contrainte `UNIQUE(code_id)` et chaque validation s'exécute dans une transaction `BEGIN IMMEDIATE`. Même avec plusieurs processus qui se disputent le même fichier, un seul gagne (testé).
- **Idempotence** : rejouer *son propre* code ne rapporte rien de plus, donc un retry réseau est sans risque.
- **En direct** : Server-Sent Events. Chaque message est un classement **complet** (un message raté ne casse rien), regroupé à 1 message / 0,4 s maximum, avec repli par interrogation toutes les 8 s si le flux tombe.
- **Anti-devinette** : codes de 8 caractères sur 31 symboles (≈ 8,5 × 10¹¹ possibilités) + frein progressif par élève après 8 erreurs. Pas de compteur « par adresse IP » sur les codes ni sur la reconnexion (tout le CFA partage la même adresse : un élève pourrait bloquer les autres). Seules les **créations de profils** sont plafonnées par adresse (600/min), et uniquement les créations réelles, pas les requêtes invalides ni les doublons.
- **Sécurité** : CSP stricte (aucun script ni style en ligne), jetons stockés hachés, comparaisons en temps constant, export CSV protégé contre l'injection de formules.

```
server/   config.js (répartition)  db.js  codes.js  game.js (règles)  realtime.js  ratelimit.js  admin.js  app.js  index.js
public/   index.html  styles.css  js/ (app, api, live, reveal, confetti, views/…)  admin/  fonts/
tests/    tests unitaires + API (node:test)  ·  e2e/ (Chromium)
scripts/  load-test.mjs  screenshots.mjs
```

## Tests

```bash
npm test          # règles du jeu, API, concurrence, temps réel, persistance (57 tests, ~5 s)
npm run test:e2e  # parcours réels dans Chromium (21 tests, ~3 min)
npm run load      # 150 joueurs + 150 flux en direct contre le vrai serveur, ~20 s
npm run verify    # tout ce qui précède
npm run screenshots -- ./captures   # captures d'écran (données fictives)
```

Les tests e2e utilisent le Chromium déjà présent sur la machine (`/opt/pw-browsers/chromium`, ou `CHROMIUM_PATH=/chemin/vers/chrome`).

Le test de charge vérifie notamment : exactement 80 validations réussies pour 80 papiers, somme des points = 2 500, aucune erreur serveur, et les 150 écrans en direct affichent le même résultat final.
