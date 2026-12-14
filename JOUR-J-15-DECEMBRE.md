# Jour J — 15 décembre 2026 à 8h30 (Paris)

## Ce soir
1. Télécharger le dépôt à jour (branche main après fusion) et placer le fichier confidentiel papiers-seed.txt dans le dossier du projet. Empreinte attendue : **C564-B1C2** (80 tickets, 2 500 points). Ne pas commiter le fichier. Ne pas régénérer les tickets.
2. Sur le PC du jour J, lancer VERIFIER-LA-CHASSE. Le contrôle utilise une base temporaire. Aucun échec toléré. Ensuite REPETITION-GENERALE, uniquement avec data-repetition/ : tester un iPhone et un Android, Wi-Fi et 4G depuis chaque CFA ; arrêter avec Ctrl+C.
3. Vérifier que la page relais https://chakaloneal.github.io/chasse-au-cfa/ est accessible sans connexion GitHub. Les QR existants exigent GitHub Pages sur main /docs et un site publiquement accessible. Le dépôt est actuellement privé : ne le rendre public qu'après validation de la confidentialité (historique inclus), sinon configurer Pages si l'abonnement le permet. Ne jamais publier les vrais codes ni la base.
4. Optionnel pour un lancement avec publication automatique du relais : installer GitHub CLI et lancer `gh auth login --web` sur ce PC, puis vérifier `gh auth status`. Les droits de modification du dépôt sont nécessaires. Sans GitHub CLI, modifier docs/adresse.txt à la main.

## Demain, dès 8h00
1. PC branché, horloge synchronisée, veille désactivée, réseau stable.
2. Double-clic LANCER-LA-CHASSE (.command Mac, .bat Windows). Ne pas utiliser REPETITION-GENERALE pour le vrai jeu.
3. Vérifier l'empreinte C564-B1C2, 0 joueur/0 ticket utilisé si aucune inscription préalable, l'heure de lancement et la réponse publique /healthz. Le relais doit pointer vers la même URL. Tester l'accès réel aux deux établissements en 4G et Wi-Fi. Les inscriptions peuvent commencer avant 8h30 ; les points restent bloqués côté serveur.
4. Garder l'affiche générée et son URL directe comme plan B ; les élèves peuvent entrer leur code à la main ou utiliser le scanner de l'appli HTTPS même si le relais GitHub Pages est indisponible.
5. À 8h30, le serveur autorise automatiquement les validations, sans redémarrage ni cron. Ne pas utiliser un vrai ticket de production pour le test avant l'heure. La page affiche un avis d'ouverture.
6. Ne pas fermer le lanceur. Surveiller Admin, exports automatiques et tunnel. Un tunnel gratuit change d'URL en cas de panne ; le lanceur tente de mettre à jour le relais avec GitHub CLI, sinon le faire manuellement. Un réseau local seul ne peut pas desservir les deux CFA.

Pour un hébergement permanent, définir aussi GAME_OPENS_AT=2026-12-15T08:30:00+01:00, PAPERS_SEED, ADMIN_TOKEN et un disque persistant (une seule instance). GitHub Actions teste le projet, n'héberge pas le jeu. Aucun test CI n'utilise le vrai lot.
