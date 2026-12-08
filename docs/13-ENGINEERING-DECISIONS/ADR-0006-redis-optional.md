# ADR-0006: Redis optional: presence store and future coordination
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0006

## Context
Presence must be ephemeral and shareable across instances; Redis was requested for coordination.

## Problem
Where Redis is actually needed.

## Alternatives considered
Redis mandatory (queues, rate limit, cache, pub/sub); no Redis.

## Decision
Redis is **optional**: when `REDIS_URL` is set, workspace presence uses a sorted set with score = heartbeat; otherwise an in-memory store. Rate limiting, auth cache and the event bus are in-process. Redis is never a source of truth.

## Rationale
No measured need yet for queues or a shared cache; every unneeded Redis dependency lowers reliability of a small deployment. Presence is the one feature that is naturally ephemeral and cross-instance.

## Advantages
Single-process deployments need no Redis; graceful degradation when Redis errors (presence silently stops, data unaffected).

## Disadvantages
With multiple instances, rate limits and the auth cache are per instance; notification push does not cross instances; Redis code path **untested** (no Redis available in the authoring environment).

## Trade-offs
Honest minimalism vs spec breadth.

## Consequences
BullMQ workers, Redis rate-limit store, pub/sub bus are future work.

## Implementation references
`collab/presence.ts`, `core/events.ts`, `core/authcache.ts`
