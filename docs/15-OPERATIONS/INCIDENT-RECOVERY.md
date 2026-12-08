# Incident recovery playbook (untested procedures)
* **DB down:** `/readyz` 503. Clients keep editing locally and show Pending. Restore DB; no action needed for clients - they resend on reconnect.
* **`sync_failures_total` rising:** persistence is failing (disk full, write concern, permissions). Fix cause; connected clients remain Pending until acks return ok. Do not restart the API before the DB is healthy (in-memory room state is the only server copy of unacked updates; clients also hold them).
* **Suspected token theft:** revoke sessions (`PATCH password` / delete session rows), rotate `JWT_*` secrets (invalidates all access tokens), check `audits` for `auth.refresh_reuse_detected`.
* **Document vandalised/corrupted:** History → pick the last good version → Restore (a "Before restore" snapshot is created first).
* **Accidental workspace deletion:** hard delete - restore from backup (BACKUP-AND-RESTORE).
* **Runaway rate limiting / DoS:** lower limits, block at proxy; limits are per process.
