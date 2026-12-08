# 14. Multi-tenant authorization

## The concept
One deployment serving many organizations whose data must never mix.

## Why SyncLayer needs it
Workspaces are tenants; users belong to several.

## How it works / how SyncLayer implements it
Membership gate + role table + `workspace` filter on every query + per-document access + 404 for outsiders.

## Source files
`core/http.ts`, `doc-access.ts`, `shared/src/index.ts`

## How to run it
Call an API with a token from a non-member.

## How to test it
`api.test.ts › multi-tenant isolation`

## Common mistakes
Trusting ids from the client; forgetting the tenant filter in a new query; leaking existence via 403.

## Interview questions
- How would you enforce tenancy automatically?

## Possible improvements
Query helper that injects the tenant, CI lint rule.
