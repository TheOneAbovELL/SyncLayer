# Offline-first engineering

## 1. Three different things that must never be conflated
| Layer | Where | Meaning | UI wording |
|---|---|---|---|
| Local persistence | IndexedDB `synclayer-doc-<id>` via `y-indexeddb` | the edit survives refresh/crash on **this device** | "Saved on this device" |
| Transport | WebSocket | the edit was **sent** | "Syncing…" |
| Remote durability | MongoDB, confirmed by server ack (msg 5) | the edit is **stored on the server** | "Synced with server" |

`pending` ("Pending sync") means local changes exist that the server has not acknowledged. The flag is also written to `localStorage` (`sl-pending-<docId>`) so a refresh while offline still shows it. Success is never displayed for local-only data (unit-tested label set + E2E asserts `pending` while offline).

## 2. What works offline (and what does not)
Works: opening a **previously opened** document, editing it, refreshing the tab, closing and reopening the browser, reconnecting and merging with other people's concurrent edits.
Does **not** work: opening a document that was never opened on this device (nothing cached), creating documents/projects/tasks (REST writes fail while offline - there is no offline write queue for them), search, notifications.

## 3. Components
* `public/sw.js` - caches the SPA shell (index.html + hashed assets) so a **reload while offline** boots. Never caches `/api`, `/collab`, `/events`. Registered in production builds only.
* `lib/store.ts` - caches `{id,name,email}` in localStorage so an offline cold start can open cached documents; no tokens are stored.
* `lib/api.ts` - distinguishes "refresh failed because the network is down" (keep working) from "refresh rejected" (session invalid).
* `lib/collab.ts` - the state machine and the three layers above.
* `pages/docs.tsx` - metadata query uses `networkMode: 'offlineFirst'`; last known write access is cached (`sl-access-<id>`) so a read-only user does not get an editable editor offline.

## 4. Sequence: offline edit, refresh, reconnect

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client (Y.Doc + IndexedDB)
  participant S as Server
  U->>C: types while offline
  C->>C: update -> IndexedDB, pending flag=1, state "Pending sync"
  U->>C: refresh page (service worker serves shell)
  C->>C: IndexedDB replays updates into Y.Doc, flag still 1 -> "Pending sync"
  Note over C,S: network returns
  C->>S: connect (refresh token if needed), sync step 1/2
  S-->>C: remote edits made meanwhile
  C->>S: local diff
  C->>S: flush request (5)
  S-->>C: [5, ok=1]
  C->>C: flag=0 -> "Synced with server"
```

## 5. Authentication expiry
Access tokens last 15 min. On reconnect the provider refreshes first. If the refresh cookie is invalid/expired (server answers 401), `connection-error` handling marks `failed` and shows "Session expired. Your edits are saved on this device; sign in again to sync." The IndexedDB copy is kept. *Known gap:* after signing in again the user must reopen the document for the provider to reconnect (KNOWN_LIMITATIONS).

## 6. Storage failures
If IndexedDB cannot be opened (private mode, quota, policy) `storageError` is set and the banner says edits are only in memory until synced. The editor stays usable; durability then depends on the connection. Tested only by code review - there is no automated test that forces an IndexedDB failure (listed as not verified).

## 7. Conflict resolution
There is no "conflict": offline and online edits are merged by the CRDT. A genuinely semantic conflict (both rewrite the same sentence) yields interleaved/duplicated text that the humans must tidy; version history lets them go back.

## 8. Reproduce and test
Automated (production build, real browsers, two users): `npm run e2e -w @synclayer/web` → `e2e/offline.spec.ts` ("offline edit survives a browser refresh…"). The test follows the full real-world scenario:
1. User A opens a document and goes offline.
2. A edits and refreshes the page; the edit is still there and the document shows *Pending*.
3. User B edits the same document online.
4. A reconnects; both clients converge to identical text containing both edits.
5. **Final iteration addition:** when run against Docker, the test restarts the `api` and `worker` containers (`E2E_RESTART_CMD`). It then opens the document in a brand-new browser profile with an empty IndexedDB and asserts that the merged text comes from the server, which proves the converged state was persisted.

Results: Chromium on dev servers and on Docker, plus Firefox and WebKit on Docker (see the final report for the per-engine results).

`e2e/signout.spec.ts` covers shared-computer safety: unsynced offline edits trigger a warning dialog; confirming sign-out deletes every `synclayer-doc-*` IndexedDB database and the cached identity.
Manual: build (`npm run build`), serve with `npx vite preview` (port 4173) + API on 4000, open a document, DevTools → Network → Offline, type, press F5, observe "Pending sync", go online, observe "Synced with server".
Caveat: Chromium's offline emulation does not close already-open WebSockets, so the test severs the socket through an opt-in hook (`localStorage sl-e2e=1` exposes `window.__slProvider`).
