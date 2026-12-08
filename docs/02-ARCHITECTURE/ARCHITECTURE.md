# SyncLayer architecture (as implemented)

Everything below describes code that exists in this repository. Items that are designed but **not** implemented are marked *(proposed)*.

## 1. System context

```mermaid
flowchart LR
  U[Team member<br/>browser] -->|HTTPS REST + WebSocket| S[SyncLayer]
  S --> M[(MongoDB<br/>replica set)]
  S -.optional.-> R[(Redis)]
  S -.production.-> O[(S3-compatible<br/>object storage)]
  S -->|mock driver in dev| E[Email]
```

## 2. Containers

```mermaid
flowchart TB
  subgraph Browser
    SPA[React SPA<br/>apps/web] --- IDB[(IndexedDB<br/>Yjs updates)]
    SPA --- SW[Service worker<br/>app shell only]
  end
  subgraph API["API process (apps/api) - modular monolith"]
    REST[Express REST /api/v1]
    COL[Collab gateway<br/>ws /collab/:docId]
    EVT[Event gateway<br/>ws /events]
  end
  SPA -->|fetch + Bearer| REST
  SPA <-->|y-websocket protocol| COL
  SPA <-->|JSON: presence, notifications| EVT
  REST --> DB[(MongoDB)]
  COL --> DB
  EVT -.presence TTL.-> RD[(Redis or in-memory)]
```

There is **no separate worker process** in this version: notification creation is idempotent and runs in-request (see KNOWN_LIMITATIONS §3). Docker/Compose files exist but have not been executed.

## 3. Backend modules (apps/api/src)

```mermaid
flowchart LR
  app.ts --> modules
  subgraph modules
    auth; workspaces; projects; tasks; documents; comments; notifications; files; search; dashboard
  end
  modules --> core[core: config, http, security, errors, events, metrics, authcache]
  modules --> models
  documents --> collab[collab: persistence, server, presence]
  tasks --> tasks.domain[tasks.domain pure logic]
  modules --> services[services: activity, audit, notify]
```

Layering: `app.ts` (HTTP wiring) → `modules/*.ts` (route + application logic) → `models/` (Mongoose) with pure domain functions split out where testable (`tasks.domain.ts`, `doc-access.ts`, `packages/shared` permissions). Repositories are intentionally **not** a separate layer: Mongoose models already are the repository, and an extra wrapper would be abstraction without a second implementation (ADR-0002).

## 4. Authentication

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as MongoDB
  B->>A: POST /auth/login {email,password}
  A->>D: user + argon2id verify (lockout counters)
  A-->>B: accessToken (15 min, memory only) + HttpOnly SameSite=Strict refresh cookie
  B->>A: API call with Authorization: Bearer
  Note over B,A: access token expired
  B->>A: POST /auth/refresh (cookie + X-Requested-With)
  A->>D: rotate: mark old session revoked+rotatedAt, insert new
  A-->>B: new access token + new cookie
  Note over A: old token reused after 10 s leeway => whole family revoked
```

## 5. Authorization

Every workspace route runs `requireAuth` then `requireWorkspace(action)`: membership is read (cached ≤5 s, invalidated on change), the role is compared against the action table in `packages/shared`, and **every query also filters by `workspace`**. Non-members receive 404. Document access is a separate function (`modules/doc-access.ts`) shared by REST and the WebSocket gateway.

## 6. Real-time collaboration and persistence

```mermaid
sequenceDiagram
  participant A as Client A
  participant S as Collab gateway
  participant D as MongoDB (DocUpdate)
  participant B as Client B
  A->>S: WS upgrade /collab/:id?token (JWT verified, docAccess checked)
  S->>D: load update log -> Y.Doc (cold room only)
  S-->>A: SyncStep1 + awareness
  A->>S: SyncStep2 (local diff)
  A->>S: update (typing)
  S->>D: append DocUpdate (async, tracked in room.pending)
  S-->>B: broadcast update
  A->>S: msg 5 (flush request)
  S->>S: await room.pending
  S-->>A: [5, ok]  => client may show "Synced with server"
