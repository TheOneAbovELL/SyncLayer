# Database design (MongoDB via Mongoose)

Source of truth: `apps/api/src/models/index.ts`. All collections are tenant-scoped by a `workspace` ObjectId except `users`, `sessions`, `notifications` (user-scoped) and the Yjs collections (scoped through `doc`).

## Collections
| Collection | Purpose | Key fields | Indexes (and the query each serves) | Retention |
|---|---|---|---|---|
| `users` | accounts | `email` (unique, lowercase), `passwordHash` (`select:false`, argon2id), `failedLogins`, `lockedUntil`, `prefs`, `active` | `{email:1}` unique - login | until deactivated; no hard delete implemented |
| `sessions` | refresh-token rows (rotation family) | `user`, `family`, `tokenHash` (sha256, unique), `revoked`, `rotatedAt`, `expiresAt` | `{tokenHash}` unique - refresh lookup; `{user,revoked}` - session list; **TTL** `{expiresAt}` - auto-purge | 30 days (TTL) |
| `workspaces` | tenants | `owner`, `brandColor`, `storageUsed` | _id | until owner deletes |
| `memberships` | user↔workspace role | `workspace`,`user`,`role` | `{workspace,user}` unique - every authorization check; `{user}` - "my workspaces" | with workspace |
| `invitations` | pending invites | `email`, `role`, `tokenHash` (unique), `status`, `expiresAt` | `{workspace,status}`; `{email,status}` - "my invitations"; `{tokenHash}` unique | expired rows are ignored by queries; purged by TTL (gap) |
| `projects` | | `status`, `priority`, dates, `archived`, `visibility` workspace/private, `members[{user,role}]` (bounded by workspace size) | `{workspace,archived,updatedAt:-1}` - project list | with workspace |
| `tasks` | | `project`, `status`, `assignee`, `dueDate`, `labels`, `parent`, `dependsOn[≤25]`, `position`, `version` | `{workspace,project,status,position}` - board columns; `{workspace,project,position,_id}` - default order, **no in-memory sort**; `{workspace,assignee,dueDate}` - "my tasks"/overdue; text `{title,description}` | with workspace |
| `docs` | document metadata | `owner`, `visibility`, `sharedWith[≤100]`, `plainText` (derived), `updateCount` | `{workspace,updatedAt:-1}` - library; text `{title,plainText}` | until deleted |
| `docupdates` | append-only Yjs log | `doc`, `update` (Buffer) | `{doc,createdAt:1}` - replay in order | compacted to 1 row per 200 updates |
| `docsnapshots` | version history | `doc`, `state` (Buffer), `text`, `kind` auto/manual/pre-restore, `author` | `{doc,createdAt:-1}` | auto: newest 30; others kept |
| `comments` | task/document comments | `targetType`,`targetId`,`parent`,`mentions`,`resolved`,`deleted` | `{workspace,targetType,targetId,createdAt}` - thread load; text `{body}` | soft-deleted (body blanked) |
| `notifications` | in-app | `user`,`type`,`read`,`dedupeKey` | `{user,read,createdAt:-1}` - inbox/unread; `{dedupeKey}` unique sparse - idempotency | purged by TTL (gap) |
| `activities` | user-facing feed | `actor`,`verb`,`summary`,`project` | `{workspace,createdAt:-1}`; `{workspace,project,createdAt:-1}` | purged by TTL (gap) |
| `audits` | security audit trail | `action`,`actor`,`target`,`meta`,`ip` | `{workspace,createdAt:-1}` | permanent; mutation hooks throw |
| `milestones` | delivery targets inside a project | `workspace`,`project`,`name`,`dueDate`,`completed`,`completedAt` | `{workspace,project,dueDate}`; tasks reference it via `tasks.milestone` (index `{workspace,milestone}`) | with project / cleared from tasks on delete |
| `outboxjobs` | durable job queue (email delivery) | `type`,`payload`,`status` pending/processing/done/dead,`attempts`,`runAt`,`lockedUntil`,`lastError`,`dedupeKey` | `{status,runAt}` - claim; `{dedupeKey}` unique sparse - idempotent enqueue; TTL on `doneAt` | done: 7 days; dead: kept for inspection |
| `migrations` | applied schema migrations | `name` (unique), `appliedAt` | unique name | permanent |
| `files` | upload metadata | `storageKey`, `mime`, `size`, `uploader` | `{workspace,targetType,targetId}` | with file |

