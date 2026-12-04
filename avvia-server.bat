@echo off
title Gioca insieme - server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Manca "Node.js", il programma che fa partire il server.
  echo.
  echo  1. Apri nel browser:  https://nodejs.org
  echo  2. Scarica la versione "LTS" e installala ^(vai sempre avanti con "Next"^).
  echo  3. Poi fai di nuovo doppio clic su questo file.
  echo.
  pause
  exit /b
)
echo.
echo  Accendo il server "Gioca insieme"...
echo  ^(Per spegnerlo basta chiudere questa finestra.^)
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8080"
node server.mjs
echo.
echo  Il server si e' fermato. Premi un tasto per chiudere.
pause >nul
