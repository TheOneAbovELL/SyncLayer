# ADR-0011: Short-TTL in-process cache for user/membership lookups
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0011

## Context
Profiling showed two DB reads precede every authenticated request.

## Problem
Reduce per-request overhead without weakening authorization.

## Alternatives considered
No cache; Redis cache; JWT carrying roles.

## Decision
5 s in-process TTL cache keyed by user and by workspace+user, invalidated immediately on role change, removal, transfer, deletion and deactivation **on the same instance**.

## Rationale
Roles in the JWT would make revocation last until token expiry (15 min); a Redis cache adds a dependency. A tiny TTL bounds staleness while removing most of the read load.

## Advantages
Measured (cache was the only change between two benchmark runs; noise is about ±10-15 %): task list 66.7 → 78.5 rps, dashboard 86.1 → 105.8, task create 79.2 → 118.2.

## Disadvantages
Another instance may honour a revoked role for ≤ TTL; per-process memory (cleared at 10 000 keys).

## Trade-offs
Security/latency dial: `AUTH_CACHE_TTL_MS` (0 disables).

## Consequences
Documented in SECURITY.md; collab sockets bypass the cache.

## Implementation references
`core/authcache.ts`, `core/http.ts`
