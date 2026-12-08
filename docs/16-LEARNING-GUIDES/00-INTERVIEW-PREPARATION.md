# SyncLayer: interview preparation (explain it, defend it, know its limits)

Everything here describes code that exists in this repository. Where something is a plan rather than an implementation, it says **Next**. For numbers, quote only `docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md`, and say they were measured on one laptop.

---

## 1. The 60-second pitch
> SyncLayer is an offline-first collaborative workspace: documents, projects, tasks, comments and notifications in one product. Documents are Yjs CRDTs, so two people can edit at once or offline and their changes merge deterministically without a "conflict" dialog. Each client keeps its copy in IndexedDB, so a document opened once keeps working without a network, survives a browser refresh, and syncs when the connection returns. The UI only says "Synced with server" after the server acknowledges that the edits are durably stored. The backend is a TypeScript modular monolith: Express, MongoDB replica set, a WebSocket gateway, an optional Redis for presence, and a durable outbox worker for email and reminders. Multi-tenancy, roles and project-level permissions are enforced on the server for REST, WebSockets, search and background jobs. The whole stack runs in Docker Compose and is tested with Vitest, Supertest and Playwright, including a two-browser offline-merge test. Tasks also work offline, merging field by field and showing a real conflict to the user; deleted work goes to a trash; and accounts can use two-factor sign-in.

## 2. Why it exists (problem statement)
Teams split work across a docs tool and a task tool, and lose edits when a connection drops or two people save the same thing. SyncLayer's position: execution (tasks, milestones) and thinking (documents, comments) in one workspace, with **honest sync** (local vs sent vs stored are shown differently) and **no lost edits** (CRDT merge plus version history).

## 3. Architecture in one picture
```
Browser (React SPA, TanStack Query, Zustand, TipTap + Yjs, IndexedDB, service worker)
   |  HTTPS /api/v1 (REST, bearer JWT)      |  WSS /collab/:docId (Yjs sync)    |  WSS /events (presence, notifications)
   v                                         v                                   v
nginx (static SPA, CSP, reverse proxy) ───► Node 22 process: Express API + WebSocket gateway (one deployable, modules inside)
                                               |            |               |
                                         MongoDB rs0    Redis (optional:   Storage (local volume
                                         (all durable   presence only)     or S3)      
                                          state)
                                               ^
                                         worker process (same image): outbox → SMTP, due-date reminders
```

## 4. Topic-by-topic explanations

### MERN implementation
* **React 18 + Vite**. Routes are in `apps/web/src/main.tsx`, and the editor chunk is lazy-loaded. Server state lives in TanStack Query (cache, retries, invalidation). Client state (auth, theme, toasts) lives in small Zustand stores. Tailwind uses CSS-variable tokens, so dark mode is a class switch.
* **Express 4** with one router per module (`apps/api/src/modules/*`). Every request goes through a request id, pino logging, helmet, CORS allow-list, a 256 kB JSON cap, a rate limiter, auth, the workspace gate and Zod validation. All errors become `{error:{code,message,requestId}}`.
* **MongoDB through Mongoose 8**. A replica set is required because transactions are used (comment and notification fan-out, compaction, invitation accept).
* **Shared package** (`packages/shared`): roles, the `can(role, action)` table and every Zod schema. The server enforces them and the client uses the same table only to hide buttons.

### Modular monolith (ADR-0002)
One deployable, with modules by domain: auth, workspaces, projects, tasks, documents, comments, files, search, notifications, collab. Modules share one database and real transactions.
* **Why not microservices:** the domains share the tenant model and need ACID operations (for example, accepting an invitation creates a membership and consumes the token). Splitting early would mean distributed transactions and extra operational cost with no measured need.
* **What is already split:** the worker runs the same code with a different entry point, `worker-main.ts`. That is the first seam.
* **Next split if evidence appears:** the collab gateway, once its CPU or memory profile diverges from REST.

### MongoDB schema design
* Every tenant-owned collection carries `workspace`, and compound indexes lead with it (for example `{workspace, project, position, _id}` for the board). A test asserts that index's plan has no in-memory SORT.
* Documents are split into:
  * `docs`: metadata.
  * `docupdates`: an append-only Yjs update log, compacted every 200 updates.
  * `docsnapshots`: version history.

  Appending a small binary update avoids read-modify-write of a large document under concurrency.
* Tasks use **optimistic concurrency**: a `version` field, and an update carrying a stale version returns 409 with the current task.
* TTL indexes: notifications 90 days, activity 365 days, finished outbox jobs 7 days.
* Versioned migrations (`core/migrate.ts`, `migrations` collection) run once, in order, before the API serves traffic.

### Redis
Used only for **presence**: a sorted set per workspace scored by heartbeat time, with a TTL. It is deliberately not a source of truth. If Redis errors, presence falls back to process memory (tested). Rate limits and the auth cache are per process. Moving them to Redis is the first step toward multiple instances.

