# Confidentialité des tickets

Le dépôt et les ressources du navigateur peuvent être publics. Les codes imprimés restent uniquement dans le fichier local **papiers-seed.txt**, transmis au processus serveur via PAPERS_SEED, et dans la base SQLite locale. Ne jamais copier ces fichiers dans public/ ou docs/, ni les commiter, même si le dépôt est privé.

- GitHub Pages publie exclusivement docs/ (la page relais et l'adresse publique du jeu), sans liste de codes.
- Le serveur expose uniquement public/ et ses API prévues. Le classement et les profils n'exposent pas l'inventaire de tickets. Les API d'administration et les CSV exigent un jeton administrateur aléatoire.
- Le lanceur et le démarrage du serveur vérifient que les données ne sont pas dans les dossiers publiés et refusent les fichiers sensibles ou les codes imprimés trouvés en clair dans ces dossiers.
- Les tests utilisent uniquement des codes fictifs. Ne jamais ajouter le vrai seed aux secrets d'un workflow de test, ni téléverser les rapports de répétition : ils peuvent contenir des codes lors d'un échec.
- Les copies de sauvegarde, exports, photos des tickets, jetons et fichiers de données restent hors du dépôt. Le gitignore est un garde-fou, pas une protection contre git add -f ni contre un fichier déjà commité.
- Ne pas projeter le terminal du lanceur ni l'interface d'administration devant les élèves.
- Si une image contenant des QR codes ou la liste est publiée par erreur, la retirer immédiatement et considérer les tickets concernés comme compromis. Les vérifications de texte ne peuvent pas détecter les codes contenus dans toutes les images.
