# Troubleshooting
| Symptom | Cause / fix |
|---|---|
| API start hangs for minutes the first time | MongoDB binary download for `mongodb-memory-server` (needs `fastdl.mongodb.org`) |
| `Missing required production config` | set `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` |
| 429 Too Many Requests during tests/benchmarks | raise `API_RATE_LIMIT` / `AUTH_RATE_LIMIT` (Playwright config does) |
| Logged out after a redeploy in dev | dev generates JWT secrets per process; set them in `.env` |
| Editor shows "Offline"/"Pending" while online | WebSocket not connecting: check proxy forwards `/collab` upgrades; check API log for 401/403; token expired and refresh cookie rejected → sign in again |
| "View only" banner | your role/share lacks write access; the server also rejects writes |
| Transactions error `Transaction numbers are only allowed on a replica set` | MongoDB is not a replica set |
| Two collaborators don't see each other on multi-instance | collab rooms are per instance; route per document (DEPLOYMENT-GUIDE) |
| Stale UI after deploy | service worker serves cached assets; hard reload / unregister `sw.js` |
| E2E offline test fails | needs a production build (`npm run e2e` builds first) and port 4173 free |
| `http://localhost:18080` unreachable after a while (WSL engine) | the WSL2 VM stops when no `wsl` session is attached, and the containers stop with it. Run `wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && docker compose up -d --wait"`; data is in named volumes and survives. Keep a `wsl -d Ubuntu -- sleep 36000` window open during long runs |
| Browser shows unrelated JSON on port 8080 | another Windows program owns 8080 (found: `Remote_Keyboard.exe`); the stack uses `WEB_PORT=18080` |
| `permission denied ... docker.sock` from `wsl -d Ubuntu -- docker ...` | run as root (`wsl -d Ubuntu -u root -- ...`) or add your WSL user to the `docker` group |
| Many E2E failures with `Cannot read properties of undefined (reading 'id')` in `seed()` | the dev API (`tsx watch`) restarted because API source changed during the run, wiping its in-memory DB; or a stale dev API from an earlier run is rate-limiting (429). Stop stray `tsx watch src/server.ts` processes and do not edit `apps/api/src` while E2E runs |
| `npm install` fails with `Cannot read properties of null (reading 'edgesOut')` | an npm 10 arborist bug with peer sets; `npx -y npm@11 install` resolved it here |
| Worker shows `unhealthy` | its queue loop has not completed a poll for 30 s: check `docker compose logs worker` (usually MongoDB unreachable) |
| Documents/attachments 404 after switching `STORAGE_DRIVER` | files are not migrated between drivers; switch back, or copy the objects (keys are the same) from the volume to the bucket |
