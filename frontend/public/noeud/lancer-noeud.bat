@echo off
title Noeud NovaCoin
cd /d "%~dp0"
where node >/dev/null 2>/dev/null || (echo Node.js 22 ou plus est necessaire : https://nodejs.org & pause & exit /b)
if not exist nova-data mkdir nova-data
set PEERS=wss://novacoin-k283.onrender.com/p2p
set DB_PATH=%~dp0nova-data\node.db
set AUDIT_LOG=%~dp0nova-data\audit.log
set HOST=127.0.0.1
set PORT=4000
echo Noeud NovaCoin : copie de la blockchain dans le dossier nova-data. Fermez cette fenetre pour l arreter.
echo API locale : http://localhost:4000/api  (le mineur peut l utiliser : menu 4, http://localhost:4000)
node --no-warnings nova-node.mjs
pause