```

Compaction merges the update log into one row when `updateCount % 200 == 0`; automatic snapshots every 500 updates (30 kept); manual and pre-restore snapshots are kept. Restore applies the old content as a *new* CRDT transaction on the live room.

## 7. Offline synchronization

See `docs/08-OFFLINE-SYNCHRONIZATION/OFFLINE-FIRST-ENGINEERING.md`.

```mermaid
stateDiagram-v2
  [*] --> SavedLocal: IndexedDB loaded
  SavedLocal --> Syncing: socket open + state exchange
  Syncing --> Synced: server ack (msg 5, ok=1)
  Synced --> Pending: local edit while offline
  SavedLocal --> Pending: local edit while offline
  Pending --> Syncing: reconnect
  Syncing --> Failed: auth expired / read-only rejection
  Failed --> Syncing: sign in again
```

## 8. Notifications

Created by `notify()` (modules/services.ts) with a unique `dedupeKey` (e.g. `assign:<task>:<user>`), so re-running the same logical event cannot create a second row (delivery is at-least-once attempted, effectively-once stored). Preferences are checked first. After insert the in-process bus pushes a `notification` event to the user's open `/events` socket(s); the durable copy lives in MongoDB and is fetched with cursor pagination.

## 9. Deployment

```mermaid
flowchart LR
  CDN[CDN / nginx static web] --> LB[Load balancer, sticky by doc *proposed*]
  LB --> API1[API 1] & API2[API 2]
  API1 & API2 --> MG[(MongoDB replica set)]
  API1 & API2 --> RD[(Redis)]
  API1 & API2 --> S3[(Object storage)]
```
Implemented: single API process (+ optional Redis presence store). *Proposed*: multi-instance collab needs document-affine routing or a Redis relay (SYSTEM_DESIGN §scaling); not built.

## 10. Failure recovery

```mermaid
flowchart TD
  F1[WebSocket drops] --> C1[y-websocket reconnect with backoff; local edits keep going into IndexedDB; state exchange on reconnect]
  F2[API crash/restart] --> C2[Persisted DocUpdate log reloads room; clients reconnect and resend unacked diff]
  F3[Mongo write fails] --> C3[metrics.syncFailures++; ack returns ok=0; client stays Pending]
  F4[Redis down] --> C4[presence degrades silently; durable data unaffected]
  F5[Access token expired offline] --> C5[refresh on reconnect; if refresh rejected -> Failed state, edits stay on device]
```

## 11. Per-subsystem summary

| Subsystem | Location | Inputs | Outputs | Failure modes | Security boundary |
|---|---|---|---|---|---|
| Auth | `modules/auth.ts`, `core/security.ts` | credentials, refresh cookie | access token, cookie | brute force (lockout + limiter), token theft (rotation) | cookie scope `/api/v1/auth`, CSRF header |
| Tenancy | `core/http.ts requireWorkspace` | JWT, workspaceId | `req.membership` | stale cache ≤5 s | 404 for non-members |
| Tasks | `modules/tasks*.ts` | task DTOs | tasks, activity, notifications | version conflict → 409 | role `task.write`, workspace filter |
| Collab | `collab/*` | WS frames | Yjs updates, awareness | slow DB, room eviction races (fixed) | JWT + `docAccess` at upgrade and every 30 s |
| Files | `modules/files.ts`, `storage.ts` | multipart | stored object | spoofed MIME, quota | magic-byte check, authorized download only |


## Update (second iteration): worker, outbox, SMTP, project permissions
* A **worker** now exists. `OutboxJob` (MongoDB) is a durable queue; `core/worker.ts` claims, retries with backoff and dead-letters; the same loop also generates due-date reminders. It runs embedded in the API (`WORKER_ENABLED=true`, default for dev) or as the `worker` compose service (`worker-main.ts`). Statements elsewhere in this document that "no worker process exists" describe the first iteration.
* Email goes API -> outbox -> worker -> SMTP (`nodemailer`; Mailpit in compose).
* Compose topology: `web (nginx) -> api -> mongo (rs0) / redis`, `worker -> mongo / smtp`.
* Authorization now has two layers: workspace role (`requireWorkspace(action)`) and project level (`project-access.ts`); documents inherit project visibility in `docAccess`.
* Migrations run before the API/worker serves traffic (`core/migrate.ts`).
