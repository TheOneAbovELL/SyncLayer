@echo off
setlocal
title SyncLayer - starting
rem Double-click this file to start the whole SyncLayer system (Docker Engine in WSL2) and open it in the browser.
rem It never deletes data. Optional argument "nobrowser" skips opening the browser and the final wait.
set "DISTRO=Ubuntu"
set "ROOT=%~dp0."

echo [1/5] Starting Linux (WSL %DISTRO%)...
wsl -d %DISTRO% -u root -- true || (set "MSG=WSL distro %DISTRO% is not available." & goto :fail)

echo [2/5] Starting Docker...
wsl -d %DISTRO% -u root -- bash -c "docker info >/dev/null 2>&1 || systemctl start docker || service docker start; for i in {1..30}; do docker info >/dev/null 2>&1 && exit 0; sleep 2; done; exit 1" || (set "MSG=Docker did not start inside WSL." & goto :fail)

echo [3/5] Checking configuration...
if not exist "%~dp0.env" (
  node "%~dp0scripts\make-env.mjs" || (set "MSG=Could not create .env. Install Node.js 22, then run this file again." & goto :fail)
)

rem Keep WSL awake in a hidden process; otherwise Windows shuts the VM (and the containers) down when idle.
powershell -NoProfile -Command "if (-not (Get-CimInstance Win32_Process -Filter \"Name='wsl.exe'\" | Where-Object CommandLine -match 'synclayer-keepalive')) { Start-Process wsl.exe -WindowStyle Hidden -ArgumentList '-d %DISTRO% -u root -- bash -c \"exec -a synclayer-keepalive sleep infinity\"' }"

echo [4/5] Starting all services (the very first run can take several minutes)...
wsl -d %DISTRO% -u root --cd "%ROOT%" -- docker compose up -d --wait || (set "MSG=A service failed to start. See the messages above." & goto :logs)

echo [5/5] Checking the application...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:18080/healthz).StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep 2 }; exit 1" || (set "MSG=The web page did not answer on port 18080." & goto :logs)

echo.
echo   SyncLayer is running.
echo     Application : http://localhost:18080
echo     Email inbox : http://localhost:8025
echo.
echo   To stop it:  powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 stop
if /i "%~1"=="nobrowser" exit /b 0
start "" http://localhost:18080
timeout /t 15 >nul
exit /b 0

:logs
wsl -d %DISTRO% -u root --cd "%ROOT%" -- docker compose ps
wsl -d %DISTRO% -u root --cd "%ROOT%" -- docker compose logs --tail 30 api web
:fail
echo.
echo   START FAILED: %MSG%
if /i not "%~1"=="nobrowser" pause
exit /b 1
