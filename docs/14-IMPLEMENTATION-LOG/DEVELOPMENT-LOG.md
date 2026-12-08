# Development log
All entries: date 2026-12-07 (one continuous working session; the exact order within the day was reconstructed from the session's tool history, not from timestamps). No git repository exists, so there is no commit history to cross-check.

| # | Phase | Work | Evidence |
|---|---|---|---|
| 1 | 0 Discovery | Directory contained only the 3 setup files; not a git repo; Node 22.19/npm 10.9 present; no Docker, MongoDB, Redis, pnpm | shell inspection |
| 2 | 3 Foundation | npm-workspaces monorepo (`apps/api`, `apps/web`, `packages/shared`), strict TS base config, `.gitignore`; shared roles/permissions/Zod schemas | `npm run typecheck` |
| 3 | 4 Backend | config/logger/errors/db/security/http core; Mongoose models + indexes; auth (argon2id, rotation, lockout, reset); workspaces/members/invitations/audit; projects; tasks (+domain logic); documents/versions; comments; notifications; files + storage adapters; search; dashboard; app wiring + health/metrics | 20 integration tests |
| 4 | 5-6 Real-time | Yjs persistence (log, compaction, snapshots, restore-as-CRDT-op), WebSocket gateway (auth, authz, viewer enforcement, rechecks, awareness, flush ack), presence store, events channel | 9 collab tests |
| 5 | 5 Frontend | design tokens, UI kit, shell, auth + onboarding, dashboard, projects, board/list/calendar/overview, task drawer, document editor, history, members, activity, notifications, search, settings, profile, landing, 404/error boundary | typecheck + build + E2E |
| 6 | 6 Offline | `lib/collab.ts` (IndexedDB + sync-state machine + ack), service worker, offline identity cache, access cache, read-only notice | `offline.spec.ts` |
| 7 | 8 Testing | API/collab/unit tests, Playwright E2E (7), web unit tests (7); debugging passes (BUG-FIX-LOG) | TEST-EXECUTION-LOG |
| 8 | 9 Audit | visual audit (screenshots), dependency audit, benchmarks + optimization, bisection | PERFORMANCE-REPORT |
| 9 | 10 Delivery | DevOps files (Docker/Compose/CI, unexecuted), cloud-setup script review, docs, API reference generator | this folder |

## Dependencies introduced
API: express, mongoose, zod, @node-rs/argon2, jsonwebtoken, helmet, cors, cookie-parser, express-rate-limit, pino, pino-http, ws, yjs, y-protocols, lib0, ioredis, multer, @aws-sdk/client-s3, mongodb-memory-server (also runtime fallback in non-production), tsx; dev: vitest, supertest, autocannon, typescript. Web: react, react-router-dom 7, @tanstack/react-query, zustand, react-hook-form, @hookform/resolvers, zod, TipTap v2 packages, yjs, y-websocket, y-indexeddb, lucide-react, tailwindcss 3; dev: vite, vitest, @testing-library/react, jsdom, @playwright/test.
`@aws-sdk/client-s3` is installed but the S3 adapter has never run (candidate for removal if S3 is not used).

## Git / authorship
No git repository was created or modified; no commits, remotes or pushes. No author metadata was written to any package.json.
