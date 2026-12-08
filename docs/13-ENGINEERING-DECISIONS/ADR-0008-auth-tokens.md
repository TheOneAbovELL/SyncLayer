# ADR-0008: Short-lived bearer access token + rotating HttpOnly refresh cookie
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0008

## Context
Need XSS-resistant sessions, revocation, device list.

## Problem
Session cookie only; JWT in localStorage; opaque tokens in DB for everything.

## Alternatives considered
15-min HS256 JWT kept in memory; 30-day opaque refresh token in an HttpOnly, SameSite=Strict, path-scoped cookie, stored hashed, rotated on every use with reuse detection and a 10 s concurrency leeway.

## Decision
A token in memory cannot be stolen by persistent XSS payloads in storage; bearer-header API calls are not CSRF-able; rotation + family revocation limits stolen-cookie value.

## Rationale
Per-device sessions and revocation; no CSRF on data endpoints.

## Advantages
Page reload needs a refresh round-trip; JWT revocation is bounded by 15 min (plus ≤5 s user cache); HS256 shared secret (no key rotation tooling); WebSocket URL carries the token.

## Disadvantages
Slightly more complex client vs safer defaults.

## Trade-offs
A concurrency leeway had to be added after StrictMode/multi-tab races logged users out (BUG-FIX-LOG #3).

## Consequences
`modules/auth.ts`, `core/security.ts`, `web/src/lib/api.ts`

## Implementation references

