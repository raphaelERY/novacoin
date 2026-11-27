@echo off
title Mineur NovaCoin
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js n est pas installe : https://nodejs.org & pause & exit /b)
node nova-miner.mjs
pause
