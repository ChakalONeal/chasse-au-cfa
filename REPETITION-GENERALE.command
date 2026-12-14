#!/bin/bash
# Double-cliquez sur ce fichier (Mac) : Repetition generale - Chasse au CFA.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js n'est pas installé sur ce Mac."
  echo "  Installez la version LTS depuis https://nodejs.org puis relancez ce fichier."
  open https://nodejs.org
  read -r -p "Appuyez sur Entrée pour fermer…"
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "  Premier lancement : installation de l'appli, une minute…"
  npm install --omit=dev --no-audit --no-fund || { echo "  Installation impossible : vérifiez la connexion Internet."; read -r; exit 1; }
fi
node scripts/go.mjs --repetition "$@"
read -r -p "Appuyez sur Entrée pour fermer…"
