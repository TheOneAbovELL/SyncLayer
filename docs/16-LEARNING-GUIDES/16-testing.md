# 16. Testing architecture

## The concept
Pyramid: unit, integration with real dependencies, E2E in a real browser.

## Why SyncLayer needs it
Collaboration and tenancy bugs hide behind mocks.

## How it works / how SyncLayer implements it
Vitest + Supertest against an in-memory MongoDB replica set; WebSocket tests with real Yjs clients; Playwright with two browser contexts; offline test on the production build.

## Source files
`apps/api/test/*`, `apps/web/e2e/*`, ADR-0010

## How to run it
`npm test`; `npm run e2e -w @synclayer/web`.

## How to test it
That is the guide.

## Common mistakes
Over-specified assertions (see BUG-FIX-LOG #9); sharing module state between test files.

## Interview questions
- What did each layer catch?

## Possible improvements
ESLint, axe, multi-browser, chaos tests.
