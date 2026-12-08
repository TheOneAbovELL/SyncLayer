# 11. Offline-first architecture

## The concept
Local storage is the primary copy; the network synchronizes it.

## Why SyncLayer needs it
Users on bad connections must not lose work.

## How it works / how SyncLayer implements it
IndexedDB (y-indexeddb) + service-worker shell + pending flag + server ack; three-layer state model.

## Source files
`lib/collab.ts`, `public/sw.js`, `08-OFFLINE-SYNCHRONIZATION/OFFLINE-FIRST-ENGINEERING.md`

## How to run it
DevTools → Offline, type, refresh, go online.

## How to test it
`e2e/offline.spec.ts` (production build).

## Common mistakes
Showing "saved" when only local; caching authenticated API data in a service worker.

## Interview questions
- What does "synced" mean here?

## Possible improvements
Offline write queue for tasks; retry UI after auth expiry.
