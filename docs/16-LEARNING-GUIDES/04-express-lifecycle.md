# 04. Express middleware and request lifecycle

## The concept
A request flows through an ordered chain of middleware; the first to respond ends it; errors skip to the error handler.

## Why SyncLayer needs it
Security headers, auth, validation and logging must run in the right order for every route.

## How it works / how SyncLayer implements it
`app.ts`: request-id → pino-http → helmet → CORS → body parser → cookies → metrics → rate limit → routers; per-route `requireAuth`, `requireWorkspace(action)`, `wrap(handler)`; failures throw `HttpError` → `errorHandler`.

## Source files
`app.ts`, `core/http.ts`, `core/errors.ts`

## How to run it
Call `GET /healthz` and an authenticated route with curl and compare headers.

## How to test it
`api.test.ts › observability`, isolation tests.

## Common mistakes
Putting auth after a route; forgetting `wrap` so a rejected promise hangs the request; leaking stack traces.

## Interview questions
- Why do non-members get 404 instead of 403?

## Possible improvements
Add per-route latency histograms.
