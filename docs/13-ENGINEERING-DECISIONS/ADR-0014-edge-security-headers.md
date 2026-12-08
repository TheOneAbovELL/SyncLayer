# ADR-0014: security headers and a strict Content-Security-Policy at the nginx edge

**Status:** accepted (2026-12-07)

## Context
The API sets its own headers with `helmet`, but the single-page app (HTML, JS, CSS, service worker) is served by nginx. A header check against the running Docker stack showed that **no security header at all reached the browser for the SPA**. nginx's `add_header` is inherited only by locations that declare no `add_header` of their own, and every SPA location declared `Cache-Control`. The intended `X-Frame-Options`/`nosniff` headers were silently dropped, and no CSP existed. The page also contained an inline `<script>` (theme bootstrap), which a strict CSP would block.

## Decision
* All edge headers live in `infrastructure/docker/security-headers.conf`, which **every** static location `include`s. A comment explains the inheritance trap.
* CSP: `default-src 'self'; script-src 'self'` (no inline script, no eval), `style-src 'self' 'unsafe-inline'` (React `style` props and collaboration-cursor colours need inline styles), `img-src 'self' blob: data:` (avatars and document images are fetched with credentials and shown as `blob:` URLs), `connect-src 'self'` plus explicit same-host `ws:`/`wss:`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`.
* The theme bootstrap moved from an inline script to `/theme-init.js`, still loaded synchronously in `<head>` so dark mode never flashes.
* Plus `Permissions-Policy` (camera, mic, geolocation, payment off), `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy`. HSTS is written but commented out until TLS terminates in front of nginx.

## Alternatives
Nonce-based CSP (needs templated HTML per response, not possible with a static nginx root); `'unsafe-inline'` for scripts (defeats the purpose); hashing the inline script (brittle on every edit).

## Consequences
* XSS impact is reduced: injected markup cannot run inline script or load script from another origin.
* `'unsafe-inline'` for styles remains a known weakening. Style injection cannot execute script, but it can still be used for UI redressing.
* Verified by `scripts/docker-smoke.sh` (headers present on `/login` and a hashed asset) and by the Playwright sweep, which fails on any CSP violation in the console while running against the Docker stack.
* Dev servers (Vite) do not send the CSP. The policy is only exercised through the Docker/nginx path.
