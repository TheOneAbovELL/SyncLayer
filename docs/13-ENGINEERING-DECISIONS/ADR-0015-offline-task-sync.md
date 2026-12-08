# ADR-0015: offline task changes as a replayed queue with field-level merge
**Status:** accepted (2026-12-07, v1.1)

## Context
Documents merge through Yjs. Tasks are ordinary records with a `version` field, so offline changes had nowhere to go.

## Decision
The client keeps a FIFO queue of intents (create, or update with the values it saw). On replay it reads the current task and merges field by field: apply when the other side did not touch the field, keep theirs and report when it did, skip when already equal. Creates carry a client-generated `clientId` backed by a unique partial index. Selected query data is persisted per user so boards open offline.

## Alternatives
* Last write wins: silently destroys a teammate's change.
* Tasks as CRDTs: large rewrite of the model and API, and a status disagreement still needs a person.
* Server-side sync protocol: more machinery than the problem needs.

## Consequences
Dependencies, comments, files, links and bulk edits still need a connection. The queue is per browser. Replay is sequential and stops at the first unreachable error.
