# Feature traceability matrix
Status vocabulary: **Verified** = automated functional test through real behaviour (API/WebSocket/browser) passed on 2026-12-07 · **Tested** = automated test covers the core logic but not the whole user path · **Implemented** = code exists, built and typechecked, no dedicated automated functional test · **Not Implemented**. (*Planned/In Progress/Blocked* are unused: nothing is left half-way.)
Test file shorthand: `api` = `apps/api/test/api.test.ts`, `collab` = `collab.test.ts`, `unit` = `unit.test.ts`, `e2e` = `apps/web/e2e/*`, `webunit` = `apps/web/src/components/ui.test.tsx`. Source root `apps/api/src/`, web `apps/web/src/`. Endpoint details: `docs/05-BACKEND/API-REFERENCE.md`.

| ID | Requirement | Source | Collections | Tests | Status |
|---|---|---|---|---|---|
| AUTH-1 | Register, login, logout, protected routes | `modules/auth.ts`, `web pages/auth.tsx` | users, sessions | api (auth), e2e registration/login | **Verified** |
| AUTH-2 | Refresh rotation, reuse detection, concurrency leeway | `modules/auth.ts` | sessions | api ×3 | **Tested** |
| AUTH-3 | Lockout + rate limiting | `modules/auth.ts` | users | api lockout (limiter itself disabled in tests; 429 observed manually) | **Tested** (lockout) / Implemented (limiter) |
| AUTH-4 | Password reset, change password (revokes sessions) | `modules/auth.ts` | users, sessions | api (reset); account.test (change revokes refresh, reset single-use, no enumeration) | **Tested** |
| AUTH-5 | Email verification, session list/revoke, deactivation, prefs | `modules/auth.ts`, `pages/misc.tsx Profile` | users, sessions | account.test (verify token single-use, revoke own session only, deactivation blocks login/refresh/API); docker-smoke (verification mail over SMTP) | **Tested** |
| AUTH-6 | Profile picture + bio + preferences | `auth.ts` (`/auth/me`, `/auth/me/avatar`, `/users/:id/avatar`), `pages/misc.tsx Profile`, `Avatar` | users | features.test (avatar, profile) ✓; e2e profile picture ✓ (dev + Docker) | **Verified** |
| AUTH-7 | Real email delivery (configurable SMTP, durable outbox) | `core/mailer.ts`, `core/worker.ts` | outboxjobs | features.test (retry, dead-letter, crash recovery, concurrency) ✓; docker-smoke: register email delivered over SMTP to Mailpit ✓; invitation tokens read from Mailpit by e2e on the Docker stack ✓ | **Verified** against Mailpit; real provider untested |
| WS-1 | Create/list workspaces, switch | `modules/workspaces.ts`, `Shell.tsx` | workspaces, memberships | api, e2e onboarding | **Verified** (switch UI: Implemented) |
| WS-2 | Invitations (create, accept, bind to email, single use, expiry) | `modules/workspaces.ts` | invitations | api ×2 | **Tested** |
| WS-3 | Roles, RBAC, escalation limits, member removal, ownership transfer | `modules/workspaces.ts`, `shared` | memberships | api RBAC ✓; removal ✓ (cache test); transfer ✗ | Tested / transfer Implemented |
| WS-4 | Tenant isolation | `core/http.ts` + all modules | all | api isolation (12 routes), e2e permission | **Verified** |
| WS-5 | Settings, branding colour, deletion | `modules/workspaces.ts`, `pages/misc.tsx` | workspaces (+cascade) | none | Implemented |
| PRJ-1 | Project CRUD, archive, stats | `modules/projects.ts` | projects | e2e (create/view) | Tested (archive UI: Implemented) |
| PRJ-2 | Board, list, calendar, overview views | `pages/work.tsx` | tasks | e2e board/list/overview; calendar none | Verified (board/list/overview) / Implemented (calendar) |
| PRJ-3 | Project members / project-level permissions (private projects, manager/editor/viewer) | `project-access.ts`, `projects.ts`, `ProjectPanels.tsx (Access)` | projects.members | features.test ✓ (404 everywhere, search/dashboard/activity/doc leak checks, bulk scope); e2e private project ✓ | **Verified** |
| PRJ-4 | Milestones (CRUD, task assignment, progress) | `projects.ts`, `ProjectPanels.tsx (Milestones)`, task drawer | milestones, tasks.milestone | features.test ✓; e2e milestones ✓ | **Verified** |
| TSK-1 | Task CRUD, status, priority, due, assignee | `modules/tasks.ts` | tasks | api, e2e | **Verified** |
| TSK-2 | Drag-and-drop + keyboard move with optimistic update | `pages/work.tsx Board` | tasks | e2e ×2 | **Verified** |
| TSK-3 | Optimistic concurrency (409) | `modules/tasks.ts` | tasks | api ×2 | **Tested** |
| TSK-4 | Dependencies with cycle prevention | `tasks.domain.ts`, `tasks.ts` | tasks | unit, api | **Tested** |
| TSK-5 | Recurring tasks | `tasks.ts`, `tasks.domain.ts` | tasks | unit (date math only) | Implemented |
| TSK-6 | Bulk update, labels, subtasks, estimate (API-level) | `tasks.ts` | tasks | none | Implemented (no UI for labels/subtasks/bulk) |
| TSK-7 | Overdue identification | `tasks.ts`, `work.tsx`, dashboard | tasks | screenshot only | Implemented |
| TSK-8 | Task attachments (upload, list, download, delete) | `files.ts`, `Attachments.tsx` | files | features.test (security, quota, tenants) ✓; e2e attachments incl. hostile file ✓ | **Verified** |
| DOC-1 | Real-time multi-user editing (CRDT) | `collab/*`, `lib/collab.ts`, `docs.tsx` | docs, docupdates | collab ×4, e2e concurrent | **Verified** |
| DOC-2 | Presence, cursors, selection awareness | `collab/server.ts`, CollaborationCursor | - | collab awareness, e2e (cursor label + avatars) | **Verified** |
| DOC-3 | Offline editing, refresh while offline, reconnect, merge | `lib/collab.ts`, `public/sw.js` | - | collab offline merge, e2e offline | **Verified** |
| DOC-4 | Honest sync states + server ack | `lib/collab.ts`, `collab/server.ts` | - | e2e (pending while offline, synced after ack), webunit labels | **Verified** |
| DOC-5 | Persistence, compaction, restart recovery | `collab/persistence.ts` | docupdates | collab persistence | **Tested** (true process restart not tested) |
| DOC-6 | Version history: snapshot, preview, restore with live editors | `documents.ts`, `persistence.ts` | docsnapshots | collab, e2e restore | **Verified** |
| DOC-7 | Document permissions/sharing/private/viewer | `doc-access.ts`, `documents.ts` | docs | collab (403 private, viewer reject) | **Tested** |
| DOC-8 | Formatting: headings, lists, checklists, links, code, tables | `docs.tsx Toolbar` | - | none (typing only) | Implemented |
| DOC-9 | Images in documents; document comments UI | `ImageNode.tsx`, `docs.tsx` toolbar, `Comments.tsx` | files, comments | e2e: image inserted and seen by a collaborator ✓; comments e2e ✓; features.test (document comments, visibility) ✓ | **Verified** |
| DOC-10 | Autosave | CRDT log append | docupdates | collab, e2e | **Verified** |
| COM-1 | Comments on tasks and documents: replies, mentions → notifications, resolve, edit, delete | `comments.ts`, `Comments.tsx` | comments | features.test ✓; e2e comments ✓ | **Verified** |
| NOT-1 | Notifications: list/keyset pagination/read/read-all/unread count | `notifications.ts`, `misc.tsx` | notifications | api (assignment + read-all) | **Tested** |
| NOT-2 | Assignment/invite/share/mention notifications, idempotency, preferences | `services.ts` | notifications | api (assignment idempotent); others none | Tested / Implemented |
| NOT-3 | Real-time push of notifications | `core/events.ts`, `collab/server.ts` | - | none | Implemented |
| NOT-4 | Due-date reminders (in-app + optional email) | `worker.ts runReminders` | notifications, outboxjobs | features.test (idempotent, re-arm, opt-out, email opt-in) ✓; e2e reminder from the worker ✓ (dev + Docker) | **Verified** |
| PRS-1 | Workspace presence (heartbeat TTL, Redis/in-memory) | `collab/presence.ts`, `hooks.ts` | - | none (self avatar seen in screenshots) | Implemented |
| FIL-1 | Upload validation, quota, authorized download, delete | `files.ts`, `storage.ts` | files | api | **Tested** (no upload UI) |
| FIL-2 | S3-compatible adapter | `storage.ts` | - | - | Implemented, **never run** |
| ACT-1 | Activity feed with filters + keyset paging | `workspaces.ts`, `misc.tsx` | activities | none | Implemented |
| ACT-2 | Immutable security audit log | `models/index.ts`, `workspaces.ts` | audits | none (hook not tested) | Implemented |
| SRC-1 | Unified, visibility-aware search | `search.ts`, `misc.tsx` | tasks, docs, projects, users, comments | isolation only | Implemented |
| DSH-1 | Dashboard from live data | `dashboard.ts`, `work.tsx` | several | api (404 for outsiders), screenshot | Implemented |
| ONB-1 | Guided onboarding | `onboarding.tsx` | - | e2e | **Verified** |
| UX-1 | Responsive layout, themes, a11y basics | `Shell.tsx`, `ui.tsx` | - | webunit (a11y regressions), screenshots (desktop/mobile light) | Tested (partial) |
| OBS-1 | health/ready/metrics/request-id/log redaction | `app.ts`, `core/*` | - | api observability | **Tested** |
| OPS-1 | Docker, Compose, CI, cloud setup | `infrastructure/`, `.github/`, `scripts/` | - | none executed | Implemented (**not executed**) |
| OPS-2 | Versioned DB migrations | `core/migrate.ts` | migrations | features.test (order, once-only, failure retried) ✓; applied in the Docker api logs ✓ | **Verified** |
| OPS-3 | Background worker / outbox / dead-letter | `worker.ts`, `worker-main.ts`, compose `worker` | outboxjobs | features.test ✓; docker-smoke (SMTP via worker) ✓; worker container graceful stop ✓ | **Verified** (multi-container concurrency untested) |
| PERF-1 | Benchmarks with before/after | `scripts/bench/` | - | see report | Done on one laptop only |


