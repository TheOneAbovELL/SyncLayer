# Yjs and real-time engineering

## 1. The problem
Two people edit one document. With request/response editing ("send the whole document on save"), the second save overwrites the first, or the server must reject it and make a human merge. A *real-time* editor must let both edits land without coordination, even when one person is offline for an hour.

**Concurrent updates** are edits made without knowledge of each other. Alice inserts "A" at position 0 while Bob inserts "B" at position 0. Positions (integers) are meaningless across replicas because they depend on what each replica has seen. Operational Transformation (OT) fixes this by transforming positions through a central server; CRDTs fix it by giving every character a **unique, globally ordered identity**, so merges are deterministic on any replica in any order.

## 2. CRDT in one paragraph
A Conflict-free Replicated Data Type merges replicas with an operation that is commutative, associative and idempotent. Order of delivery and duplicates do not matter; two replicas that have seen the same set of operations hold identical state (**strong eventual consistency**). Yjs implements a sequence CRDT (YATA): each inserted item records its left/right origin and the (clientID, clock) that created it, which fixes a total order for concurrent inserts.

## 3. Why Yjs
Mature TipTap/ProseMirror binding (`y-prosemirror`), compact binary updates, built-in awareness protocol, IndexedDB provider (`y-indexeddb`), and a reference WebSocket protocol. Alternatives considered (Automerge, OT/ShareDB, a hand-rolled LWW) are in ADR-0003. A last-write-wins design was rejected outright: it loses data.

## 4. The pieces, mapped to the code
| Concept | What it is | Where |
|---|---|---|
| `Y.Doc` | the replicated container; one per document | client `lib/collab.ts`, server `collab/server.ts getRoom` |
| Shared type | TipTap uses `Y.XmlFragment` named `default` | `collab/persistence.ts FRAGMENT` |
| Update | binary diff of operations (`Uint8Array`) | persisted in `DocUpdate.update` |
| State vector | per-client clock summary: "what I have" | exchanged in sync step 1 |
| Sync step 1/2 | handshake: I send my state vector; you send everything I lack | `y-protocols/sync` in both ends |
| Awareness | ephemeral presence/cursor state, not part of the document | `y-protocols/awareness`; `collab/server.ts` relays it |
| Message types | 0 sync, 1 awareness, **5 flush/ack, 6 read-only notice** (SyncLayer extensions) | `collab/server.ts`, `lib/collab.ts` |

## 5. Walkthrough: two users, one document
Initial: document empty. Alice (client 11) and Bob (client 22) are connected.

1. Alice types "Hi". Yjs creates items `H(11,0)`, `i(11,1)` and emits update `U1`. The browser writes `U1` to IndexedDB and sends `[0 (sync), 2 (update), U1]` over the socket.
2. Gateway (`onCollab` message handler) checks the connection is writable, applies `U1` to the room's `Y.Doc` (origin `{userId}`), which fires the room's `update` handler: it appends a `DocUpdate` row and broadcasts `U1` to every other socket.
3. At the same instant Bob types "Yo": items `Y(22,0)`, `o(22,1)`, update `U2`, sent likewise.
4. The server applies `U1` and `U2` in whichever order they arrive. Because `Y` and `H` have the same left origin (start of document), YATA orders them by client ID (11 < 22 → "Hi" before "Yo" or the reverse, deterministically). Both clients receive the other's update and apply it.
5. Result on all three replicas: `HiYo`. Neither edit was lost. If Alice and Bob had typed character-by-character at the *same cursor position*, characters from both can interleave (`BRALPHA…VO`), which is correct CRDT behaviour and is exactly what the E2E test accepts (each person's characters stay in their own order; replicas identical).

Network level: one WebSocket per open document (`ws://host/collab/<docId>?token=<jwt>`); frames are `lib0`-encoded varints; typical keystroke update is tens of bytes.

## 6. Persistence (`collab/persistence.ts`)
* **Append-only update log** (`DocUpdate`): cheap writes, no read-modify-write of a big document, safe under concurrent writers because Yjs updates commute and are idempotent (a duplicate insert is harmless).
* **Compaction**: every 200 updates `Y.mergeUpdates` collapses the rows read into one inside a transaction; only the rows that were read are deleted, so a concurrent append is never lost.
* **Snapshots** (`DocSnapshot`): full state, for version history. Automatic every 500 updates, newest 30 kept; manual/pre-restore kept. We never store a copy per keystroke.
* **Cold start**: `loadState` replays the log into a fresh `Y.Doc`. Bug found and fixed during testing: messages arriving while a cold room loads were dropped, so the first handshake never completed; the gateway now buffers them (`early[]`).

## 7. Reconnection, duplicates, recovery
* Client: `y-websocket` reconnects with exponential backoff and re-runs the handshake; both sides send only what the other lacks. `resyncInterval` (20 s) repeats the handshake as a safety net. Tokens are refreshed into `provider.params` before reconnecting.
* Duplicate updates: applying an already-seen update is a no-op in Yjs. Tested (`collab.test.ts` "offline edits … duplicate re-sync").
* Server crash: in-memory rooms vanish; the update log survives; clients reconnect and resend whatever the server lacks. Tested by evicting the room and reloading (`state is persisted…`).
* Durability signal: the server cannot know a client's state, so the client sends message 5 *after* its updates; the server waits for all in-flight `appendUpdate` promises and replies `[5, ok]`. Only then does the UI say "Synced with server".

## 8. Permissions in real time
`docAccess(userId, docId)` runs at WebSocket upgrade (401/403 before the handshake), and again every 30 s per socket (closes with 4403 when access is revoked or downgrades `write`). Viewers may complete the read handshake but any update frame is dropped and answered with message 6; the client shows "Sync failed – view only" instead of "Synced".

## 9. Limits
Rooms live in one process; two API instances serving the same document would diverge in memory (both persist to the same log, so they converge only after a reload). Production multi-instance needs document-affine routing or a Redis relay (not built). Large documents: the log is compacted but a cold load still replays the whole state; Yjs garbage-collects deleted content, no sub-document splitting is implemented.
