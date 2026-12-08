// Generates docs/16-LEARNING-GUIDES/*.md from the structured content below. Run: node scripts/gen-learning-guides.mjs
import fs from 'node:fs';
const G = [
  ['01', 'codebase-walkthrough', 'Understanding the SyncLayer codebase',
    'A monorepo is several packages in one repository sharing tooling: here `apps/api`, `apps/web`, `packages/shared`.',
    'You will revisit this code months from now; a map of "where does X happen" saves hours.',
    'Browser → `web/src/main.tsx` routes → pages call `lib/api.ts` → `/api/v1/*` handled in `api/src/app.ts` → `modules/*` → Mongoose `models/index.ts`. Documents additionally use `lib/collab.ts` ↔ `collab/server.ts`. Roles/permissions/Zod schemas are shared from `packages/shared/src/index.ts`.',
    '`apps/api/src/server.ts`, `app.ts`, `apps/web/src/main.tsx`, `packages/shared/src/index.ts`',
    '`npm install`, `npm run dev:api`, `npm run dev:web`; follow one request in the browser network tab, e.g. moving a card (`POST …/tasks/:id/move`).',
    '`npm test` then read `api.test.ts` top to bottom - it is an executable tour of the rules.',
    'Editing a TS file in `packages/shared` and forgetting both apps consume it; assuming a UI check is security (it is not).',
    'Where is authorization enforced for a workspace route? What does the shared package buy you?', 'Split modules into smaller files; add ESLint boundaries to forbid cross-module imports.'],
  ['02', 'mern-architecture', 'Understanding the MERN architecture',
    'MongoDB (data), Express (HTTP), React (UI), Node (runtime). Here all TypeScript.',
    'Brief requirement, and one language end-to-end lets validation (Zod) be shared.',
    'React SPA talks JSON to Express; Express uses Mongoose to MongoDB; extra: WebSockets for collaboration, Yjs for documents.',
    '`apps/api/package.json`, `apps/web/package.json`, ADR-0001', 'Run both dev servers; open the Network tab.', '`npm run build` compiles both; `npm run e2e -w @synclayer/web` drives the whole stack.',
    'Treating MongoDB as schemaless (we use schemas + indexes); putting business rules only in React.', 'Why Express over NestJS here? Why is the API a modular monolith?', 'Introduce a service layer where logic is reused across modules.'],
  ['03', 'react-typescript', 'React and TypeScript application structure',
    'Components are functions of state; TypeScript checks shapes at compile time.',
    'A collaborative UI has lots of async state; types prevent mismatches with the API.',
    'Server state in TanStack Query (cache, invalidation); local UI state in `useState`; global state only for auth/toasts (Zustand). Pages in `pages/`, primitives in `components/ui.tsx`.',
    '`web/src/pages/work.tsx`, `lib/api.ts`, `lib/store.ts`, `components/ui.tsx`', '`npm run dev:web`; open a project board.', '`npm run typecheck -w @synclayer/web`; `npm test -w @synclayer/web` (RTL).',
    'Copying server data into `useState` (stale); forgetting query invalidation after a mutation; `any` creeping in (there are some).', 'How does optimistic board movement roll back?', 'Replace `any` with generated API types from the OpenAPI file.'],
  ['04', 'express-lifecycle', 'Express middleware and request lifecycle',
    'A request flows through an ordered chain of middleware; the first to respond ends it; errors skip to the error handler.',
    'Security headers, auth, validation and logging must run in the right order for every route.',
    '`app.ts`: request-id → pino-http → helmet → CORS → body parser → cookies → metrics → rate limit → routers; per-route `requireAuth`, `requireWorkspace(action)`, `wrap(handler)`; failures throw `HttpError` → `errorHandler`.',
    '`app.ts`, `core/http.ts`, `core/errors.ts`', 'Call `GET /healthz` and an authenticated route with curl and compare headers.', '`api.test.ts › observability`, isolation tests.',
    'Putting auth after a route; forgetting `wrap` so a rejected promise hangs the request; leaking stack traces.', 'Why do non-members get 404 instead of 403?', 'Add per-route latency histograms.'],
  ['05', 'mongodb-mongoose', 'MongoDB schema design with Mongoose',
    'Documents vs rows; embed small bounded data, reference growing data; indexes mirror queries.',
    'Tasks, comments, updates grow without bound; tenant-scoped queries must be fast.',
    'One collection per domain concept; compound indexes start with `workspace`; optimistic concurrency with a `version` field; transactions for multi-write operations.',
    '`models/index.ts`, `04-DATABASE/DATABASE-DESIGN.md`', 'Seed data, then inspect with `mongosh` if you run a real MongoDB.', '`api.test.ts › query performance guards` asserts index usage via `explain`.',
    'Unbounded arrays in hot documents; missing `workspace` in a filter (cross-tenant leak); forgetting that transactions need a replica set.', 'Why is Yjs state not embedded in the document row?', 'Migration scripts; TTL/purge jobs for activity and notifications.'],
  ['06', 'redis', 'Redis and caching',
    'In-memory key-value server good for ephemeral shared state.',
    'Presence ("who is online") is ephemeral and shared across API instances.',
    'Optional: with `REDIS_URL`, presence uses a sorted set `presence:{workspace}` scored by last heartbeat and trimmed by age; otherwise a Map. Separately an *in-process* 5 s cache avoids repeated auth lookups.',
    '`collab/presence.ts`, `core/authcache.ts`, ADR-0006, ADR-0011', 'Set `REDIS_URL=redis://localhost:6379` (needs Redis) and open two browsers in a workspace.', 'Redis path is **not tested** here (no Redis available); the memory path is exercised by the app.',
    'Treating Redis as the source of truth; caching authorization without invalidation.', 'What breaks if Redis dies? (Only presence.)', 'Shared rate limiting, pub/sub relay for multi-instance collab.'],
  ['07', 'background-workers', 'Background workers',
    'Work that should not block a request (emails, reminders, indexing) runs in a separate worker from a durable queue.',
    'Notifications and due-date reminders are natural jobs.',
    '**Not built.** Today notification creation is in-request but idempotent (`dedupeKey`), the one property a queue would need anyway. The design to add: outbox collection + BullMQ worker with retries, backoff, DLQ.',
    '`modules/services.ts notify`', 'n/a', '`api.test.ts › assignment creates exactly one notification`',
    'Claiming exactly-once delivery; doing slow work inside request handlers.', 'How do you prevent duplicate jobs?', 'Build the worker + reminder scheduler; add job metrics.'],
  ['08', 'websocket-architecture', 'WebSocket architecture',
    'A persistent bidirectional connection; needs its own auth, limits, heartbeats and reconnection.',
    'Live co-editing and push notifications cannot use request/response.',
    'HTTP server `upgrade` event → verify JWT → authorize document → hand to `ws`. Two endpoints: `/collab/:docId` (binary Yjs) and `/events` (JSON presence + notifications). Ping/pong every 30 s, 2 MiB frame cap, 300 msgs/s cap, access re-check every 30 s.',
    '`collab/server.ts`, `lib/collab.ts`, `lib/hooks.ts useEvents`', 'Open DevTools → Network → WS while editing.', '`collab.test.ts` (401/403, viewer, awareness).',
    'Authenticating after upgrade; no backpressure/limits; assuming one server instance.', 'How would you scale this to many instances?', 'Document-affine routing or Redis relay; per-IP connection caps.'],
  ['09', 'crdt-fundamentals', 'CRDT fundamentals',
    'Data types whose replicas can be merged in any order and still converge (commutative, associative, idempotent).',
    'Offline + concurrent editing without a central lock.',
    'Every character has an ID (client, clock) and an origin; concurrent inserts are ordered deterministically.',
    '`docs/07-REALTIME-COLLABORATION/YJS-AND-REALTIME-ENGINEERING.md`', 'Run the two-client script in `collab.test.ts` and print both docs.', '`collab.test.ts › concurrent edits … converge`',
    'Assuming CRDT = semantic merge (it is structural); expecting simultaneous typing at one position to stay contiguous.', 'CRDT vs OT?', 'Sub-documents, GC tuning.'],
  ['10', 'yjs-implementation', 'Yjs implementation in SyncLayer',
    '`Y.Doc` + shared types + update encoding + state vectors + awareness.',
    'The collaboration engine.',
    'Server room per document holds a `Y.Doc` loaded from the `docupdates` log; updates are appended and broadcast; compaction merges rows; restore applies a snapshot as a new transaction.',
    '`collab/persistence.ts`, `collab/server.ts`, `lib/collab.ts`', 'Edit in two browsers.', '`collab.test.ts` (9 tests), e2e.',
    'Mutating `Y.Doc` on the server without an origin; deleting rows during compaction that you did not read.', 'What happens on server crash?', 'Write-ahead before fan-out; snapshot-as-replay-base.'],
  ['11', 'offline-first', 'Offline-first architecture',
    'Local storage is the primary copy; the network synchronizes it.',
    'Users on bad connections must not lose work.',
    'IndexedDB (y-indexeddb) + service-worker shell + pending flag + server ack; three-layer state model.',
    '`lib/collab.ts`, `public/sw.js`, `08-OFFLINE-SYNCHRONIZATION/OFFLINE-FIRST-ENGINEERING.md`', 'DevTools → Offline, type, refresh, go online.', '`e2e/offline.spec.ts` (production build).',
    'Showing "saved" when only local; caching authenticated API data in a service worker.', 'What does "synced" mean here?', 'Offline write queue for tasks; retry UI after auth expiry.'],
  ['12', 'concurrent-editing', 'Concurrent editing patterns',
    'Three strategies used here: CRDT (documents), optimistic concurrency (tasks), atomic claim (invitations).',
    'Different data needs different conflict handling.',
    'Tasks: `findOneAndUpdate({_id, workspace, version})` + `$inc`, 409 with current state. Invitations: `findOneAndUpdate(status: pending → accepted)`. Documents: Yjs merge.',
    '`modules/tasks.ts`, `workspaces.ts`, `collab/*`', 'Open the same task in two tabs and edit both.', '`api.test.ts › two simultaneous writers: exactly one wins`.',
    'Read-modify-write without a version check; using CRDT for data that needs invariants.', 'Which strategy would you pick for a counter?', 'Field-level merges for tasks.'],
  ['13', 'auth-security', 'Authentication and session security',
    'Prove identity once, then carry short-lived proof; make theft and replay hard.',
    'Accounts and workspaces are the trust boundary.',
    'argon2id; 15-min JWT in memory; rotating 30-day refresh cookie (HttpOnly, SameSite=Strict, path-scoped, hashed server side); reuse detection with leeway; lockout; CSRF header on refresh.',
    '`modules/auth.ts`, `core/security.ts`, `lib/api.ts`, ADR-0008', 'Log in and inspect cookies in DevTools.', 'api tests (auth block).',
    'Storing JWTs in localStorage; unlimited refresh reuse; user enumeration via error messages.', 'Why a leeway window?', 'MFA, key rotation, email-verification gates.'],
  ['14', 'multi-tenant', 'Multi-tenant authorization',
    'One deployment serving many organizations whose data must never mix.',
    'Workspaces are tenants; users belong to several.',
    'Membership gate + role table + `workspace` filter on every query + per-document access + 404 for outsiders.',
    '`core/http.ts`, `doc-access.ts`, `shared/src/index.ts`', 'Call an API with a token from a non-member.', '`api.test.ts › multi-tenant isolation`',
    'Trusting ids from the client; forgetting the tenant filter in a new query; leaking existence via 403.', 'How would you enforce tenancy automatically?', 'Query helper that injects the tenant, CI lint rule.'],
  ['15', 'system-design', 'System design and scalability',
    'Capacity, bottlenecks, failure modes, trade-offs.',
    'The brief asks for a growth path; interviews ask for reasoning.',
    'See `03-SYSTEM-DESIGN/…INTERVIEW-GUIDE.md`; implemented: single instance; designed: document-affine gateway, Redis relay, workers.',
    'ARCHITECTURE.md, SYSTEM-DESIGN guide', 'Run the benchmarks.', 'PERFORMANCE-REPORT (single machine only).',
    'Claiming scalability without measurements.', 'Pick any of the 15 questions in the guide.', 'Load test on real hardware.'],
  ['16', 'testing', 'Testing architecture',
    'Pyramid: unit, integration with real dependencies, E2E in a real browser.',
    'Collaboration and tenancy bugs hide behind mocks.',
    'Vitest + Supertest against an in-memory MongoDB replica set; WebSocket tests with real Yjs clients; Playwright with two browser contexts; offline test on the production build.',
    '`apps/api/test/*`, `apps/web/e2e/*`, ADR-0010', '`npm test`; `npm run e2e -w @synclayer/web`.', 'That is the guide.',
    'Over-specified assertions (see BUG-FIX-LOG #9); sharing module state between test files.', 'What did each layer catch?', 'ESLint, axe, multi-browser, chaos tests.'],
  ['17', 'docker-ci', 'Docker and CI/CD',
    'Containers package the runtime; CI runs checks on every push.',
    'Reproducible environments and gated changes.',
    'Dockerfiles + Compose + nginx proxy rules + a CI workflow with no deploy step. **None executed here.**',
    '`infrastructure/docker/*`, `docker-compose.yml`, `.github/workflows/ci.yml`', '`docker compose up --build` (needs Docker).', 'Not verified.',
    'Baking secrets into images; forgetting WebSocket upgrade headers in the proxy.', 'How do health checks drive rollouts?', 'Run them; add image scanning.'],
  ['18', 'observability', 'Observability',
    'Logs, metrics, traces to answer "what is the system doing?".',
    'Sync failures must be visible before users complain.',
    'Structured redacted logs with request ids; `/healthz`, `/readyz`, `/metrics` incl. `sync_failures_total`.',
    '`core/logger.ts`, `core/metrics.ts`, `app.ts`', '`curl localhost:4000/metrics`.', '`api.test.ts › observability`',
    'Logging tokens/passwords; alerting on averages only.', 'Which metric tells you data is at risk?', 'Histograms, tracing, Sentry.'],
  ['19', 'performance', 'Performance optimization',
    'Measure, find the bottleneck, change one thing, re-measure.',
    'Prevent guessing.',
    'Benchmarks in `scripts/bench`; index + lean + cache improved the task list from 31 to 78.5 rps on one rig; remaining gap analysed, not removed.',
    'PERFORMANCE-REPORT, PERFORMANCE-OPTIMIZATION-LOG', '`node scripts/bench/bench-api.mjs`', 'The `explain` guard test.',
    'Trusting a benchmark without checking `non2xx` (BUG #7).', 'How would you find the remaining bottleneck?', 'CPU profiles, separate DB host.'],
  ['20', 'security-engineering', 'Security engineering',
    'Threat-model, defend in depth, test the defenses.',
    'Multi-tenant collaboration holds sensitive data.',
    'See SECURITY.md: validation, RBAC, isolation tests, file checks, headers, rate limits, audit trail, dependency audit that found an open redirect.',
    'SECURITY.md', 'Run the isolation tests.', 'api tests + web `safeNext` test.',
    'Fixing only what the scanner names (we also audited our own usage).', 'What gaps remain?', 'Pen test, MFA, tamper-evident audit.'],
];
fs.mkdirSync('docs/16-LEARNING-GUIDES', { recursive: true });
for (const [n, slug, title, concept, why, how, files, run, test, mistakes, q, fut] of G) {
  fs.writeFileSync(`docs/16-LEARNING-GUIDES/${n}-${slug}.md`,
`# ${n}. ${title}

## The concept
${concept}

## Why SyncLayer needs it
${why}

## How it works / how SyncLayer implements it
${how}

## Source files
${files}

## How to run it
${run}

## How to test it
${test}

## Common mistakes
${mistakes}

## Interview questions
- ${q}

## Possible improvements
${fut}
`);
}
console.log(G.length + ' guides written');
