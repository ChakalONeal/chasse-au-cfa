# 🔎 Chasse au CFA

La chasse aux papiers du **BDA BACCHUS** — CFA Montsouris × CFA Montrouge.

Des papiers portant un **code** et des **points** sont cachés dans les deux écoles. Les élèves s'inscrivent
(nom, prénom, classe), tapent le code de chaque papier trouvé, cumulent des points et suivent un
**classement commun en direct**. Un code ne peut être utilisé **qu'une seule fois, par un seul élève**.

- **QR code sur chaque ticket** : on le prend en photo (ou on le scanne avec le bouton *Scanner* de l'appli) et le ticket est validé tout seul. Déjà pris par quelqu'un d'autre ? Grand écran « Trop tard ! » (sans dire qui l'a). Voir « QR codes des tickets ».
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

## ✅ Être sûr que tout marche le jour J

**[`REPETITION-GENERALE.md`](REPETITION-GENERALE.md)** : la checklist J-7 / J-1 / jour J, et deux outils en double-clic :

- **`VERIFIER-LA-CHASSE`** : test automatique de bout en bout avec les **vrais tickets** (codes, points et QR codes des feuilles imprimées,
  vraie base, parcours d'un élève dans Chrome/Edge, 100 élèves qui se disputent les 80 codes, redémarrage, page relais, Cloudflare),
  dans un dossier temporaire : les vraies données ne sont jamais touchées. Bilan ✔ / ⚠ / ✗ et rapport `verification-<date>.txt`.
- **`REPETITION-GENERALE`** : la chasse avec les **vrais codes**, pour scanner les tickets imprimés avec de vrais téléphones,
  dans `data-repetition/` (la vraie chasse `data/` n'est jamais touchée).

## Lancer la chasse sur son PC (gratuit, sans hébergeur)

1. **Une fois** : installez [Node.js](https://nodejs.org) (version LTS), téléchargez ce projet (bouton *Code → Download ZIP* sur GitHub) et dézippez-le.
2. Copiez **`papiers-seed.txt`** (la liste des codes imprimés, voir « Générer les tickets à l'avance ») dans le dossier du projet.
3. **GO** : double-cliquez sur **`LANCER-LA-CHASSE`** (`.bat` sous Windows, `.command` sur Mac ; sur Mac, la première fois : clic droit → *Ouvrir*).

Le lanceur fait tout : installation au premier lancement, serveur avec les codes des tickets (vérification de l'empreinte), tunnel public gratuit Cloudflare (sans compte), **adresse + QR code** pour les élèves, **affiche à imprimer**, ouverture de l'espace organisateur, PC empêché de se mettre en veille, sauvegarde des résultats toutes les 5 minutes et à l'arrêt (`data/sauvegardes/`). **Ctrl+C** arrête proprement ; relancer reprend là où on en était.

**`TESTER-LA-CHASSE`** fait la même chose avec des codes au hasard et des données séparées (`data-test/`) : pour essayer sans abîmer les vrais tickets.

Limites du tunnel gratuit (documentation Cloudflare « Quick Tunnels ») : pas de flux SSE (l'appli passe automatiquement en mise à jour toutes les 4 s), 200 requêtes simultanées au maximum, aucune garantie de disponibilité, et **une nouvelle adresse à chaque relance du lanceur** : les élèves devront alors rouvrir le nouveau lien et retrouver leur profil avec leur code de secours (leurs points sont intacts). Le PC doit rester allumé, branché et connecté pendant toute la chasse.

Si Cloudflare refuse le tunnel (erreur 429, réseau de l'école qui bloque, coupure), le lanceur réessaie 4 fois en vérifiant à chaque fois que l'adresse répond vraiment depuis Internet : une adresse morte n'est jamais annoncée. Après 4 échecs, la chasse passe **automatiquement sur le réseau local** (le serveur redémarre pour accepter les téléphones du même Wi-Fi) et l'affiche est refaite avec l'adresse locale. La raison exacte est affichée et notée dans `data/tunnel.log`. Même chose si le tunnel tombe en pleine chasse et ne peut pas être rouvert. **Le jour J, lancez la chasse 30 minutes avant** pour voir quelle adresse est utilisée avant d'imprimer l'affiche.

Option : `--sans-tunnel` (réseau local seulement), `--port`, `--data`, `--seed`.

## Démarrer en local (développement)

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
| `PAPERS_SEED` | *(aucune)* | Les codes des tickets **imprimés à l'avance** (voir « Générer les tickets à l'avance »). Sans elle, les 80 codes sont tirés au hasard au premier démarrage. |
| `LIVE_MODE` | `stream` | `poll` : pas de flux continu, les navigateurs relisent le classement toutes les 4 s (derrière un tunnel sans SSE). |
| `HOST` | `0.0.0.0` | Adresse d'écoute (`127.0.0.1` : seulement ce PC, derrière un tunnel). |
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

## Générer les tickets à l'avance

Pour imprimer et préparer les tickets **avant** que le site soit en ligne :

```bash
node scripts/generate-papers.mjs --out ./papiers --url adresse-du-site.fr   # --url est facultatif
```

Le dossier `papiers/` contient :

| Fichier | Rôle |
| --- | --- |
| `apercu-designs.pdf` | Les **5 designs** côte à côte (codes fictifs) pour choisir. |
| `tickets-<design>-avec-legende.pdf` | 80 tickets, 21 par A4 (4 feuilles), avec « école · niveau » sur chacun : pratique pour trier et cacher. |
| `tickets-<design>-sans-legende.pdf` | Les mêmes sans la légende : les élèves ne voient pas le niveau sur le papier. |
| `liste-maitre.csv` | Les 80 papiers (code, école, niveau, points) + une colonne `emplacement` à remplir. |
| `papiers-seed.txt` | **Une ligne** à coller dans la variable `PAPERS_SEED` de l'hébergeur. |

Cinq designs, **tous avec les mêmes codes** (n'en imprimez qu'un) : `classique` (noir et blanc, économe en encre), `sticker` (couleurs de l'appli),
`tresor` (carte au trésor, parchemin et sceau de cire), `ticket-or` (billet doré avec talon),
`cadeau` (paquet cadeau avec nœud et ruban, **une couleur par nombre de points** : 10 vert menthe, 15 bleu ciel, 20 vert pomme, 30 orange, 45 rose, 55 violet, 60 rouge, 85 or). Même format partout (63 × 38 mm, 21 par A4).
Aucun design ne colore les tickets selon le niveau (le design `cadeau` colore selon les points, déjà imprimés sur le ticket). `--design sticker` (ou `--design sticker,tresor`) ne produit que ceux-là. **`--format a3`** : feuilles A3, tickets agrandis ×1,41 (89 × 54 mm, QR ≈ 29 mm), fichiers `…-a3.pdf`.

**Pour que le site utilise exactement ces codes :**

1. Dans les réglages de l'hébergeur, créez la variable `PAPERS_SEED` avec le contenu de `papiers-seed.txt`, **avant le premier démarrage**.
2. Démarrez le site, ouvrez l'espace organisateur → **Aperçu** : l'**empreinte** (ex. `8F18-8288`) doit être **identique à celle imprimée** en haut de chaque série de tickets. Si elle est différente, les tickets ne correspondent pas aux codes du site.

Garde-fous : si la base contient déjà d'autres codes que `PAPERS_SEED` (par exemple un test fait avec des codes au hasard), **le serveur refuse de démarrer** et affiche les deux empreintes ; videz le dossier de données (`DATA_DIR`) puis redémarrez. Une `PAPERS_SEED` invalide (79 papiers, doublon, mauvaise répartition…) est refusée de la même façon, avec la raison.

Pour refaire les feuilles avec une autre adresse **sans changer les codes** : `--seed papiers/papiers-seed.txt --url nouvelle-adresse.fr`.

> ⚠️ Ces fichiers contiennent les **vrais codes** : ne les commitez pas (le dossier est ignoré par git), ne les envoyez pas à n'importe qui.

## QR codes des tickets

Chaque ticket porte un QR code qui contient `https://chakaloneal.github.io/chasse-au-cfa/?c=CODE`.

- **Pris en photo** avec l'appareil photo du téléphone : la **page relais** (dossier [`docs/`](docs/) de ce dépôt, publié par GitHub Pages : adresse fixe) lit l'adresse
  du jour dans son fichier `adresse.txt` et ouvre la chasse avec le code. Élève inscrit : le ticket est validé tout de suite.
  Pas encore inscrit : il s'inscrit (le ticket est rappelé en haut du formulaire), puis le ticket est validé juste après.
- **Scanné dans l'appli** (bouton *Scanner le QR code*) : la caméra s'ouvre dans la page, rien à configurer, fonctionne
  quelle que soit l'adresse du jour. Il faut une adresse `https` (le tunnel ; pas le repli « réseau local » en `http`).
- **Déjà validé par un autre** : écran « Trop tard ! » avec le tampon « DÉJÀ PRIS » et depuis quand, sans dire par qui.

Pourquoi une page relais : l'adresse du site (`xxx.trycloudflare.com`) change à **chaque lancement**, un QR imprimé ne
peut donc pas la contenir. **Mise en place une seule fois** et **mise à jour le jour J** : voir [`docs/LISEZMOI.md`](docs/LISEZMOI.md).
Le lanceur affiche l'adresse à coller dans `docs/adresse.txt` (avec le lien direct) et vérifie toutes les 30 s que la page relais pointe au bon endroit.

> ⚠️ Le compte `ChakalONeal` et le dépôt `chasse-au-cfa` sont imprimés dans les QR codes : ne pas les renommer, ni repasser le dépôt en privé, avant la fin de la chasse.
> Tickets sans QR code : `--sans-qr`. Autre page relais : `--qr-base https://…/` (et `RELAY` dans `server/config.js`).

## Appareils et reconnexion

- À l'inscription, le téléphone reçoit un **jeton d'appareil** secret, gardé **deux fois** : dans le navigateur (`localStorage`) et dans un **cookie** valable un an. Perdre l'un des deux ne déconnecte pas.
- Chaque élève reçoit aussi un **code de secours** personnel (ex. `LION-4821`), affiché juste après l'inscription et dans l'onglet *Moi*.
- **Nouveau téléphone / navigateur vidé** : « J'ai déjà un profil » → nom, prénom, classe + code de secours. Les anciens appareils restent valides.
- Si la réponse d'une inscription se perd (Wi-Fi saturé), le navigateur la rejoue sans créer de doublon.
- Un élève qui a perdu aussi son code de secours : l'admin le retrouve dans **Joueurs**.

## Le jour J

- Au lancement, mets à jour la **page relais des QR codes** si le lanceur le demande (« QR CODES DES TICKETS — À FAIRE MAINTENANT », 1 minute, voir [`docs/LISEZMOI.md`](docs/LISEZMOI.md)).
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
npm test          # règles du jeu, API, concurrence, temps réel, persistance, tickets, vérificateur (86 tests, ~10 s)
npm run test:e2e  # parcours réels dans Chromium, dont QR codes et scanner caméra (26 tests, ~4 min)
npm run verifier  # = VERIFIER-LA-CHASSE : la vérification du jour J avec les vrais tickets
npm run load      # 150 joueurs + 150 flux en direct contre le vrai serveur, ~20 s
npm run verify    # tout ce qui précède
npm run screenshots -- ./captures   # captures d'écran (données fictives)
```

Les tests e2e utilisent le Chromium déjà présent sur la machine (`/opt/pw-browsers/chromium`, ou `CHROMIUM_PATH=/chemin/vers/chrome`).

Le test de charge vérifie notamment : exactement 80 validations réussies pour 80 papiers, somme des points = 2 500, aucune erreur serveur, et les 150 écrans en direct affichent le même résultat final.