### WebSockets
Plain `ws`, not Socket.IO (ADR-0005), because Yjs has its own binary protocol.
* `/collab/:docId` checks the JWT and document access at upgrade (401/403), and re-checks access every 30 s (closes with 4403 on revoke).
* Limits: 2 MiB payload cap, 300 messages per second per socket, ping/pong liveness.
* `/events` carries presence and notification pushes.
* The access token is in the query string because browsers cannot set headers on a WebSocket. The app logger strips query strings.

### Yjs and CRDTs
* Every inserted character is an item with a unique id `(clientID, clock)` and left/right origins. YATA uses those to give concurrent inserts a total order. Merging is commutative, associative and idempotent: any delivery order and any duplicates give the same state (strong eventual consistency).
* Sync handshake:
  1. A peer sends its **state vector** ("what I have").
  2. The other side replies with exactly the missing updates.
* SyncLayer adds two message types:
  * **5 (flush/ack):** the server replies `ok=1` only after every pending database append for that socket has resolved.
  * **6 (read-only notice):** sent when a viewer's write is rejected.

### IndexedDB and the service worker
`y-indexeddb` stores each opened document as `synclayer-doc-<id>`. The service worker (`public/sw.js`) caches only the app shell (HTML and hashed assets), never API responses, so a reload while offline boots the app. Signing out deletes those databases.

### Offline synchronization: what is guaranteed
* **Works offline:** documents already opened on this device (edit, refresh, close the browser, reopen).
* **Tasks also work offline** (since 1.1): changes queue on the device and merge field by field on return (`lib/offline.ts`, `lib/merge.ts`); creates are idempotent.
* **Does not work offline:** comments, files, dependencies, links, bulk edits and settings.
* **Sync states:**
  * *Saved on this device*: in IndexedDB.
  * *Syncing*: sent over the socket.
  * *Synced with server*: acknowledged as durably stored.
  * *Pending sync*: unacknowledged local changes. The flag is also kept in localStorage, so it survives a refresh.
* **Proven by `e2e/offline.spec.ts`**, with two real browsers:
  1. Alice goes offline, edits and refreshes; the edit is still there.
  2. Bob edits online at the same time.
  3. Alice reconnects; both converge to identical text.
  4. A fresh browser profile with an empty IndexedDB loads the merged text from the server, after a full API restart when run against Docker.

### Conflict resolution
* **Documents:** no conflicts by construction (CRDT). Typing at the same position can interleave characters but never loses or reorders one user's keystrokes (asserted with a subsequence check). Semantic conflicts, such as two people rewriting one sentence, are for humans; version history with safe restore is the net.
* **Tasks:** optimistic concurrency (409 plus the server copy). The task drawer serializes its own saves so it never conflicts with itself.

### Background jobs and the outbox pattern
* Emails and reminders are rows in `outboxjobs`.
* The worker claims a job atomically: `findOneAndUpdate({status:'pending', runAt<=now} → processing, lockedUntil=now+60s})`.
* Failure retries with exponential backoff (10 s up to 15 min), and the job is dead-lettered after 5 attempts.
* A crashed worker's job is reclaimed when its lock expires.
* `dedupeKey` (unique) prevents enqueueing twice. Reminders are idempotent per assignee and due date, so changing the due date re-arms the reminder.
* **Delivery is at-least-once, not exactly-once:** a crash after SMTP accepted a message but before the job was marked done resends it. The worker container reports healthy only while its loop keeps touching a heartbeat file.

### Authentication
* Passwords: argon2id.
* Access token: a 15-minute JWT held in memory only, never in storage.
* Refresh token: a random 48-byte token stored as SHA-256, in an HttpOnly, SameSite=Strict, path-scoped cookie. It is **rotated on every use**. Reuse of an old token revokes the whole family (theft signal), with a 10 s leeway for two tabs refreshing at once.
* CSRF: the refresh endpoint requires an `X-Requested-With` header; every other call uses a bearer header, not cookies.
* Other protections: account lockout after 5 failures, password reset (single use, 1 h, revokes all sessions), email verification.

### RBAC and project permissions
* Workspace roles: owner > admin > manager > member > guest. Actions are in the `can()` table, and every route declares its action via `requireWorkspace('task.write')`.
* Project level is an overlay: private projects are invisible (404) to non-members. Project roles (manager, editor, viewer) can restrict anyone, and can grant read access to private projects, but cannot lift someone above their workspace ceiling (a guest cannot become an editor).
* The same `projectLevel` check is used by REST, the WebSocket gateway (documents inherit project visibility), search, dashboard, activity, bulk updates and file downloads.

### Tenant isolation
* Every query is filtered by `workspace`.
* IDs from the URL are always paired with the caller's workspace, so `/workspaces/A/tasks/<task of B>` gives 404.
* Non-members get 404 rather than 403, so workspace existence is not revealed.
* Tested by direct API calls across tenants, not just through the UI.

