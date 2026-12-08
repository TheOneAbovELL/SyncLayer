# 09. CRDT fundamentals

## The concept
Data types whose replicas can be merged in any order and still converge (commutative, associative, idempotent).

## Why SyncLayer needs it
Offline + concurrent editing without a central lock.

## How it works / how SyncLayer implements it
Every character has an ID (client, clock) and an origin; concurrent inserts are ordered deterministically.

## Source files
`docs/07-REALTIME-COLLABORATION/YJS-AND-REALTIME-ENGINEERING.md`

## How to run it
Run the two-client script in `collab.test.ts` and print both docs.

## How to test it
`collab.test.ts › concurrent edits … converge`

## Common mistakes
Assuming CRDT = semantic merge (it is structural); expecting simultaneous typing at one position to stay contiguous.

## Interview questions
- CRDT vs OT?

## Possible improvements
Sub-documents, GC tuning.
