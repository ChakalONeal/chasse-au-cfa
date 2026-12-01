# Page relais des QR codes — `chasse-relais`

Les QR codes imprimés sur les tickets pointent vers une adresse **qui ne change jamais** :

```
https://chakaloneal.github.io/chasse-relais/?c=CODE
```

Cette page lit l'adresse du jour dans `adresse.txt`, puis envoie l'élève sur la chasse avec le code du ticket :
il n'a plus qu'à s'inscrire (la première fois), et le ticket est validé tout seul.

C'est nécessaire car l'adresse du site (`xxx.trycloudflare.com`) change à **chaque lancement** du lanceur.

## Mise en place (une seule fois, ~5 minutes)

1. Sur GitHub, créez un **nouveau dépôt public** nommé exactement **`chasse-relais`** sur le compte `ChakalONeal`
   (bouton *New repository*, cochez *Public*). Il ne contient aucun code de ticket : juste cette page.
2. Ajoutez-y les fichiers de ce dossier : `index.html`, `adresse.txt` et `.nojekyll`
   (*Add file → Upload files*, glissez-les, puis *Commit changes*).
3. *Settings → Pages* → *Source : Deploy from a branch* → *Branch : main* / *(root)* → *Save*.
4. Après 1 à 2 minutes, ouvrez <https://chakaloneal.github.io/chasse-relais/> : la page doit afficher
   « La chasse n'est pas encore ouverte ».

⚠️ Le nom du compte (`ChakalONeal`) et du dépôt (`chasse-relais`) sont **imprimés dans les QR codes** :
ne les renommez pas, et ne supprimez pas ce dépôt avant la fin de la chasse.

## Le jour J

Le lanceur (`LANCER-LA-CHASSE`) affiche l'adresse du jour et vérifie la page relais toutes les 30 secondes.
S'il affiche « QR CODES DES TICKETS — À FAIRE MAINTENANT » :

1. Ouvrez le lien qu'il donne (<https://github.com/ChakalONeal/chasse-relais/edit/main/adresse.txt>).
2. Remplacez l'adresse par celle du jour.
3. *Commit changes*. Une à deux minutes plus tard, le lanceur affiche « la page relais pointe bien ici ✔ ».

Si le lanceur change d'adresse en cours de chasse (tunnel coupé), refaites la même chose.
En attendant, les élèves peuvent toujours scanner les tickets avec le bouton **Scanner** de l'appli, ou taper les codes.
