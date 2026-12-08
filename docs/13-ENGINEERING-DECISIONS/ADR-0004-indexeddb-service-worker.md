# ADR-0004: IndexedDB persistence + app-shell service worker for offline
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0004

## Context
Users must keep editing already-opened documents when disconnected, and a refresh must not lose work.

## Problem
Where to keep local state and how to boot the app offline.

## Alternatives considered
localStorage; custom IndexedDB queue; full service-worker data caching; Workbox.

## Decision
`y-indexeddb` stores Yjs updates per document; a ~20-line hand-written service worker caches only the static shell; `localStorage` holds the pending flag, cached non-secret user identity and last known access.

## Rationale
IndexedDB is the only suitable large, transactional browser store. Caching API responses in a SW would store authenticated data outside our control, so the SW is limited to static assets.

## Advantages
Edits survive refresh/crash; no authenticated data in Cache Storage.

## Disadvantages
Only previously opened documents are available; no offline queue for REST writes; storage can be cleared by the browser; SW updates are naive (cache-first assets, network-first navigation).

## Trade-offs
Simplicity and safety over breadth of offline features.

## Consequences
KNOWN_LIMITATIONS lists exactly what does not work offline.

## Implementation references
`web/public/sw.js`, `web/src/lib/collab.ts`, `web/src/lib/store.ts`
