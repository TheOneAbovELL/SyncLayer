# ADR-0002: Modular monolith, no repository layer
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0002

## Context
One team, one deployable, early product.

## Problem
Decide service boundaries and layering.

## Alternatives considered
Microservices; NestJS modules with repositories; hexagonal architecture with ports.

## Decision
Single Express process with one file per domain module under `modules/`, pure logic extracted where it is testable (`tasks.domain.ts`, `doc-access.ts`), Mongoose models used directly (no repository wrapper).

## Rationale
Network hops and distributed transactions add cost without benefit at this size. A repository wrapper around Mongoose would have exactly one implementation.

## Advantages
Simple deploy, easy local run, in-process event bus, atomic cross-module operations.

## Disadvantages
Module files mix routing and application logic (larger files); boundaries rely on discipline; the collab gateway shares the API process and its failure domain.

## Trade-offs
Extract only with evidence: e.g. collab gateway if WebSocket load needs different scaling; a worker for notifications/reminders.

## Consequences
Moving to services will require carving `collab/` and `services.ts` out first.

## Implementation references
`apps/api/src/app.ts`, `apps/api/src/modules/*`
