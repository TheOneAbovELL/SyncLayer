# Testing strategy and evidence

## Layers
| Layer | Tooling | Location | What it proves |
|---|---|---|---|
| Unit | Vitest | `apps/api/test/unit.test.ts`, `apps/web/src/**/*.test.tsx` | pure logic: permission table, dependency cycles, recurrence, config validation, password hashing, UI accessibility regressions, sync labels, open-redirect guard |
| Integration | Vitest + Supertest + real MongoDB replica set (`mongodb-memory-server`) | `apps/api/test/api.test.ts` | auth lifecycle, tenant isolation, RBAC, concurrency, files, notifications, observability, index usage, auth cache |
| Real-time | Vitest + `ws` + Yjs clients against a real HTTP/WebSocket server | `apps/api/test/collab.test.ts` | unauthorized/unauthenticated sockets rejected, private docs, concurrent convergence, offline merge + duplicate resync, viewer write rejection, awareness, persistence + compaction, snapshots + restore with live editor |
| End-to-end | Playwright (Chromium) against dev servers (+ production build for offline) | `apps/web/e2e/*.spec.ts` | the same flows through the real UI with two independent browser contexts |
| Benchmarks | autocannon, custom Yjs latency script | `scripts/bench/` | see PERFORMANCE-REPORT |

## Commands
```powershell
npm install
npm run typecheck          # all workspaces
npm run lint               # ESLint (flat config, TypeScript + React hooks rules)
npm run format             # Prettier check
npm test                   # API (62 tests; 1 needs REDIS_URL) + web (7 tests); first run downloads a MongoDB binary (~600 MB)
npm run build
npm run e2e                # builds web, starts API+vite+preview itself, runs all Playwright specs (dev servers)
```
Against the Docker stack (see `15-OPERATIONS/DOCKER-GUIDE.md`):
```powershell
$env:E2E_EXTERNAL='1'; $env:E2E_BASE_URL='http://localhost:18080'; $env:E2E_API_URL='http://localhost:18080/api/v1'; $env:MAILPIT_URL='http://localhost:8025'
npx playwright test            # run from apps/web
# API integration tests against the real Mongo/Redis containers (overlay publishes them on loopback):
$env:MONGODB_URI='mongodb://127.0.0.1:27018/synclayer_it?directConnection=true'; $env:REDIS_URL='redis://127.0.0.1:6380'; npm test -w @synclayer/api
bash scripts/docker-smoke.sh   # inside WSL / Linux
```

## Test inventory (2026-12-07)
| File | Tests | Notes |
|---|---|---|
| `apps/api/test/unit.test.ts` | 8 | permissions, cycles, recurrence, config, hashing |
| `apps/api/test/api.test.ts` | 20 | auth lifecycle, tenant isolation, RBAC, concurrency, notifications, index usage |
| `apps/api/test/collab.test.ts` | 9 | WebSocket auth, convergence, offline merge, viewers, versions |
| `apps/api/test/presence.test.ts` | 2 | real-Redis presence (needs `REDIS_URL`) and graceful degradation when Redis is unreachable |
| `apps/api/test/features.test.ts` | 23 | private projects + project roles (404 everywhere, search/dashboard/activity/doc leak checks), milestones, outbox retry/backoff/dead-letter/crash recovery/concurrent claim, reminders (idempotent, opt-out, email opt-in), migrations (order, idempotent, failure retried), avatar (type spoofing, SVG, size, tenant visibility), file upload security (magic bytes, names, hardening headers, cross-tenant, quota, guests), comments (threads, edit, resolve, delete, visibility), cascade cleanup, bulk scope |
| `apps/web/src/components/ui.test.tsx` | 7 | accessibility of shared controls, sync labels, open-redirect guard |
| `apps/web/e2e/app.spec.ts`, `offline.spec.ts` | 7 | onboarding, board, drag-and-drop, permissions, concurrent edit, version restore, offline merge |
| `apps/web/e2e/features.spec.ts` | 7 | milestones, attachments (incl. hostile file), comments/mentions, avatar, private project + Access tab, document images + dark mode, due-date reminders from the worker |
| `apps/web/e2e/visual.spec.ts` | 4 | 15 pages x light/dark x 1280/390 px: axe-core WCAG2 A/AA serious/critical, horizontal-overflow check, screenshots |
| `scripts/docker-smoke.sh` | 15 checks | health, replica-set primary, register, **SMTP delivery through worker to Mailpit**, WebSocket upgrade through nginx, persistence across down/up, graceful stop |

## Latest results (2026-12-07, Windows 11, Node 22.19, Docker Engine 29.1.3 in WSL2)
* Typecheck 0 errors · ESLint 0 problems · Prettier clean · `npm run build` pass.
* API tests: 61 passed + 1 skipped on in-memory MongoDB; **62/62 on the real MongoDB replica set + Redis containers** (twice in a row on the same database). Web unit 7/7.
* Playwright: **14/14 on dev servers and 14/14 on the Docker stack**; accessibility sweep **4/4 on both**.
* Docker smoke: 15/15 on its first run (re-run at the end of the work: see the delivery report).
* Dependency audit: 1 accepted high (zod).

## Not covered / not verified
No automated test for: IndexedDB failure, expired-refresh-during-offline, the S3 adapter, a real third-party SMTP provider, multi-instance operation, sign-out wiping offline data, Docker Desktop, Firefox/Safari, manual screen-reader use. The accessibility check is automated (axe) and cannot prove full WCAG conformance. Benchmarks were not re-run after the second iteration.

## Test-quality notes
* Tests found real defects (BUG-FIX-LOG): cold-room message loss, eviction race, refresh-reuse false positive, unlabeled form fields, mobile header squeeze, non-functional reconnect token update.
* Rate limiters and the auth cache are disabled in the test environment for determinism; dedicated tests re-enable the cache/leeway where behaviour matters.
