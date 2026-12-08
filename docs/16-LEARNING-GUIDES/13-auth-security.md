# 13. Authentication and session security

## The concept
Prove identity once, then carry short-lived proof; make theft and replay hard.

## Why SyncLayer needs it
Accounts and workspaces are the trust boundary.

## How it works / how SyncLayer implements it
argon2id; 15-min JWT in memory; rotating 30-day refresh cookie (HttpOnly, SameSite=Strict, path-scoped, hashed server side); reuse detection with leeway; lockout; CSRF header on refresh.

## Source files
`modules/auth.ts`, `core/security.ts`, `lib/api.ts`, ADR-0008

## How to run it
Log in and inspect cookies in DevTools.

## How to test it
api tests (auth block).

## Common mistakes
Storing JWTs in localStorage; unlimited refresh reuse; user enumeration via error messages.

## Interview questions
- Why a leeway window?

## Possible improvements
MFA, key rotation, email-verification gates.
