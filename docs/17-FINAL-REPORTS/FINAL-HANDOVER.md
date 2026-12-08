# SyncLayer 1.1.0: handover

Start here after a long break. This page is for **operating** the project. For **understanding** it, open `SyncLayer_v1.1.0_Master_Guide.pdf` in this folder.

## 1. What it is
An offline-first, real-time collaborative workspace: documents, projects, tasks, comments, notifications and files, with documents and tasks that keep working offline.

## 2. Start, check, stop
From any folder in PowerShell:
```powershell
synclayer
```
or double-click **Start SyncLayer** on the desktop, or run `.\START-SyncLayer.bat` in the project folder.

| | |
|---|---|
| Application | http://localhost:18080 |
| Captured email (verification, invitations, resets, reminders) | http://localhost:8025 |
| Project folder | `C:\Users\omjee\OneDrive\Desktop\SyncLayer` |
| Where it runs | Docker Engine inside WSL2 Ubuntu (Docker Desktop is not needed) |

From the project folder:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 status
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 logs
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 restart
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 stop
```
The start script keeps a hidden WSL process alive so Windows does not shut the containers down when idle.
**It does not rebuild.** After changing code run `scripts\stack.ps1 rebuild`.

## 3. First use
Create an account, then press **Explore a sample workspace**. Press `Ctrl+K` to jump anywhere.

## 4. Back up and restore
```powershell
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 backup
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 verify-restore backups/<stamp>
```
`verify-restore` is safe (it uses a scratch database). Replacing live data is destructive and takes its own safety backup first:
```powershell
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && bash scripts/restore.sh backups/<stamp> --yes"
```
Copy `backups\` to another drive. Do not run Docker prune commands.

**Source snapshot:** `backups\source-v1.0.0-snapshot.tar.gz` holds the code as it was before 1.1 (no secrets). Extract it into an empty folder to compare or recover.

## 5. Test
```powershell
npm install
npm run typecheck ; npm run lint ; npm run format ; npm test ; npm run build
npm run e2e -w @synclayer/web
powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 smoke
```
Browser tests against the Docker stack need raised limits first:
```powershell
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && AUTH_RATE_LIMIT=5000 API_RATE_LIMIT=100000 REMINDER_INTERVAL_MS=2000 docker compose up -d --wait"
powershell -ExecutionPolicy Bypass -File scripts\e2e-docker.ps1
```
Firefox (it does not start natively on this PC, so it runs in a Linux container):
```powershell
wsl -d Ubuntu -u root -- bash -c "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && bash scripts/e2e-linux-container.sh firefox"
```
Afterwards run `stack.ps1 restart` to restore normal limits.

## 6. HTTPS and deployment
Rehearse on this PC:
```powershell
wsl -d Ubuntu -u root -- bash -c "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && HTTP_PORT=8088 HTTPS_PORT=8443 PUBLIC_URL=https://localhost:8443 docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --wait"
```
```powershell
node scripts\https-check.mjs https://localhost:8443
```
Return to normal afterwards:
```powershell
wsl -d Ubuntu -u root -- docker stop synclayer-proxy-1
```
```powershell
.\START-SyncLayer.bat
```
For a real server see `docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md`, section 0.

## 7. Develop without Docker
```powershell
npm run dev:api
npm run dev:web
```
Open http://localhost:5173. This mode uses a temporary in-memory database.

## 8. Where to look
| Need | Go to |
|---|---|
| Everything explained, demo script, interview preparation | `SyncLayer_v1.1.0_Master_Guide.pdf` |
| Test results and what is not verified | `FINAL-ENGINEERING-DELIVERY-REPORT.md` (this folder), `KNOWN_LIMITATIONS.md` |
| Why features were chosen or left out | `docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md` |
| Design decisions | `docs/13-ENGINEERING-DECISIONS/` |
| Every defect and its fix | `docs/14-IMPLEMENTATION-LOG/BUG-FIX-LOG.md` |
| Something broke | `docs/15-OPERATIONS/TROUBLESHOOTING.md` |
| Rebuild the guide | `node docs/17-FINAL-REPORTS/pdf-src/build.mjs` (needs Python with `pypdf`) |

## 9. Only you can do these
* **Publish to GitHub.** No Git repository was created and nothing was pushed. `.env` and `backups/` are listed in `.gitignore`.
* **Deploy publicly.** Needs a server, a domain and an email provider.
* **Rotate the secrets in `.env` before any real deployment.** The folder is inside OneDrive, so `.env` and database backups are being synced to your cloud account.
