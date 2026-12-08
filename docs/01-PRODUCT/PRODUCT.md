# Product documentation

## Vision and problem
Teams keep documents, tasks and discussions in separate tools, and most collaboration tools assume a permanent connection. When the connection drops, edits are lost, blocked or force a manual merge. SyncLayer is one workspace where documents, tasks, comments and activity live together and where **documents keep working offline and merge safely afterwards**.

## Differentiation (what is and is not new)
Not novel: rich-text collaboration (Google Docs, Notion), Kanban (Trello/Linear), CRDTs (Yjs, Automerge). The specific gap addressed: mainstream task tools treat documents as attachments or loosely linked pages and are online-only for editing; local-first editors (e.g. Obsidian + sync, Logseq) lack workspace roles, tasks and tenant management. SyncLayer's claim is narrow and testable: *multi-tenant, role-controlled workspace whose documents are CRDT-based with honest sync state, offline editing and restorable history, next to a task system with concurrency-safe updates.* Evidence: E2E offline + concurrent tests, the 3-layer sync-state model.

## Competitor analysis (desk research, not a live market study)
Based on my general knowledge of these products as of my training data; **no web research or hands-on comparison was performed for this document** and features change. Treat as hypotheses to verify.
| Product | Strengths relevant here | Limits relevant here | Decision derived |
|---|---|---|---|
| Notion | blocks/docs + databases; permissions | editing is mainly online; offline support is limited and recent | prioritise honest offline + sync indicator |
| Linear | fast keyboard-first task UX | no collaborative long-form docs | keyboard-accessible board (Alt+arrows), restrained UI |
| Trello | simple Kanban | docs are descriptions only | tasks link to documents/comments in one activity feed |
| Asana / ClickUp | rich task features, dependencies | heavy, many views; docs secondary | keep scope small: cycle-safe dependencies, recurrence, 4 views |
| Slack | mentions, notifications | not a work-tracking system | @mentions + notification centre, no chat |
| Google Docs | best-in-class co-editing | not tied to tasks; offline needs setup | CRDT editing + version restore as a new state |

## Personas
* **Priya, project manager** (3 projects, 8 people): wants overdue visibility, assignments, deadlines; works from trains with patchy Wi-Fi.
* **Marco, engineer/writer**: edits specs concurrently with teammates; fears lost edits.
* **Sam, external reviewer (guest)**: reads and (if shared) comments on specific documents only.
* **Owen, workspace owner/admin**: invites people, controls roles, reviews audit trail.

## Journeys (all automated in E2E unless noted)
1. Sign up → onboarding (workspace → invite → project → document) → typing syncs ("Synced with server").
2. Create task → move across board (drag, or keyboard Alt+←/→) → appears in list/overview; calendar shows due dates.
3. Two people edit one document; both edits preserved.
4. Edit offline → refresh → reconnect → merged.
5. Vandalised document → open history → restore → collaborators see it live; vandalised state stays recoverable as "Before restore".
6. Outsider opens a document URL → "not found" (manual + API-tested).

## Functional requirements (status in `docs/14-IMPLEMENTATION-LOG/FEATURE-TRACEABILITY-MATRIX.md`)
Auth & sessions; workspaces, members, invitations, roles, ownership transfer, deletion; projects (4 views, archive); tasks (assignee, priority, due, labels(API), subtasks(API), dependencies, comments, recurrence, bulk update(API), optimistic concurrency); collaborative documents (TipTap+Yjs, tables, checklists, links, code blocks, presence/cursors, history/restore, sharing); comments with mentions; notifications; files (API only - no upload UI); activity + audit; unified search; dashboard.

## Non-functional requirements
Security (see SECURITY.md), tenant isolation, data durability (acked sync), usability offline for previously opened docs, accessibility (labelled controls, keyboard board, dialogs with focus trap, reduced-motion), responsive layout, observability (health/ready/metrics/structured logs), reproducible setup.

## Acceptance criteria (examples)
* AC-DOC-1: two clients' independent inserts both appear and replicas are identical within 10 s → `e2e app.spec › two users…`, `collab.test › concurrent edits`.
* AC-OFF-1: while offline the badge never shows "Synced"; after reconnect and ack it does → `offline.spec`.
* AC-SEC-1: a non-member receives 404 for every workspace resource → `api.test › non-member…`.
* AC-TASK-1: stale `version` → 409, and exactly one of N concurrent writers succeeds → `api.test › tasks`.

## Scope decisions and product limitations
Out of scope: chat, billing (settings page states "not enabled"), integrations, real email, mobile apps, comments UI for documents, file-upload UI, image embedding in documents, recurring-task scheduler (recurrence creates the next occurrence on completion only), due-date reminder notifications (**not implemented**), workspace branding beyond colour. Full list: `KNOWN_LIMITATIONS.md`.