### Docker and deployment
* Compose services: mongo (replica set, healthy only as writable primary), redis (AOF), mailpit, api, worker (same image), web (nginx).
* Overlays: `docker-compose.s3.yml` adds a local S3-compatible server (RustFS) and switches storage to S3; `docker-compose.test.yml` exposes Mongo and Redis on loopback for integration tests.
* Images are multi-stage and run as a non-root user. `depends_on: service_healthy` orders startup. SIGTERM handlers give a 1-2 s graceful stop.
* Backups: `scripts/backup.sh` (oplog-consistent `mongodump` plus an uploads tarball plus checksums) and `scripts/restore.sh --verify` (restores into a scratch database and compares counts).

### Performance work (measured, not guessed)
`.lean()` reads, an index matching the board sort (guarded by an explain test), parallel queries, and a 5 s auth/membership cache took the task list from 31 to 78.5 rps on the original rig. Final-iteration numbers, measured through nginx on the Docker stack, are in the performance report with p50/p90/p97.5/p99, error counts and container CPU and memory.

### Scaling strategy (what you would say, honestly)
1. **Today:** one API process plus one worker. All durable state is in MongoDB, so adding API replicas works for REST, except that rate limits, the auth cache and collab rooms are per process.
2. **Step 1:** move rate limits and the auth cache to Redis; run N API replicas behind a load balancer.
3. **Step 2:** route `/collab/<docId>` by consistent hash so each document's room lives on one node, or relay updates between nodes over Redis pub/sub. Yjs idempotency makes duplicate persistence harmless.
4. **Step 3:** run several workers. The claim is already atomic (tested with concurrent claims in one process, not yet across containers).
5. **Step 4:** a MongoDB read replica for search and dashboards; shard by `workspace` when data outgrows a replica set.
6. Pre-signed S3 URLs plus a CDN if file traffic dominates.

### Trade-offs you should be able to defend
CRDT over OT (offline support without a central transform server) · `ws` over Socket.IO (protocol fit) · MongoDB outbox over BullMQ (no hard Redis dependency, one durability story) · in-process auth cache (measured gain; bounded staleness of 5 s) · strict CSP with inline styles allowed (React style props) · a visible task conflict over silent last-write-wins (the user decides).

---

## 5. Practice questions with model answers (grounded in this code)

**Q: Walk me through what happens when I type a character.**
TipTap's change goes into the Y.Doc, which emits a binary update. `y-indexeddb` persists it locally and the pending flag is set. The update is sent over `/collab/:id`. The server checks that the socket may write, applies the update to the room, broadcasts it to the other sockets and appends it to `docupdates`. The client sends message 5; when every append has resolved the server answers `[5, ok]`, and the badge turns "Synced with server".

**Q: The server crashes mid-edit. What is lost?**
Nothing that any client still has. Rooms rebuild from the log on the next connection. On reconnect the handshake re-sends whatever the server lacks, and unacknowledged edits are still in IndexedDB and still marked Pending. The weak spot: an update broadcast to others but not yet persisted exists only on clients until one of them reconnects.

**Q: How do you stop one tenant reading another's data?**
Several layers: JWT, then `requireWorkspace(action)` (membership and role), then a workspace filter on every query, then the project-level overlay, then per-document access checks that the WebSocket repeats every 30 s. The answer is 404, not 403. Tests call the API directly with mixed IDs.

**Q: How do you guarantee an email is sent exactly once?**
I do not claim exactly-once. Delivery is at-least-once with idempotent enqueue (`dedupeKey`) and an atomic claim. An email resent after a crash is the accepted failure mode; a lost email is not.

**Q: Two users drag the same task at the same time.**
Each PATCH carries `version`. The second write gets 409 with the current task, and the UI refetches. The board is never silently overwritten.

**Q: What would break first at 10x load?**
On the measured rig, database round-trips per request and the co-located MongoDB. Architecturally, per-process rate limits and collab rooms block horizontal scaling. I would measure first with `scripts/bench/*`, then apply the scaling steps above.

**Q: Why is the access token in the WebSocket URL? Isn't that insecure?**
Browsers cannot set headers on a WebSocket. The token lives 15 minutes, the app logger strips query strings, and the proxy should be configured to redact it too. The alternative is a one-time ticket endpoint (Next).

**Q: How did you find bugs?**
By running things for real, not by reading code. Examples from `BUG-FIX-LOG.md`:
* Messages dropped during a cold room load broke the first handshake.
* Task search returned 500 because `$text` and regex were combined in one `$or`.
* nginx was serving the SPA with no security headers (the `add_header` inheritance trap).
* Comment delete returned 500 because of a required body field.
* Parallel uploads could overshoot the storage quota.

**Q: What are the known gaps?**
* Comments and files need a connection.
* Single-instance collab rooms.
* Per-process rate limits.
* No antivirus scanning of uploads.
* Real cloud S3 and real SMTP providers untested (verified with RustFS and Mailpit).
* No manual screen-reader audit.
* GitHub Actions never run.

See `KNOWN_LIMITATIONS.md`.
