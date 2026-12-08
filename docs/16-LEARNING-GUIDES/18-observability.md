# 18. Observability

## The concept
Logs, metrics, traces to answer "what is the system doing?".

## Why SyncLayer needs it
Sync failures must be visible before users complain.

## How it works / how SyncLayer implements it
Structured redacted logs with request ids; `/healthz`, `/readyz`, `/metrics` incl. `sync_failures_total`.

## Source files
`core/logger.ts`, `core/metrics.ts`, `app.ts`

## How to run it
`curl localhost:4000/metrics`.

## How to test it
`api.test.ts › observability`

## Common mistakes
Logging tokens/passwords; alerting on averages only.

## Interview questions
- Which metric tells you data is at risk?

## Possible improvements
Histograms, tracing, Sentry.
