# 12. Concurrent editing patterns

## The concept
Three strategies used here: CRDT (documents), optimistic concurrency (tasks), atomic claim (invitations).

## Why SyncLayer needs it
Different data needs different conflict handling.

## How it works / how SyncLayer implements it
Tasks: `findOneAndUpdate({_id, workspace, version})` + `$inc`, 409 with current state. Invitations: `findOneAndUpdate(status: pending → accepted)`. Documents: Yjs merge.

## Source files
`modules/tasks.ts`, `workspaces.ts`, `collab/*`

## How to run it
Open the same task in two tabs and edit both.

## How to test it
`api.test.ts › two simultaneous writers: exactly one wins`.

## Common mistakes
Read-modify-write without a version check; using CRDT for data that needs invariants.

## Interview questions
- Which strategy would you pick for a counter?

## Possible improvements
Field-level merges for tasks.
