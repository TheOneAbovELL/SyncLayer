# Feature implementation log
See FEATURE-TRACEABILITY-MATRIX.md for per-feature status and evidence; DEVELOPMENT-LOG.md for the sequence. Notable design choices made while implementing:
* **Sync honesty:** a server acknowledgement protocol (msg 5) so "Synced with server" is only shown after MongoDB persisted the updates; `Pending` survives refresh via localStorage.
* **Restore as a forward CRDT transaction** instead of replacing stored state, so concurrent editors converge.
* **Tasks:** optimistic concurrency via `version`; DnD computes a midpoint `position` (float ordering) so only the moved task is written.
* **Notifications:** idempotent by `dedupeKey`; respects per-user preferences.
* **Files:** magic-byte validation (declared MIME is untrusted), authorized download only.
* **Search:** same visibility rules as listing; comment search deliberately limited to task comments.
* **Onboarding:** a 4-step wizard that creates real records (workspace → invites → project → document) and drops the user into the editor.
Features requested by the brief but **not built**: profile picture upload, document images, document-comment UI, task attachments UI/file-upload UI, due-date reminder notifications, background worker/outbox, migrations scripts, OpenAPI served by the API (generated file only), Socket.IO, Redis-backed rate limiting/pub-sub, billing screens beyond a stub paragraph.
