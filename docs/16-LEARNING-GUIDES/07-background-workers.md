# 07. Background workers

## The concept
Work that should not block a request (emails, reminders, indexing) runs in a separate worker from a durable queue.

## Why SyncLayer needs it
Notifications and due-date reminders are natural jobs.

## How it works / how SyncLayer implements it
**Not built.** Today notification creation is in-request but idempotent (`dedupeKey`), the one property a queue would need anyway. The design to add: outbox collection + BullMQ worker with retries, backoff, DLQ.

## Source files
`modules/services.ts notify`

## How to run it
n/a

## How to test it
`api.test.ts › assignment creates exactly one notification`

## Common mistakes
Claiming exactly-once delivery; doing slow work inside request handlers.

## Interview questions
- How do you prevent duplicate jobs?

## Possible improvements
Build the worker + reminder scheduler; add job metrics.
