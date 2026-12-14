# ✅ Être sûr que tout marche le jour J

Trois outils, à lancer **sur le PC qui fera tourner la chasse** (double-clic, `.bat` sous Windows, `.command` sur Mac) :

| Outil | Ce qu'il fait | Touche aux vraies données ? |
| --- | --- | --- |
| **`VERIFIER-LA-CHASSE`** | Test automatique de bout en bout avec **tes vrais tickets** : feuilles de tickets (codes, points, QR codes), vraie base, parcours d'un élève dans Chrome/Edge (QR → inscription → validation, « Trop tard ! », scanner), 100 élèves qui se disputent les 80 codes, redémarrage du serveur, page relais en ligne, Cloudflare joignable. ~1 minute. Résultat : ✔ / ⚠ / ✗ + un rapport `verification-<date>.txt`. | **Non** (dossier temporaire effacé à la fin) |
| **`REPETITION-GENERALE`** | La vraie chasse, avec les **vrais codes**, pour scanner les **tickets imprimés** avec de **vrais téléphones**. Données dans `data-repetition/`. | **Non** (`data/` n'est jamais touché) |
| `TESTER-LA-CHASSE` | Une chasse avec des codes au hasard (démo). | Non (`data-test/`) |

> Ce que l'automatique ne peut pas vérifier — l'imprimante, l'appareil photo des téléphones, le Wi-Fi de l'école —
> c'est la répétition générale ci-dessous, à faire **sur place**.

---

## J-7 — dès que les tickets sont imprimés

**1. Vérification automatique**

- [ ] Double-clic sur **`VERIFIER-LA-CHASSE`** → le bilan doit dire **« TOUT EST PRÊT »** ou n'avoir que des ⚠ compris.
  Un seul ✗ = à corriger avant de continuer (la ligne dit quoi faire).

**2. Une page d'essai à l'imprimante**

- [ ] Imprimer **une seule page** de `tickets-cadeau-sans-legende-a3.pdf` (A3) à **100 %** (pas « ajuster à la page »), en couleur,
  « graphiques d'arrière-plan » cochés.
- [ ] Mesurer un ticket : **89 × 54 mm** en A3 (63 × 38 mm en A4). Les couleurs sont là, le QR code est net (pas baveux, pas grisé).
- [ ] Prendre ce ticket en photo avec un téléphone : un lien `chakaloneal.github.io/chasse-au-cfa/?c=…` s'affiche.

**3. Répétition générale — à l'école, avec le PC et le réseau du jour J**

- [ ] Double-clic sur **`REPETITION-GENERALE`**. Il affiche l'empreinte **C564-B1C2 ✔**.
- [ ] Il demande de mettre à jour la page relais : ouvrir son lien, coller l'adresse, *Commit changes*.
  Attendre la ligne verte « la page relais pointe bien ici ✔ » (1 à 2 minutes).
- [ ] **iPhone** : appareil photo → QR d'un ticket → toucher le lien → s'inscrire → **le ticket est validé tout seul** (carte qui se retourne, points).
- [ ] **Android** : pareil (appareil photo ou Google Lens).
- [ ] Le **même ticket** sur un 2ᵉ téléphone → écran **« Trop tard ! »**.
- [ ] Bouton **« Scanner le QR code »** dans l'appli, sur les deux téléphones → autoriser la caméra → un autre ticket est validé.
- [ ] Taper un code **à la main** → validé.
- [ ] Le classement bouge **sans recharger** sur un 3ᵉ écran (l'onglet Classement, ou le vidéoprojecteur).
- [ ] Tester sur le **Wi-Fi de l'école** ET en **4G**.
- [ ] Espace organisateur (le lien affiché par le lanceur) : **Papiers → Libérer** un ticket testé → il redevient valable.
- [ ] **Ctrl+C** dans la fenêtre du lanceur, puis relancer `REPETITION-GENERALE` → les points sont toujours là.
  (Le lanceur donne une nouvelle adresse : refaire la mise à jour de la page relais, les élèves rouvrent le lien.)
- [ ] Noter tout ce qui coince, et le corriger avant J-1.

Les tickets utilisés pendant la répétition restent valables pour le jour J : la vraie chasse démarre de zéro.

---

## J-1

- [ ] **`VERIFIER-LA-CHASSE`** à nouveau → **0 ✗**. La section « 3. La vraie base » doit dire « prête »
  (si elle signale des joueurs ou d'autres codes : renommer le dossier `data/` en `data-ancien/`).
- [ ] PC : chargeur, mises à jour Windows reportées, mise en veille… (le lanceur bloque la veille tant qu'il tourne).
- [ ] `papiers-seed.txt` est dans le dossier de l'appli (+ une copie sur une clé USB).
- [ ] Les tickets sont cachés ; leurs emplacements notés dans `liste-maitre.csv`.

## Jour J — 30 minutes avant

- [ ] Double-clic sur **`LANCER-LA-CHASSE`** → empreinte **C564-B1C2 ✔ identique aux tickets imprimés**.
- [ ] Mettre à jour la page relais avec l'adresse affichée → attendre **« la page relais pointe bien ici ✔ »**.
- [ ] Imprimer / afficher l'**affiche** (elle s'ouvre toute seule).
- [ ] Contrôle final avec **un vrai ticket** : le scanner avec ton téléphone (validation OK), puis espace organisateur →
  **Joueurs → Supprimer** ton profil : le ticket redevient libre et tes points disparaissent.

## Pendant la chasse : si ça coince

| Symptôme | Que faire |
| --- | --- |
| Le QR mène à « La chasse n'est pas encore ouverte » | La page relais n'a pas l'adresse du jour : la coller (lien donné par le lanceur). |
| Le QR mène à « Le site ne répond pas » | Le lanceur a changé d'adresse (tunnel coupé) : mettre à jour la page relais. En attendant : bouton **Scanner** de l'appli, ou saisie du code. |
| Plus de tunnel du tout | Le lanceur passe seul sur le **réseau local** : les élèves doivent être sur le Wi-Fi de l'école. Le bouton Scanner ne marche pas en réseau local (`http`) : photo du QR (si la page relais est à jour) ou saisie du code. |
| Un élève a changé de téléphone | « J'ai déjà un profil » + son code de secours (onglet *Moi*), ou l'organisateur le retrouve dans **Joueurs**. |
| Un ticket validé par erreur | Espace organisateur → **Papiers → Libérer**. |
