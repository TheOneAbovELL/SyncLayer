<#
  Runs the Playwright suite against the running Docker stack (nginx on :18080, Mailpit on :8025) from Windows.
    powershell -ExecutionPolicy Bypass -File scripts\e2e-docker.ps1                       # chromium
    powershell -ExecutionPolicy Bypass -File scripts\e2e-docker.ps1 -Browsers chromium,firefox,webkit
  Prerequisite: the stack was started with test-friendly limits so many test users can register and reminders fire quickly:
    wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/.../SyncLayer && AUTH_RATE_LIMIT=5000 API_RATE_LIMIT=100000 REMINDER_INTERVAL_MS=2000 docker compose up -d --wait"
  The offline test restarts the api + worker containers (E2E_RESTART_CMD) to prove the merged document survives a server restart.
#>
param([string]$Browsers = 'chromium', [string]$Spec = '')
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$wslPath = "/mnt/" + $root.Substring(0, 1).ToLower() + ($root.Substring(2) -replace '\\', '/')
$env:E2E_EXTERNAL = '1'
$env:E2E_BASE_URL = 'http://localhost:18080'
$env:E2E_API_URL = 'http://localhost:18080/api/v1'
$env:MAILPIT_URL = 'http://localhost:8025'
$env:E2E_BROWSERS = $Browsers
$env:SHOT_DIR = Join-Path $env:TEMP 'synclayer-docker-shots'   # keep the documented screenshots (dev run) untouched
$env:E2E_RESTART_CMD = "wsl -d Ubuntu -u root -- bash -lc `"cd '$wslPath' && docker compose restart api worker`""
Push-Location (Join-Path $root 'apps\web')
try { if ($Spec) { npx playwright test $Spec --reporter=line } else { npx playwright test --reporter=line } } finally { Pop-Location }
exit $LASTEXITCODE