| QLT-1 | ESLint + Prettier | `eslint.config.mjs`, `.prettierrc.json` | - | `npm run lint` (0 problems), `npm run format` | **Verified** |
| QLT-2 | Accessibility / responsive / dark-mode sweep | `e2e/visual.spec.ts` | - | 15 pages x light/dark x 1280/390 px, axe WCAG2 A/AA serious+critical = 0, no horizontal overflow (dev and Docker) | **Verified** (automated only) |
| OPS-4 | Docker Compose stack (mongo rs0, redis, mailpit, api, worker, web) with health checks | `docker-compose.yml`, `infrastructure/docker/*` | - | docker-smoke 15/15 ✓; e2e 14/14 and a11y 4/4 against the stack ✓; API tests 62/62 against its Mongo+Redis ✓ | **Verified** (Docker Engine in WSL2, not Docker Desktop) |
| SEC-1 | Sign-out wipes offline copies; warns on unsynced edits | `store.ts clearLocalData`, `Shell.tsx` | - | none | Implemented |
## Version 1.1
| ID | Requirement | Source | Collections | Tests | Status |
|---|---|---|---|---|---|
| V11-1 | Tasks can be created and changed offline and merge safely | `lib/offline.ts`, `lib/merge.ts`, `tasks.ts` | tasks | merge.test, offline.test, v11.test, e2e v11 | **Verified** |
| V11-2 | Deleted tasks and documents can be restored; purged after 30 days | `modules/trash.ts`, `pages/trash.tsx` | trashes | v11.test, features.test, e2e v11 | **Verified** |
| V11-3 | One-click invitation, verification and reset links | `workspaces.ts`, `auth.ts`, `pages/auth.tsx` | - | v11.test; e2e invitation (dev) | **Verified** (invitation), Tested (verification, reset pages) |
| V11-4 | TOTP two-factor sign-in with recovery codes | `core/totp.ts`, `auth.ts`, `TwoFactor.tsx` | users | v11.test, e2e v11 | **Verified** |
| V11-5 | Sample workspace | `modules/sample.ts` | several | v11.test, e2e v11 | **Verified** |
| V11-6 | Link documents and tasks; task from selection | `tasks.ts`, `documents.ts`, `DocTools.tsx` | tasks | v11.test, e2e v11 | **Verified** |
| V11-7 | Labels, subtasks, bulk editing UI | `TaskExtras.tsx`, `work.tsx` | tasks | v11.test, e2e v11 | **Verified** |
| V11-8 | Timeline view | `Timeline.tsx` | - | e2e v11 | **Verified** |
| V11-9 | Command palette | `CommandPalette.tsx` | - | e2e keyboard, v11 | **Verified** |
| V11-10 | Markdown export and print | `lib/markdown.ts`, `DocTools.tsx` | - | markdown.test, e2e v11 (download) | **Verified** (Markdown), Implemented (print) |
| V11-11 | Events reach browsers from other processes | `core/events.ts` | - | v11.test (real Redis) | **Tested** |
| V11-12 | HTTPS production profile | `docker-compose.prod.yml`, `Caddyfile` | - | `scripts/https-check.mjs` | **Verified** locally |
