# Page relais des QR codes

Les QR codes imprimés sur les tickets pointent vers une adresse **qui ne change jamais** :

```
https://chakaloneal.github.io/chasse-au-cfa/?c=CODE
```

C'est ce dossier `docs/`, publié par GitHub Pages. La page lit l'adresse du jour dans [`adresse.txt`](adresse.txt),
puis envoie l'élève sur la chasse avec le code du ticket : il n'a plus qu'à s'inscrire (la première fois),
et le ticket est validé tout seul.

C'est nécessaire car l'adresse du site (`xxx.trycloudflare.com`) change à **chaque lancement** du lanceur.
Ce dossier ne contient aucun code de ticket.

## Mise en place (une seule fois, ~3 minutes)

1. Le dépôt doit être **public** (GitHub Pages est gratuit pour les dépôts publics) :
   *Settings → General →* tout en bas *Danger Zone → Change visibility → Make public*.
2. Le dossier `docs/` doit être sur la branche **`main`** (fusionnez la pull request qui l'ajoute).
3. *Settings → Pages* → *Source : Deploy from a branch* → *Branch : `main`*, dossier **`/docs`** → *Save*.
4. Après 1 à 2 minutes, ouvrez <https://chakaloneal.github.io/chasse-au-cfa/> : la page doit afficher
   « La chasse n'est pas encore ouverte ».

⚠️ Le nom du compte (`ChakalONeal`) et du dépôt (`chasse-au-cfa`) sont **imprimés dans les QR codes** :
ne les renommez pas, ne repassez pas le dépôt en privé et ne désactivez pas Pages avant la fin de la chasse.

## Le jour J

Le lanceur (`LANCER-LA-CHASSE`) affiche l'adresse du jour et vérifie la page relais toutes les 30 secondes.
S'il affiche « QR CODES DES TICKETS — À FAIRE MAINTENANT » :

1. Ouvrez le lien qu'il donne (<https://github.com/ChakalONeal/chasse-au-cfa/edit/main/docs/adresse.txt>).
2. Remplacez l'adresse par celle du jour.
3. *Commit changes* (directement sur `main`). Une à deux minutes plus tard, le lanceur affiche « la page relais pointe bien ici ✔ ».

Si le lanceur change d'adresse en cours de chasse (tunnel coupé), refaites la même chose.
En attendant, les élèves peuvent toujours scanner les tickets avec le bouton **Scanner** de l'appli, ou taper les codes.
