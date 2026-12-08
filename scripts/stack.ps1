<#
  SyncLayer stack helper for Windows + Docker Engine inside WSL2 (the setup verified on this machine).
  Usage (from the project folder, in PowerShell):
    .\scripts\stack.ps1 start      # build if needed, start all services, wait until healthy
    .\scripts\stack.ps1 status     # service health + front-door check
    .\scripts\stack.ps1 logs       # last 100 lines of api + worker logs (add a service name to pick one: logs web)
    .\scripts\stack.ps1 stop       # graceful stop, containers and data kept
    .\scripts\stack.ps1 restart    # stop + start
    .\scripts\stack.ps1 smoke      # run scripts/docker-smoke.sh (includes one down/up)
    .\scripts\stack.ps1 backup     # scripts/backup.sh -> backups/<stamp>
    .\scripts\stack.ps1 verify-restore backups/<stamp>   # non-destructive restore check
    .\scripts\stack.ps1 rebuild    # rebuild images after code changes, then start
  Never removes volumes, never prunes. Uses the WSL distro "Ubuntu" as root (the docker socket requires it there).
  Set $env:SYNCLAYER_WSL_DISTRO to use another distro.
#>
param([Parameter(Position = 0)][string]$Command = 'status', [Parameter(Position = 1)][string]$Arg = '')
$ErrorActionPreference = 'Stop'
$distro = if ($env:SYNCLAYER_WSL_DISTRO) { $env:SYNCLAYER_WSL_DISTRO } else { 'Ubuntu' }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$drive = $root.Substring(0, 1).ToLower()
$wslPath = "/mnt/$drive" + ($root.Substring(2) -replace '\\', '/')
function Invoke-Wsl([string]$cmd) {
  wsl -d $distro -u root -- bash -lc "cd '$wslPath' && $cmd"
  if ($LASTEXITCODE -ne 0) { throw "command failed ($LASTEXITCODE): $cmd" }
}
switch ($Command) {
  'start' { Invoke-Wsl 'docker compose up -d --wait' ; Write-Host 'SyncLayer: http://localhost:18080   Mail (Mailpit): http://localhost:8025' }
  'rebuild' { Invoke-Wsl 'docker compose build && docker compose up -d --wait' }
  'stop' { Invoke-Wsl 'docker compose stop' }
  'restart' { Invoke-Wsl 'docker compose stop && docker compose up -d --wait' }
  'status' {
    Invoke-Wsl "docker compose ps --format 'table {{.Service}}\t{{.Status}}'"
    try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost:18080/healthz; Write-Host "front door http://localhost:18080 -> $($r.StatusCode)" }
    catch { Write-Host "front door http://localhost:18080 unreachable (is the stack started? .\scripts\stack.ps1 start)" }
  }
  'logs' { $svc = if ($Arg) { $Arg } else { 'api worker' }; Invoke-Wsl "docker compose logs --tail 100 $svc" }
  'smoke' { Invoke-Wsl 'bash scripts/docker-smoke.sh' }
  'backup' { Invoke-Wsl 'bash scripts/backup.sh' }
  'verify-restore' { if (-not $Arg) { throw 'usage: stack.ps1 verify-restore backups/<stamp>' }; Invoke-Wsl "bash scripts/restore.sh '$Arg' --verify" }
  default { Get-Help $MyInvocation.MyCommand.Path; exit 2 }
}
