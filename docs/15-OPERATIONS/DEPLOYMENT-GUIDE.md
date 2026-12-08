# Deployment guide (VPS or cloud VM)

**Verification status:** everything below that runs *inside* the Compose stack was executed locally on 2026-12-07 (Docker Engine 29.1.3 in WSL2): build, start, health, migrations, SMTP via Mailpit, S3 via RustFS (S3-compatible), backup/restore verification, graceful stop. **Not executed:** a public deployment, TLS termination, a DNS name, a managed MongoDB/Redis, a real SMTP provider, a cloud S3 bucket, multiple API replicas. No cloud account was created and nothing was published.

## 0. Quick path: the production profile (HTTPS included)
1. A Linux server with Docker, a domain pointing at it, ports 80 and 443 open.
2. Copy the project, run `node scripts/make-env.mjs`, then add to `.env`:
```
SITE_ADDRESS=app.example.com
PUBLIC_URL=https://app.example.com
SMTP_HOST=...  SMTP_PORT=587  SMTP_USER=...  SMTP_PASS=...  SMTP_SECURE=false
MAIL_FROM=SyncLayer <no-reply@example.com>
```
(one variable per line).
3. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build --wait`
4. Open `https://app.example.com`. Caddy obtains the certificate automatically.

Rehearse on one machine by leaving those variables out: the same command serves `https://localhost` with a locally issued certificate (the browser will warn unless you trust Caddy's local CA). Only ports 80/443 are published; Mailpit stays on loopback.
Sections 1-9 below give the detail behind this.

## 1. Reference topology
```
Internet ──TLS──► reverse proxy (Caddy / nginx / cloud LB)  :443
                     │  forwards everything to the web container (same origin)
                     ▼
               web (nginx: SPA + CSP + /api /collab /events proxy)  :80 internal
                     ▼
               api (REST + WebSockets, migrations at boot) ── worker (outbox, reminders)
                     ▼                    ▼
          MongoDB replica set (≥3 nodes in production)   Redis (presence)   S3-compatible bucket   SMTP provider
```
A single VM running the provided `docker-compose.yml` behind a TLS proxy is a supported small deployment: one API, one worker, single-node replica set. For anything that must survive a VM loss, use a managed MongoDB replica set and object storage and keep the VM stateless.

## 2. Requirements
| Component | Requirement |
|---|---|
| Host | Linux x86-64 with Docker Engine ≥ 24 and Compose v2; 2 vCPU / 4 GB RAM is plenty for a small team (not load-tested at that size) |
| MongoDB | **replica set** (transactions). The bundled `mongo:8` single-node set is fine for one VM; production: 3-node set or Atlas, `MONGODB_URI` with `replicaSet=` |
| Redis | optional; presence only (no durable data) |
| Storage | `STORAGE_DRIVER=local` (named volume) or `s3` (any S3-compatible bucket, private, no public ACL) |
| SMTP | any provider with SMTP submission (587 STARTTLS or 465 implicit TLS) |
| Domain + TLS | e.g. `app.example.com`, certificate from Let's Encrypt via the reverse proxy |

## 3. Configuration (secrets never in the repository)
1. Copy the project to the host (any transport you like; no Git remote is required).
2. `node scripts/make-env.mjs` creates `.env` with random `JWT_*`, `COOKIE_SECRET`, `MINIO_ROOT_PASSWORD` (or set them in your secret manager and export them).
3. Edit the compose environment (or an override file, `docker-compose.prod.yml`, that you keep outside version control):
   * `CORS_ORIGIN=https://app.example.com`, `APP_URL=https://app.example.com`
   * `MONGODB_URI` if using an external replica set (then remove the `mongo` service)
   * `MAIL_DRIVER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `MAIL_FROM` (replace the Mailpit settings; remove the `mailpit` service)
   * S3: `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT` (omit for AWS), `S3_FORCE_PATH_STYLE` (`false` for AWS virtual-hosted style), `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
   * `API_RATE_LIMIT`, `AUTH_RATE_LIMIT` to taste
4. Do **not** publish Mongo/Redis ports. Keep `docker-compose.test.yml` and the S3-overlay loopback port off production hosts.

## 4. TLS and reverse proxy
Terminate TLS in front of the `web` container and forward to `127.0.0.1:${WEB_PORT}`. Example with Caddy (automatic certificates):
```
app.example.com {
  reverse_proxy 127.0.0.1:18080
  log { format filter { wrap json; fields { request>uri query { replace token REDACTED } } } }
}
```
* WebSockets (`/collab`, `/events`) pass through `reverse_proxy` automatically; keep idle timeouts > 60 s.
* Redact `?token=` in access logs (the WebSocket access token is in the query string).
* After TLS works, uncomment the HSTS line in `infrastructure/docker/security-headers.conf` and rebuild `web`.
* The refresh cookie is `Secure` in production; it will not be stored over plain HTTP on a non-localhost origin.

## 5. Deploy
```bash
docker compose build
docker compose up -d --wait              # migrations run in the api container before it reports healthy
bash scripts/docker-smoke.sh             # optional post-deploy verification (it does one down/up; run in a maintenance window)
```
## 6. Database migrations
Versioned, ordered, idempotent migrations live in `apps/api/src/core/migrate.ts` and are recorded in the `migrations` collection. They run automatically on API **and** worker start before serving; a failed migration aborts start-up (the container restarts and retries) and is not recorded, so it re-runs after the fix. Procedure for a release that adds migrations: take a backup (`scripts/backup.sh`), deploy, check the api log for `applying migration` lines (one per new migration; none when already up to date). Migrations are written to be additive; destructive changes need a manual review and a tested restore.

## 7. Rollback
1. `bash scripts/backup.sh` before every release (cheap, online).
2. To roll back code: rebuild the previous version's images (keep the previous source tree or image tag, e.g. `docker image tag synclayer-api:local synclayer-api:prev` before building) and `docker compose up -d`.
3. Schema changes so far are additive, so older code tolerates newer data. If a release ever contains a non-additive migration, roll back with `scripts/restore.sh <backup> --yes` (destructive; takes its own safety backup first).
4. Yjs document data is forward/backward compatible as long as the TipTap extension set is unchanged.

## 8. Monitoring and operations
See `MONITORING-AND-ALERTING.md`. Health: `web` `/healthz`, `api` `/readyz` (internal), worker heartbeat health check. Logs: `docker compose logs -f api worker` (JSON, request ids). Backups: `BACKUP-AND-RESTORE.md`.

## 9. Scaling beyond one API process (not built, required work)
1. Shared rate-limit and auth-cache store (Redis) - both are per process today.
2. Document-affine routing for `/collab/<docId>` (hash on docId) or a Redis relay between nodes.
3. Several `worker` replicas are safe (atomic claim), verified only within one process.
4. Push notifications (`/events`) currently reach only users connected to the same instance.
