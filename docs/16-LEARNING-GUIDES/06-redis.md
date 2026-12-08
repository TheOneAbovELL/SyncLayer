# 06. Redis and caching

## The concept
In-memory key-value server good for ephemeral shared state.

## Why SyncLayer needs it
Presence ("who is online") is ephemeral and shared across API instances.

## How it works / how SyncLayer implements it
Optional: with `REDIS_URL`, presence uses a sorted set `presence:{workspace}` scored by last heartbeat and trimmed by age; otherwise a Map. Separately an *in-process* 5 s cache avoids repeated auth lookups.

## Source files
`collab/presence.ts`, `core/authcache.ts`, ADR-0006, ADR-0011

## How to run it
Set `REDIS_URL=redis://localhost:6379` (needs Redis) and open two browsers in a workspace.

## How to test it
Redis path is **not tested** here (no Redis available); the memory path is exercised by the app.

## Common mistakes
Treating Redis as the source of truth; caching authorization without invalidation.

## Interview questions
- What breaks if Redis dies? (Only presence.)

## Possible improvements
Shared rate limiting, pub/sub relay for multi-instance collab.
