# 17. Docker and CI/CD

## The concept
Containers package the runtime; CI runs checks on every push.

## Why SyncLayer needs it
Reproducible environments and gated changes.

## How it works / how SyncLayer implements it
Dockerfiles + Compose + nginx proxy rules + a CI workflow with no deploy step. **None executed here.**

## Source files
`infrastructure/docker/*`, `docker-compose.yml`, `.github/workflows/ci.yml`

## How to run it
`docker compose up --build` (needs Docker).

## How to test it
Not verified.

## Common mistakes
Baking secrets into images; forgetting WebSocket upgrade headers in the proxy.

## Interview questions
- How do health checks drive rollouts?

## Possible improvements
Run them; add image scanning.