Embedding vs referencing: arrays embedded only when small and bounded (`dependsOn ≤25`, `sharedWith ≤100`, `labels ≤20`); everything that grows (comments, updates, activity, snapshots) is a separate collection. Document text is **not** embedded in `docs`: Yjs state lives in `docupdates/docsnapshots`, `plainText` is a derived copy used only for search.

## Tenant isolation
1. Route middleware (`requireWorkspace`) proves membership and role.
2. Every service query includes `workspace` in its filter (tests prove cross-workspace id pairing returns 404).
3. Non-members get 404 (not 403).
4. `docAccess` additionally enforces per-document visibility/sharing, shared by REST and WebSocket.
Not enforced at the database level (no per-tenant DB or row-level policy); a missed `workspace` filter in new code would leak - the isolation test suite is the safeguard.

## Concurrency control
* Tasks: optimistic concurrency with a `version` integer; `PATCH`/`move` use `findOneAndUpdate({_id, workspace, version})` then `$inc`. A stale writer gets **409** with the current document. Test: four simultaneous writers → exactly one 200.
* Invitations: atomic claim `findOneAndUpdate({tokenHash,status:'pending'}) → accepted`; concurrent accepts cannot both win.
* Documents: no locks - CRDT merge.
* Notifications: unique `dedupeKey` makes duplicate processing a no-op (E11000 swallowed).

## Transactions
Used where two writes must succeed together: workspace + owner membership (`POST /workspaces`), ownership transfer, and Yjs compaction (insert merged row + delete old rows). Require a replica set; the dev server and tests use a one-node in-memory replica set; production **must** run a replica set (`MONGODB_URI` with `replicaSet`).

## Pagination
Keyset (`before=<_id>`, `_id < cursor`, sort `_id desc`) for activity and notifications; offset (`page`,`limit`≤500) for the task list because it supports arbitrary sorts. Every list endpoint caps `limit` (no unbounded queries).

## Search
MongoDB text indexes on tasks/docs/comments plus case-insensitive escaped regex for prefix/substring matching (user input is regex-escaped). Regex on `plainText` is a collection scan within the workspace filter; acceptable at small scale, an obvious first scaling limit (a dedicated search engine is *not* justified by measurement yet).

## Diagram
```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : has
  WORKSPACE ||--o{ MEMBERSHIP : has
  WORKSPACE ||--o{ PROJECT : owns
  PROJECT ||--o{ TASK : contains
  TASK }o--o{ TASK : dependsOn
  WORKSPACE ||--o{ DOC : owns
  DOC ||--o{ DOCUPDATE : log
  DOC ||--o{ DOCSNAPSHOT : versions
  TASK ||--o{ COMMENT : thread
  DOC ||--o{ COMMENT : thread
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ SESSION : refresh
  WORKSPACE ||--o{ ACTIVITY : feed
  WORKSPACE ||--o{ AUDIT : trail
```


## Changes in the second iteration
* `users`: `bio`, `avatarKey`/`avatarMime` (blob in the storage driver, served only to the user and to people sharing a workspace), `prefs.notifyReminders`, `prefs.emailNotifications`.
* `projects`: `visibility` and `members`; effective access is computed by `projectLevel()` (owners/admins always manage; explicit project role first; then private=hidden or workspace role). Every project/task/comment/file/document path goes through it; `hiddenProjectIds()` filters lists, search, dashboard, activity.
* `tasks.milestone` (must belong to the same project; checked on write).
* `notifications` expire after 90 days and `activities` after 365 days (TTL indexes, synced at boot). Audit rows never expire.
* Migrations: `apps/api/src/core/migrate.ts` runs before the API/worker accepts work. Applied names are stored in `migrations`; a failing migration is not recorded and is retried on the next boot. Never edit an applied migration; add a new one.

## Added in 1.1 (migration `0005-v1.1-trash-links-idempotency`)
* **`trashes`**: deleted tasks and documents (`kind`, `refId` unique, `data` = the raw record, `dependents`, `purgeAt`). Related comments, files and history stay in their own collections under the same id until restore or purge.
* **`tasks.docs`**: linked document ids (at most 20); index `{workspace, docs}`.
* **`tasks.clientId`**: idempotency key for offline creates; unique partial index `{workspace, clientId}`.
* **`users`**: `totpEnabled`, `totpSecret` (encrypted), `totpLastStep`, `recoveryCodes` (hashed).
