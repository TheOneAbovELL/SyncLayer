# 05. MongoDB schema design with Mongoose

## The concept
Documents vs rows; embed small bounded data, reference growing data; indexes mirror queries.

## Why SyncLayer needs it
Tasks, comments, updates grow without bound; tenant-scoped queries must be fast.

## How it works / how SyncLayer implements it
One collection per domain concept; compound indexes start with `workspace`; optimistic concurrency with a `version` field; transactions for multi-write operations.

## Source files
`models/index.ts`, `04-DATABASE/DATABASE-DESIGN.md`

## How to run it
Seed data, then inspect with `mongosh` if you run a real MongoDB.

## How to test it
`api.test.ts › query performance guards` asserts index usage via `explain`.

## Common mistakes
Unbounded arrays in hot documents; missing `workspace` in a filter (cross-tenant leak); forgetting that transactions need a replica set.

## Interview questions
- Why is Yjs state not embedded in the document row?

## Possible improvements
Migration scripts; TTL/purge jobs for activity and notifications.
