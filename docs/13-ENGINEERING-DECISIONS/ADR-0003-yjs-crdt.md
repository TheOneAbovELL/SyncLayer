# ADR-0003: Yjs CRDT for collaborative documents
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0003

## Context
Flagship feature: concurrent and offline editing without lost updates.

## Problem
Pick a conflict-resolution model.

## Alternatives considered
Last-write-wins on full document; OT (ShareDB); Automerge; Yjs.

## Decision
Yjs with TipTap (`y-prosemirror`), `y-websocket` protocol on a custom authorized gateway, `y-indexeddb` on the client.

## Rationale
CRDT merges offline edits without a central transformer; Yjs has the most mature ProseMirror binding, compact updates, awareness and IndexedDB persistence. LWW would lose data; OT needs a central ordering server and is awkward offline.

## Advantages
Convergence by construction; offline-first for free; small binary updates.

## Disadvantages
Document history grows (tombstones) until GC/compaction; semantic conflicts are merged, not detected; interleaving of simultaneous inserts at one position; schema migrations of the document are hard; binary state is opaque to MongoDB queries (we keep a derived `plainText`).

## Trade-offs
Gain offline/merge; lose queryable structured content.

## Consequences
Search, previews and diffs operate on derived plain text; restoring is a forward CRDT operation.

## Implementation references
`collab/persistence.ts`, `collab/server.ts`, `web/src/lib/collab.ts`, `pages/docs.tsx`
