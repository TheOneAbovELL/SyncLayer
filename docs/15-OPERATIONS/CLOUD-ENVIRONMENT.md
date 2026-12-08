# Cloud environment settings

Setup script: `scripts/cloud-setup.sh`. Status: written, not yet executed anywhere.

## Network access (allowlist)
| Host | Purpose |
|---|---|
| registry.npmjs.org | npm packages |
| repo.mongodb.org, www.mongodb.org | MongoDB apt repo and signing key |
| fastdl.mongodb.org | mongodb-memory-server binary download (test fallback) |
| Ubuntu/Debian apt mirrors | redis-server, system libraries |
| cdn.playwright.dev, playwright.azureedge.net, playwright.download.prss.microsoft.com | Playwright browser downloads |

No GitHub access is requested or needed.

## Secrets
None are stored in the environment. JWT and cookie secrets are generated per
session by the setup script. Production secrets (S3, SMTP, Sentry) belong in the
deployment host's secret store.

## Variables
See `.env.example` for the full list and defaults.

## Docker
Docker is not available on the development machine. Any Dockerfile or Compose
file added later has NOT been executed or verified here.
