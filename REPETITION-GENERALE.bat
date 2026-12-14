@echo off
chcp 65001 >nul
title Repetition generale - Chasse au CFA
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js n'est pas installe sur ce PC.
  echo  Installez la version LTS depuis https://nodejs.org puis relancez ce fichier.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Premier lancement : installation de l'appli, une minute...
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 ( echo  Installation impossible : verifiez la connexion Internet. & pause & exit /b 1 )
)
node scripts\go.mjs --repetition %*
pause
