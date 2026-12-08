# ADR-0007: MongoDB with Mongoose; append-only Yjs log + snapshots
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0007

## Context
Brief mandates MongoDB; documents are binary CRDT state.

## Problem
Model documents and history without write amplification.

## Alternatives considered
Single blob per document updated on each change; one row per keystroke without compaction; GridFS.

## Decision
`DocUpdate` append-only log compacted every 200 updates, `DocSnapshot` for versions (auto every 500, 30 retained), derived `plainText` on `Doc`. Tenant ID on every domain row with compound indexes starting with `workspace`.

## Rationale
Appends are O(1) and commutative; compaction bounds replay cost; snapshots give version history without per-keystroke copies.

## Advantages
Cheap writes; safe concurrent writers; bounded retention.

## Disadvantages
Cold-load cost grows with log length until compaction; no per-tenant physical isolation; some collections (activity, notifications, invitations) have no purge job yet.

## Trade-offs
See DATABASE-DESIGN.md.

## Consequences
Transactions require a replica set in every environment.

## Implementation references
`models/index.ts`, `collab/persistence.ts`
