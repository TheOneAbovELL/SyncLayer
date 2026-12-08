# SyncLayer - start here

> **Coming back after a while?** Read `17-FINAL-REPORTS/FINAL-HANDOVER.md` first: start, stop, health, logs, tests, backup and restore, as exact Windows commands. Full status: `17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md`.

## What it is, why, for whom
SyncLayer is a workspace where **documents, projects, tasks, comments and activity live together**, and where documents keep working **offline** and merge safely afterwards. Teams juggle separate tools and lose edits when connections drop; SyncLayer uses a CRDT (Yjs) so concurrent and offline edits merge without overwriting, shows an honest sync state, and keeps restorable version history. Users: individuals and teams with roles owner/admin/manager/member/guest. (Details: `01-PRODUCT/PRODUCT.md`.)

## How it works in one paragraph
React SPA ↔ Express API (`/api/v1`) + WebSocket gateway in one Node process ↔ MongoDB. Documents are Yjs CRDTs: clients keep a copy in IndexedDB, exchange binary updates over `/collab/:docId`, and the server appends them to a MongoDB log, compacts, snapshots, and acknowledges durability before the UI says "Synced with server". Tasks use optimistic concurrency. Every workspace query is tenant-filtered and role-checked server-side.

## Stack
TypeScript · React 18, Vite, React Router 7, TanStack Query, Zustand, Tailwind, TipTap, Yjs, y-indexeddb · Node 22, Express, Mongoose, `ws`, argon2id, Zod · MongoDB (replica set) · Redis (optional) · Vitest, Supertest, Playwright, autocannon.

## Run it
```
npm install
npm run dev:api      # :4000   (in-memory MongoDB when MONGODB_URI is empty)
npm run dev:web      # :5173
```
Or the full containerised stack (Mongo replica set, Redis, SMTP sink, worker, nginx): `node scripts/make-env.mjs`, then `powershell -ExecutionPolicy Bypass -File scripts\stack.ps1 start` (Windows + WSL engine) or `docker compose up -d --build --wait`. Open <http://localhost:18080>; see `15-OPERATIONS/DOCKER-GUIDE.md`.
Tests: `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e -w @synclayer/web`. More: `15-OPERATIONS/LOCAL-SETUP.md`, troubleshooting: `15-OPERATIONS/TROUBLESHOOTING.md`.

## Document map
| Area | Where |
|---|---|
| Product (vision, personas, requirements, competitors, limits) | `01-PRODUCT/PRODUCT.md` (stands in for PROJECT_VISION / PRODUCT_REQUIREMENTS / SRS) |
| Architecture + all diagrams | `02-ARCHITECTURE/ARCHITECTURE.md` |
| System-design interview guide (15 Q&A) | `03-SYSTEM-DESIGN/SYNCLAYER-SYSTEM-DESIGN-INTERVIEW-GUIDE.md` |
| Database | `04-DATABASE/DATABASE-DESIGN.md` |
| Backend source guide, API reference (generated), OpenAPI JSON | `05-BACKEND/` |
| Frontend + design system | `06-FRONTEND/FRONTEND-GUIDE.md` |
| Yjs / real-time deep dive | `07-REALTIME-COLLABORATION/YJS-AND-REALTIME-ENGINEERING.md` |
| Offline-first deep dive | `08-OFFLINE-SYNCHRONIZATION/OFFLINE-FIRST-ENGINEERING.md` |
| Security | `09-SECURITY/SECURITY.md` |
| Testing | `10-TESTING/TESTING-STRATEGY.md` |
| DevOps | `11-DEVOPS/DEVOPS.md` |
| Performance | `12-PERFORMANCE/PERFORMANCE-REPORT.md` (+ `raw/`) |
| ADRs | `13-ENGINEERING-DECISIONS/` |
| Journal, bug log, test log, traceability matrix | `14-IMPLEMENTATION-LOG/` |
| Operations | `15-OPERATIONS/` |
| Interview preparation (pitch, every topic, model answers) | `16-LEARNING-GUIDES/00-INTERVIEW-PREPARATION.md` |
| 20 learning guides | `16-LEARNING-GUIDES/` |
| **Master guide (PDF)**: everything, with demo and interview chapters | `17-FINAL-REPORTS/SyncLayer_v1.1.0_Master_Guide.pdf` |
| Final reports + screenshots | `17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md` (current), `FINAL-DELIVERY-REPORT.md` (first iteration) |
| v1.1 product analysis | `01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md` |
| Root: `README.md`, `KNOWN_LIMITATIONS.md`, `CHANGELOG.md`, `CONTRIBUTING.md` | repository root |

## Reading order - new developer
1. This page → 2. `ARCHITECTURE.md` → 3. `05-BACKEND/BACKEND-GUIDE.md` and `06-FRONTEND/FRONTEND-GUIDE.md` → 4. `YJS-AND-REALTIME-ENGINEERING.md` → 5. `OFFLINE-FIRST-ENGINEERING.md` → 6. `DATABASE-DESIGN.md` → 7. `SECURITY.md` → 8. `TESTING-STRATEGY.md` → 9. run the tests and read `api.test.ts` / `collab.test.ts` → 10. `KNOWN_LIMITATIONS.md`.

## Reading order - preparing for an SWE/SDE interview about this project
0. `16-LEARNING-GUIDES/00-INTERVIEW-PREPARATION.md` → 1. `PRODUCT.md` (be honest about differentiation) → 2. `SYNCLAYER-SYSTEM-DESIGN-INTERVIEW-GUIDE.md` → 3. `YJS-AND-REALTIME-ENGINEERING.md` (two-user walkthrough) → 4. ADR-0003/0004/0005/0008/0011 → 5. `BUG-FIX-LOG.md` (stories of what testing caught) → 6. `PERFORMANCE-REPORT.md` (what was measured vs not) → 7. learning guides 09-14 → 8. `KNOWN_LIMITATIONS.md` (know the gaps before the interviewer finds them).

## Codebase navigation
`apps/api/src/app.ts` is the table of contents of the backend; `apps/web/src/main.tsx` of the frontend; `packages/shared/src/index.ts` for roles/schemas; `apps/api/src/collab/*` and `apps/web/src/lib/collab.ts` for the flagship feature.
