# ADR-0005: Raw WebSocket (ws) for collaboration and events; no Socket.IO
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0005

## Context
Need authenticated, authorized, low-overhead channels for Yjs and for presence/notifications.

## Problem
Choose transport.

## Alternatives considered
Socket.IO for everything; SSE + POST; y-websocket server as-is.

## Decision
`ws` with two path-based endpoints: `/collab/:docId` speaking the y-websocket binary protocol plus two SyncLayer messages (flush/ack, read-only), and `/events` (JSON). JWT checked at upgrade; access re-checked every 30 s.

## Rationale
The y-websocket protocol is the interoperable standard for Yjs clients; adding Socket.IO would wrap binary frames for no gain; we still needed custom auth and ack messages, so we own the server.

## Advantages
Smaller dependency surface; protocol interoperable with y-websocket clients.

## Disadvantages
No built-in rooms/adapter, so no multi-instance fan-out; token travels in the URL query; we maintain protocol code.

## Trade-offs
Control and simplicity vs batteries (the Socket.IO Redis adapter).

## Consequences
Multi-instance needs document-affine routing or a Redis relay (not built).

## Implementation references
`collab/server.ts`, `web/src/lib/collab.ts`, `web/src/lib/hooks.ts useEvents`
