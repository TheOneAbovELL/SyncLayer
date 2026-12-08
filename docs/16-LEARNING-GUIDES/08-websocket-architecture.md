# 08. WebSocket architecture

## The concept
A persistent bidirectional connection; needs its own auth, limits, heartbeats and reconnection.

## Why SyncLayer needs it
Live co-editing and push notifications cannot use request/response.

## How it works / how SyncLayer implements it
HTTP server `upgrade` event → verify JWT → authorize document → hand to `ws`. Two endpoints: `/collab/:docId` (binary Yjs) and `/events` (JSON presence + notifications). Ping/pong every 30 s, 2 MiB frame cap, 300 msgs/s cap, access re-check every 30 s.

## Source files
`collab/server.ts`, `lib/collab.ts`, `lib/hooks.ts useEvents`

## How to run it
Open DevTools → Network → WS while editing.

## How to test it
`collab.test.ts` (401/403, viewer, awareness).

## Common mistakes
Authenticating after upgrade; no backpressure/limits; assuming one server instance.

## Interview questions
- How would you scale this to many instances?

## Possible improvements
Document-affine routing or Redis relay; per-IP connection caps.
