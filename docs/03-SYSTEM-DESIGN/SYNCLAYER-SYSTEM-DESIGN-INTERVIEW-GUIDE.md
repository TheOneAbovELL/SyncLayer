# SyncLayer system-design interview guide

Every answer is split into **What SyncLayer does today** and **What I would do next**. Where something is only a design, it says so. Capacity numbers are assumptions, not measurements (see PERFORMANCE-REPORT for what was measured).

## 1. Requirements
Functional: auth + sessions; multi-tenant workspaces with 5 roles; projects/tasks with dependencies; collaborative rich-text documents with offline editing, presence and version history; comments/mentions/notifications; files; activity/audit; search.
Non-functional: no lost edits, honest sync state, tenant isolation, p95 interactive latency < 100 ms for edits, availability of previously opened docs offline, horizontal-scalability path, observability.
Capacity assumptions (illustrative): 10 k workspaces, 100 k users, 5 k concurrent sockets, avg doc 50 kB state, peak 2 edits/s/active doc, 20 % of users in a doc at once.

## 2. High-level architecture
React SPA ↔ Express API (REST) + collab gateway (WebSocket) in one process ↔ MongoDB replica set; optional Redis for presence; S3-compatible storage for files. (Diagrams: `02-ARCHITECTURE/ARCHITECTURE.md`.) Low-level: see `05-BACKEND/BACKEND-GUIDE.md`.

## 3. Interview questions

### Q1. How would you design a collaborative document editor?
*Today:* Yjs CRDT per document. Each client holds a `Y.Doc`; updates are small binary diffs sent over a WebSocket (`/collab/:id`), applied on a server-side room, appended to an update log in MongoDB, and broadcast. Presence is awareness (ephemeral). Offline edits live in IndexedDB. Version history = snapshots + restore as a forward CRDT op. Authorization at upgrade and every 30 s.
*Next:* sub-document splitting for huge docs, server-side comment anchors via Yjs relative positions, rich schema migrations.

### Q2. How would you support 10,000 concurrent users?
*Today:* not tested - the measured ceiling on a laptop is ~80-120 rps for DB-backed endpoints (co-located in-memory DB), 20 sockets. 10 k users is an assumption.
*Next:* measure first. Stateless API replicas behind a load balancer; MongoDB replica set with primary sized for the write rate (each keystroke is an append); move rate limiting and the auth cache to Redis; keep collab rooms sticky per document (route by docId hash) so each room lives on one node; batch/debounce update persistence (coalesce updates per room every ~100 ms via `Y.mergeUpdates`) to cut write amplification; load-test with k6 using the scripts in `scripts/bench/` as a start.

### Q3. How would you scale WebSocket connections?
*Today:* single process, `ws`, ping/pong, per-socket 300 msg/s cap, 2 MiB payload cap.
*Next:* (a) consistent-hash routing of `/collab/<docId>` to a gateway node so a document has exactly one in-memory room; (b) alternatively a Redis pub/sub relay of updates between nodes (every node holds the room, all persist, Yjs idempotency makes duplicate writes harmless); (c) split the gateway into its own deployable once its CPU/memory profile differs from REST; (d) OS tuning (file descriptors), idle-room eviction (already done on last disconnect).

### Q4. How would you handle simultaneous document edits?
Concurrent edits are the CRDT's job: unique item IDs + origin links give a deterministic merge on every replica. Tested with two real clients and two browsers; same-position typing interleaves but loses nothing. For *semantic* conflicts (two people rewrite one sentence) history/restore is the safety net.

### Q5. How would you recover after a server crash?
*Today:* rooms are rebuilt from `docupdates` on the next connection (`loadState`); clients reconnect with backoff and the sync handshake resends anything the server lacks; unacked edits show "Pending". A persistence failure sets ack `ok=0`. Tested: room eviction + reload.
*Gap:* updates broadcast but not yet written when the process dies exist only on clients - they are re-sent on reconnect, so they are not lost *as long as a client still has them* (it does, in IndexedDB). *Next:* write-ahead of updates before fan-out for stricter guarantees; chaos test killing the process mid-edit.

### Q6. How would you prevent unauthorized workspace access?
*Today:* defence in depth: JWT → `requireWorkspace(action)` (membership + role from the shared table) → every query filtered by `workspace` → per-document `docAccess` → WebSocket re-checks; non-members get 404. Tested through direct API calls, not just the UI.
*Next:* a query helper that injects the tenant filter automatically; database-level validation (per-tenant collections or Atlas RLS-like controls); automated scanner that fails CI on queries lacking `workspace`.

### Q7. How would you handle a large document?
*Today:* update log compaction (every 200 updates) and snapshots bound replay cost; room unloaded when last user leaves; `plainText` capped at 100 kB. Cold load of very large state is still O(state).
*Next:* store a periodic merged snapshot as the replay base (load snapshot + tail updates), chunk documents into Yjs sub-documents, lazy-load tables/images, server-side state-vector diffs for cold clients.

