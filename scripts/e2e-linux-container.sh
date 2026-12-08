#!/usr/bin/env bash
# Runs the Playwright suite in Microsoft's official Playwright Linux image against the running compose stack.
# Used for engines that do not work natively on the host (Firefox failed to launch on this Windows build).
#   bash scripts/e2e-linux-container.sh [firefox|webkit|chromium]
# Start the stack with test-friendly limits first (see docs/17-FINAL-REPORTS/FINAL-HANDOVER.md). The repo is mounted read-only.
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSER="${1:-firefox}"; shift || true
VERSION=$(sed -n 's/.*"version": "\([^"]*\)".*/\1/p' node_modules/@playwright/test/package.json | head -1)
docker run --rm --network host --ipc host -v "$PWD:/repo:ro" -w /repo/apps/web \
  -e E2E_EXTERNAL=1 -e E2E_BASE_URL=http://localhost:18080 -e E2E_API_URL=http://localhost:18080/api/v1 \
  -e MAILPIT_URL=http://localhost:8025 -e E2E_BROWSERS="$BROWSER" -e SHOT_DIR=/tmp/shots \
  "mcr.microsoft.com/playwright:v${VERSION}-noble" \
  node /repo/node_modules/@playwright/test/cli.js test --output=/tmp/results --reporter=line "$@"
