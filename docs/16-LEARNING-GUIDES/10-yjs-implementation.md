# 10. Yjs implementation in SyncLayer

## The concept
`Y.Doc` + shared types + update encoding + state vectors + awareness.

## Why SyncLayer needs it
The collaboration engine.

## How it works / how SyncLayer implements it
Server room per document holds a `Y.Doc` loaded from the `docupdates` log; updates are appended and broadcast; compaction merges rows; restore applies a snapshot as a new transaction.

## Source files
`collab/persistence.ts`, `collab/server.ts`, `lib/collab.ts`

## How to run it
Edit in two browsers.

## How to test it
`collab.test.ts` (9 tests), e2e.

## Common mistakes
Mutating `Y.Doc` on the server without an origin; deleting rows during compaction that you did not read.

## Interview questions
- What happens on server crash?

## Possible improvements
Write-ahead before fan-out; snapshot-as-replay-base.
