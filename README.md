# SyncLayer

**An offline-first, real-time collaborative workspace.** Documents, projects and tasks in one place that keeps working when your connection does not, and never silently overwrites anyone.

![Project board](docs/images/board.png)

## What makes it interesting

| | |
|---|---|
| **Co-editing that merges** | Yjs CRDT documents with live cursors, version history and safe restore |
| **Tasks that work offline** | Queued changes, idempotent creates, field-level three-way merge that reports real conflicts |
| **Honest sync state** | "Synced" appears only after the server has durably stored the change |
| **Real multi-tenancy** | Role-based and project-level access enforced across REST, WebSocket, search and files |
| **Account security** | Rotating refresh tokens with reuse detection, TOTP two-factor, strict CSP |
| **Operable** | Six-service Docker stack, health checks, durable job queue, backups, HTTPS profile |

| Two people writing | Timeline | Dark mode |
|---|---|---|
| ![Editor](docs/images/editor.png) | ![Timeline](docs/images/timeline.png) | ![Dark](docs/images/dark.png) |

## Architecture

```
React SPA (Yjs, IndexedDB, service worker)
      │ HTTPS + WebSocket
nginx (static app, security headers, proxy)
      │
Node/Express API + WebSocket gateway ── Redis (presence, events)
      │                  │
MongoDB replica set   file storage (disk or S3)
      │
worker (email outbox, reminders, trash purge) ── SMTP
```

## Run it

Windows with Docker Engine in WSL2 (the verified setup):
```powershell
node scripts\make-env.mjs     # once: creates .env with random secrets
.\START-SyncLayer.bat         # starts everything and opens http://localhost:18080
```
Any machine with Docker: `node scripts/make-env.mjs && docker compose up -d --build --wait`.

Without Docker (Node 22): `npm install`, then `npm run dev:api` and `npm run dev:web` (uses a temporary in-memory database).

Create an account and press **Explore a sample workspace**.

HTTPS and production: [`docker-compose.prod.yml`](docker-compose.prod.yml) and the [deployment guide](docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md).

## Test it
```powershell
npm run typecheck ; npm run lint ; npm test ; npm run build
npm run e2e -w @synclayer/web
```
Results and what is *not* verified: [delivery report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md), [known limitations](KNOWN_LIMITATIONS.md).

## Read about it
* **[Master guide (PDF)](docs/17-FINAL-REPORTS/SyncLayer_v1.1.0_Master_Guide.pdf)** — product, architecture, decisions, code tour, demo script, interview preparation
* [Handover](docs/17-FINAL-REPORTS/FINAL-HANDOVER.md) — start, stop, back up, restore
* [Product analysis](docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md) — what was built, what was left out, and why

## Layout
`apps/api` server · `apps/web` client · `packages/shared` permissions and schemas · `infrastructure/docker` images and proxies · `scripts` operations · `docs` design and operations records.

## Stack
TypeScript · React 18 · Vite · Tailwind · TanStack Query · TipTap + Yjs · Node 22 · Express · MongoDB · Redis · nginx · Caddy · Docker Compose · Vitest · Playwright
