@echo off
REM ---------------------------------------------------------------------------
REM freeze-rag.cmd - fige l'avant-match des matchs du jour pour le jeu
REM d'evaluation du RAG (doc "ArakIce - RAG pour l'Analyse IA").
REM
REM check-real-facts.ts a besoin du service ML local (localhost:8000) : ce
REM script le demarre s'il ne tourne pas deja, attend /health, fige, puis
REM l'arrete (seulement s'il l'a lui-meme demarre).
REM
REM Journal : server\freeze-rag.log   (service ML : server\ml-freeze.log)
REM
REM Tache planifiee (chaque jour 5 h, heure du poste) :
REM   schtasks /Create /TN "ArakIce\RAG-eval-freeze" /SC DAILY /ST 05:00 /TR "C:\Users\irein\dev\ICEEDGE\server\scripts\freeze-rag.cmd" /F
REM ---------------------------------------------------------------------------
setlocal
set ROOT=C:\Users\irein\dev\ICEEDGE
set LOG=%ROOT%\server\freeze-rag.log
set STARTED=
REM Sortie redirigee vers un fichier = console cp1252 sous Windows : le premier
REM print() avec un emoji de ml_service.py plante a l'import. On force l'UTF-8.
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8

echo. >> "%LOG%"
echo ===== %DATE% %TIME% ===== >> "%LOG%"

curl -fsS http://localhost:8000/health >nul 2>&1 && goto run

echo Demarrage du service ML local... >> "%LOG%"
start "ml-freeze" /min cmd /c "cd /d %ROOT%\ml\python && python -m uvicorn ml_service:app --host 127.0.0.1 --port 8000 > %ROOT%\server\ml-freeze.log 2>&1"
set STARTED=1

REM Attente de /health, 3 minutes au plus (ping plutot que timeout : timeout
REM echoue sans console, ce qui est le cas d'une tache planifiee).
for /l %%i in (1,1,90) do (
  ping -n 3 127.0.0.1 >nul
  curl -fsS http://localhost:8000/health >nul 2>&1 && goto run
)
echo ECHEC : le service ML n'a pas repondu en 3 minutes, voir server\ml-freeze.log >> "%LOG%"
goto stop

:run
cd /d %ROOT%\server
call npm run check:facts -- --date=today --freeze >> "%LOG%" 2>&1

:stop
if not defined STARTED goto end
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8000 " ^| findstr LISTENING') do taskkill /pid %%p /t /f >nul 2>&1
echo Service ML arrete. >> "%LOG%"

:end
endlocal
