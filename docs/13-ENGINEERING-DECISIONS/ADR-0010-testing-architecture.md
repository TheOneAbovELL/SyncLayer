# ADR-0010: Real-database integration tests + two-browser E2E
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0010

## Context
Collaboration and tenancy bugs hide in mocks.

## Problem
Test pyramid shape.

## Alternatives considered
Mock Mongoose; Testcontainers; in-memory MongoDB.

## Decision
`mongodb-memory-server` replica set for integration/collab tests (real queries, transactions, indexes); Playwright with two browser contexts for E2E; offline test against the production build.

## Rationale
Realistic and runnable with only Node installed.

## Advantages
Caught six real defects during development.

## Disadvantages
First run downloads ~600 MB; Windows binary ≠ production MongoDB version/config; E2E suite ~1 minute; Chromium only.

## Trade-offs
Fidelity over speed.

## Consequences
CI would need cache for the Mongo binary.

## Implementation references
`apps/api/test/*`, `apps/web/e2e/*`, `apps/web/playwright.config.ts`
