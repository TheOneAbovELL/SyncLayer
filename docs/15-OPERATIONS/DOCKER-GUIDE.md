# Docker guide

**Status: built, run and tested on 2026-12-07** (see "What was verified" and the caveats below). Verified with Docker Engine 29.1.3 / Compose 2.40.3 inside WSL2 Ubuntu, **not** with Docker Desktop (not installed; see `KNOWN_LIMITATIONS.md` §1).

## Files
| File | Purpose |
|---|---|
| `docker-compose.yml` | the stack: `mongo`, `redis`, `mailpit`, `api`, `worker`, `web` |
| `docker-compose.test.yml` | overlay that publishes Mongo (`127.0.0.1:27018`) and Redis (`127.0.0.1:6380`) on loopback for integration tests. Never use on a shared host |
| `docker-compose.s3.yml` | overlay with a local S3-compatible store (RustFS on `127.0.0.1:9000`) plus a one-shot bucket creator; switches `api`/`worker` to `STORAGE_DRIVER=s3`. MinIO images were not publicly pullable on 2026-12-07, which is why RustFS is used |
| `infrastructure/docker/security-headers.conf` | CSP and security headers included by every nginx location (ADR-0014) |
| `scripts/backup.sh`, `scripts/restore.sh` | online backup; non-destructive `--verify` and destructive `--yes` restore (`BACKUP-AND-RESTORE.md`) |
| `scripts/stack.ps1`, `scripts/e2e-docker.ps1` | Windows helpers: start/stop/status/logs/backup; Playwright against the stack |
| `infrastructure/docker/api.Dockerfile` | multi-stage build; compiles shared + api; non-root runtime; used by both `api` and `worker` |
| `infrastructure/docker/web.Dockerfile`, `nginx.conf` | builds the SPA, serves it with nginx, reverse-proxies `/api`, `/collab` (WebSocket), `/events` (WebSocket) |
| `scripts/make-env.mjs` | creates an untracked `.env` with freshly generated secrets (never overwrites) |
| `scripts/docker-smoke.sh` | post-start verification (health, SMTP delivery, WebSocket reachability, persistence, graceful shutdown) |

## Services
| Service | Image | Role | Health |
|---|---|---|---|
| `mongo` | `mongo:8` | single-node replica set `rs0` (needed for transactions); the healthcheck initiates it on first run and is healthy only when the node is writable PRIMARY | yes |
| `redis` | `redis:7-alpine` | presence store (AOF on); API degrades to in-process memory if Redis is down | yes |
| `mailpit` | `axllent/mailpit` | local SMTP sink + web UI/API on `:8025` (stands in for a real SMTP provider) | yes |
| `api` | built locally | REST + WebSocket gateways, runs migrations at boot, `WORKER_ENABLED=false` | `/readyz` (DB connected) |
| `worker` | same image as `api` | durable outbox (email delivery with retry/backoff/dead-letter) and due-date reminders | heartbeat file touched after each successful queue poll; unhealthy after 30 s without one |
| `web` | built locally (nginx) | static SPA + proxy, published on **`${WEB_PORT:-18080}`** | `/healthz` |

Start order is enforced with `depends_on: condition: service_healthy` (mongo/redis/mailpit → api → worker/web).

## Run it
```powershell
node scripts/make-env.mjs                      # once: creates .env with random secrets (untracked)
# Docker Engine in WSL2 (what was tested):
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/<you>/OneDrive/Desktop/SyncLayer && docker compose up -d --build --wait"
# Docker Desktop (not tested here): docker compose up -d --build --wait
```
Open <http://localhost:18080>. Captured emails: <http://localhost:8025>. To use another port set `WEB_PORT` (the compose file derives `CORS_ORIGIN`/`APP_URL` from it).

Stop: `docker compose stop` (graceful, ~2 s measured) · remove containers keeping data: `docker compose down` · **never** run `docker system prune` / `docker volume prune` on a machine that has other Docker work. Data lives in the named volumes `synclayer_mongo-data`, `synclayer_redis-data`, `synclayer_uploads`.

Run the checks: `bash scripts/docker-smoke.sh` (takes ~40 s; it does `down`/`up` once to prove persistence; it does not remove volumes).

## Production-mode behaviour inside compose
The stack runs the API with `NODE_ENV=production`: refresh cookie is `Secure` (browsers accept this on `localhost`, but a non-localhost HTTP origin would not store it, so put TLS in front for anything but localhost), `/api/v1/dev/mail` and `devToken` in invitation responses are disabled (E2E reads invitations from Mailpit instead), `MONGODB_URI` and both JWT secrets are required (compose refuses to start without `.env`).

## Real SMTP
Replace the Mailpit settings in the `api`/`worker` environment (or `.env`): `MAIL_DRIVER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (secrets only in untracked `.env`/secret store), `SMTP_SECURE`, `MAIL_FROM`, `APP_URL`. Failed deliveries retry with exponential backoff (10 s → capped at 15 min, 5 attempts) and then land in the dead-letter state (`OutboxJob.status = 'dead'`, kept for inspection). A third-party provider was **not** tested.

## What was verified (this machine, 2026-12-07)
* `docker run --rm hello-world` ✔ · `docker --version` 29.1.3 · `docker compose version` 2.40.3 · `docker info` ✔ (inside WSL2 Ubuntu).
* `docker compose build` succeeds for `api` (shared by `worker`) and `web`; all six containers start and become healthy; the web container is reachable from Windows at `http://localhost:18080`.
* `scripts/docker-smoke.sh`: **15/15 checks passed** (see `docs/10-TESTING/TESTING-STRATEGY.md`).
* Playwright E2E suite (14 tests) and the accessibility sweep (4 tests) passed against the running stack; the API integration suite (62 tests) passed against the real MongoDB replica set and Redis containers.
* Graceful shutdown: `docker compose stop api worker` took 2 s, both processes logged their SIGTERM handler and exited with code 0.
* Persistence: a user registered before `docker compose down` could log in after `docker compose up`.

## Problems found by actually running it (all fixed)
1. API image build failed: the shared package's types were not emitted (`TS7016`). → `packages/shared/tsconfig.build.json` emits declarations; the Dockerfile points the package at `dist`.
2. `docker compose build` failed with "image already exists": `api` and `worker` both tried to build the same tag. → `worker` reuses the `api` image.
3. Port 8080 is taken on this PC by another Windows app (Remote Keyboard), which silently answered the browser's requests with unrelated JSON. → default host port is now 18080 (`WEB_PORT`).
4. The WSL2 VM shut down while no `wsl` session was attached, killing every container mid-test. Containers restarted from their `restart: unless-stopped` policy and volumes were intact, but test runs need a keep-alive session (`wsl -d Ubuntu -- sleep 7200` in another terminal).

## Not verified
Docker Desktop itself · Windows containers · ARM images · TLS termination · multiple API replicas · image vulnerability scanning · the GitHub Actions `docker` job (never run).