### Q8. How would you design version history?
*Today:* snapshots (full Yjs state + extracted text + author + kind) - auto every 500 updates (30 kept), manual, and a mandatory pre-restore snapshot. Restore copies the old content into the live room as a new transaction so connected editors converge rather than diverge. *Next:* diff view, named retention policy per plan, time-bucketed thinning (hourly→daily), snapshot-on-idle instead of on-count.

### Q9. How would you prevent duplicate background jobs?
*Today:* a durable MongoDB outbox (`OutboxJob`) drained by a worker (embedded in the API or the dedicated `worker` container). A job is claimed with one atomic `findOneAndUpdate` (status `pending`→`processing`, lock expiry 60 s), so two workers can never run the same job at the same moment; a crashed worker's job becomes claimable again when its lock expires. Failures retry with exponential backoff (10 s → 15 min, 5 attempts) then go to `dead`. A unique `dedupeKey` stops the same logical job being enqueued twice, and reminder notifications are deduplicated by a key that includes the due date. Delivery semantics are **at-least-once**: a worker that sends an email and dies before marking the job done will send it again. Tested: retry, dead-letter, crash recovery, concurrent claim (`features.test.ts`), plus end-to-end SMTP delivery in Docker.
*Next:* write the outbox row in the same transaction as the business write everywhere (today some enqueues follow the write rather than sharing its transaction), per-job metrics, and BullMQ/Redis only if throughput ever outgrows polling.

### Q10. How would you optimize MongoDB queries?
*Today (measured):* `.lean()` for read-only lists; a compound index matching the default sort (`{workspace, project, position, _id}`) removed an in-memory sort, guarded by an `explain` test; auth lookups cached. Result: task-list 31 → 78.5 rps on the test rig. Remaining gap analysed honestly in the report.
*Next:* profile with `db.setProfilingLevel`, `explain('executionStats')` on a realistic dataset, project only needed fields, replace regex search on `plainText` with Atlas Search/OpenSearch when a measured limit appears.

### Q11. How would you implement tenant isolation?
Logical isolation: tenant ID on every row, compound indexes led by it, membership gate, 404 for outsiders, tests. *Next:* per-tenant sharding key (`workspace`) when data outgrows one replica set; encryption keys per tenant for enterprise.

### Q12. How would you handle Redis failure?
*Today:* Redis only backs presence (a sorted set per workspace with heartbeat scores). The presence store is "resilient": on a Redis error it falls back to in-process memory instead of dropping users, so documents, tasks and auth are unaffected. Tested against a real Redis container (data verified with an independent connection) and against an unreachable Redis (fallback). Rate limiting and the auth cache are **not** in Redis; they are per process.
*Next:* health indicator in `/readyz` as *degraded*, circuit breaker, and keep it that way: never put durable state or authorization only in Redis.

### Q13. How would you handle database unavailability?
*Today:* `/readyz` returns 503 when Mongoose is disconnected; REST fails with 500; Yjs sockets keep relaying in memory but acks return `ok=0` (client stays Pending, edits remain in IndexedDB); on restore, clients resend. *Next:* bounded retry with backoff for `appendUpdate`, an in-memory write buffer with a size cap, circuit breaker, replica-set failover handling tests.

### Q14. How would you prevent data loss?
Layers: IndexedDB on the client, CRDT idempotent resend, append-only server log, ack before "Synced", pre-restore snapshots, soft-deleted comments. *Gaps/next:* MongoDB backups with point-in-time recovery (`BACKUP-AND-RESTORE.md` documents the procedure; not exercised), delete-document is a hard delete with no trash, no cross-region replication.

### Q15. When would you extract microservices?
Only on evidence: (1) the collab gateway when WebSocket memory/CPU scaling diverges from REST or it needs a different release cadence; (2) a worker for notifications/reminders/search indexing once a job queue exists and job latency must not affect API p95; (3) file processing (thumbnails/AV). Auth, workspaces and tasks share transactions and the tenant model; splitting them early would trade simple ACID operations for distributed transactions.

## 4. Failure handling cheat-sheet
Socket drop → backoff reconnect + handshake. Token expiry → refresh; failure → "Sync failed" with edits kept. Duplicate updates → CRDT idempotency. Stale task write → 409 with current version. Concurrent invite accept → atomic claim. Revoked access → socket closed within 30 s.

## 5. Trade-offs I would defend
CRDT over OT (offline), raw `ws` over Socket.IO (protocol fit), no repository layer (YAGNI), tiny SW (security), in-process cache with a short TTL (measured gain vs bounded staleness), optional Redis (no unneeded dependency).

## 6. Future architecture
Document-affine gateway tier + Redis relay, worker tier with outbox, object-storage pre-signed URLs + CDN, read replicas for dashboards/search, workspace-keyed sharding, OpenTelemetry tracing.
