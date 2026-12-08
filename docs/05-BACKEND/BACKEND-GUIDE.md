# Backend source guide (apps/api)

Start at `src/server.ts` → `src/app.ts` → the module you care about. Endpoint list: `API-REFERENCE.md` (generated; `openapi.json` alongside). Request/response bodies are defined by the Zod schemas in `packages/shared/src/index.ts`.

## Request lifecycle
`request → request-id → pino-http → helmet → CORS → json(256kb) → cookies → metrics → /api rate limit → router → requireAuth → requireWorkspace(action) → wrap(handler) → errorHandler`. Handlers `throw HttpError`; `wrap` forwards rejections; `errorHandler` produces `{error:{code,message,details?,requestId}}` and never leaks stack traces (500 body is generic).

## Files
| File | Responsibility | Key exports | Notes / error handling / tests |
|---|---|---|---|
| `server.ts` | boot: connect DB, create HTTP server, attach collab, graceful shutdown on SIGINT/SIGTERM (flush derived text, close sockets, 10 s force-exit) | - | `unhandledRejection` logged |
| `app.ts` | wiring, health `/healthz`, readiness `/readyz` (503 if Mongo down), `/metrics` (Prometheus text), global limiter, mounts `/api/v1/*`, dev-only `/dev/mail` | `createApp()` | tested in `api.test.ts › observability` |
| `core/config.ts` | Zod-validated env; production refuses to start without Mongo URI + JWT secrets; dev generates ephemeral secrets | `config`, `loadConfig` | unit-tested |
| `core/db.ts` | connect; if no URI (non-prod) start in-memory replica set | `connectDb`, `disconnectDb` | |
| `core/http.ts` | `requireAuth`, `requireWorkspace`, `wrap`, `parse(zod)`, `asObjectId`, `errorHandler` | | the tenancy gate; covered by isolation tests |
| `core/security.ts` | argon2id, sha256, random tokens, JWT sign/verify | | unit-tested |
| `core/authcache.ts` | 5 s TTL cache for user-active/role lookups + invalidation | | ADR-0011; tested |
| `core/errors.ts`, `logger.ts`, `metrics.ts`, `mailer.ts`, `events.ts` | error classes; redacting logger; counters; mock mailer (in-memory outbox); in-process event bus | | |
| `models/index.ts` | all Mongoose schemas + indexes | | see DATABASE-DESIGN |
| `modules/auth.ts` | register/login/refresh/logout/me/prefs/change & reset password/verify email/sessions/deactivate | `authRouter` | rotation, lockout, reuse detection; tested |
| `modules/workspaces.ts` | workspaces CRUD, members, roles, ownership transfer (transaction), invitations, activity feed, audit feed, invitation accept | `workspaceRouter`, `invitationRouter` | escalation rules; tested |
| `modules/projects.ts` | project CRUD/archive, per-status counts + overdue | | |
| `modules/tasks.ts` + `tasks.domain.ts` | tasks CRUD, move, bulk, dependencies (cycle check), recurrence, my-tasks | `wouldCreateCycle`, `nextDueDate` | optimistic concurrency; unit + integration tests |
| `modules/documents.ts`, `doc-access.ts` | doc metadata, sharing, visibility, version list/preview/restore | `docAccess` | single access function for REST + WS |
| `collab/persistence.ts` | load, append, compact, snapshot, `applySnapshotTo`, `bin()` | | tested in `collab.test.ts` |
| `collab/server.ts` | WS upgrade auth, rooms, sync/awareness relay, flush ack, viewer enforcement, rechecks, events channel | `attachCollab`, `restoreIntoRoom` | cold-room buffering + eviction race fixes |
| `collab/presence.ts` | workspace presence (Redis sorted set or memory) | `presence` | Redis path untested |
| `modules/comments.ts` | comments, replies, mentions (members only), resolve, soft delete | | |
| `modules/notifications.ts` | list (keyset), read, read-all | | |
| `modules/files.ts`, `storage.ts` | upload validation, authorized download, quota; local + S3 adapters | | S3 untested |
| `modules/search.ts` | unified search with escaped regex + text index | | visibility-aware |
| `modules/dashboard.ts` | dashboard aggregate (8 parallel lean queries) | | |
| `modules/services.ts` | `recordActivity`, `audit`, `notify` (idempotent) | | failures logged, never break requests |
| `scripts/seed.ts` | demo data (dev only; refuses production) | | `npm run seed` (uses in-memory DB unless `MONGODB_URI` set) |

## Example walkthrough: moving a card
`POST /workspaces/:w/tasks/:t/move {status,position,version}` → `requireAuth` (JWT, cached active check) → `requireWorkspace('task.write')` (membership role from cache) → `move` handler loads the task *within the workspace*, runs `findOneAndUpdate({_id, workspace, version})` + `$inc` → on mismatch returns 409 + current task; else records an activity row → the UI had already moved the card optimistically and rolls back on error.

## Adding an endpoint (checklist)
Zod schema in `packages/shared` → route in the right module with `requireWorkspace(<action>)` → filter every query by `workspace` → add an isolation assertion in `api.test.ts` → run `node scripts/gen-api-docs.mjs`.


## Added in the second iteration
| Concern | File | How it works |
|---|---|---|
| Project permissions | `modules/project-access.ts` | `projectLevel(project, userId, workspaceRole)` -> none/view/edit/manage; `loadProjectFor()` (404 for hidden); `hiddenProjectIds()` and `nonEditableProjectIds()` scope lists and bulk writes. Documents consult it in `doc-access.ts`, so REST and the WebSocket gateway share one decision |
| Milestones | `modules/projects.ts` | CRUD under `/projects/:id/milestones`, progress counts aggregated from tasks; deleting clears `tasks.milestone` |
| Project members | `modules/projects.ts` | `PUT/DELETE /projects/:id/members`; target must be a workspace member; private projects keep >= 1 manager |
| Outbox + worker | `core/mailer.ts`, `core/worker.ts` | `sendMail()` only enqueues an `OutboxJob`; `processOne()` claims one job atomically (`findOneAndUpdate`, lock expiry recovers crashed workers), retries with exponential backoff (10 s ... 15 min), dead-letters after `maxAttempts` (5); `runReminders()` is idempotent via notification `dedupeKey` |
| SMTP | `core/mailer.ts` | `nodemailer` transport from `SMTP_*`; mock driver for dev/tests |
| Migrations | `core/migrate.ts` | ordered, once-only, recorded in `migrations`; run at API and worker boot |
| Profile / avatar | `modules/auth.ts` | `PATCH /auth/me` (Zod `profileSchema`), `POST/DELETE /auth/me/avatar`, `GET /users/:id/avatar` (self or shared workspace only) |
| Files | `modules/files.ts` | target authorization, atomic quota reservation, document images (images only); `purgeTargetData()` in `services.ts` cascades on delete |
| Presence | `collab/presence.ts` | `createPresence(redisUrl?)`; Redis sorted set with automatic fallback to memory |

Endpoints: 78 (see `API-REFERENCE.md`, regenerate with `node scripts/gen-api-docs.mjs`).
