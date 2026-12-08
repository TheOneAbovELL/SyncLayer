# ADR-0017: TOTP two-factor sign-in and fragment email links
**Status:** accepted (2026-12-07, v1.1)

## Decision
TOTP per RFC 6238 (own small implementation tested against the published vectors); secrets encrypted with AES-256-GCM using a key derived from a server secret; used time steps rejected; eight hashed single-use recovery codes; the code is asked only after the password is verified. Email links carry their token in the URL fragment.

## Alternatives
SMS codes (cost, SIM swap); passkeys (better, more work: future); query-string tokens (leak into logs).

## Consequences
Rotating the server secret forces recovery-code sign-in for enrolled users.
