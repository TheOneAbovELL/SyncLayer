# Architecture change log
| Change | Reason | Record |
|---|---|---|
| Dropped Socket.IO in favour of raw `ws` with two endpoints | y-websocket protocol fit; custom auth/ack | ADR-0005 |
| Redis made optional (presence only) instead of a mandatory coordination layer | no measured need; keep deploy simple | ADR-0006 |
| No separate worker process; notification creation in-request but idempotent | no durable queue built; scope control | ADR-0006, KNOWN_LIMITATIONS |
| Repository layer omitted | single implementation → abstraction without value | ADR-0002 |
| Added ack (msg 5) and read-only notice (msg 6) to the Yjs protocol | honest sync status | YJS doc §4 |
| Added in-process auth cache | profiling of per-request DB reads | ADR-0011 |
| Added service worker (shell only) | refresh while offline | ADR-0004 |
| Added refresh-reuse leeway | race found in E2E | ADR-0008, BUG-FIX-LOG #3 |
