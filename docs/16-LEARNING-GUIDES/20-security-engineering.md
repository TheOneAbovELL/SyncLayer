# 20. Security engineering

## The concept
Threat-model, defend in depth, test the defenses.

## Why SyncLayer needs it
Multi-tenant collaboration holds sensitive data.

## How it works / how SyncLayer implements it
See SECURITY.md: validation, RBAC, isolation tests, file checks, headers, rate limits, audit trail, dependency audit that found an open redirect.

## Source files
SECURITY.md

## How to run it
Run the isolation tests.

## How to test it
api tests + web `safeNext` test.

## Common mistakes
Fixing only what the scanner names (we also audited our own usage).

## Interview questions
- What gaps remain?

## Possible improvements
Pen test, MFA, tamper-evident audit.
