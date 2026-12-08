#!/usr/bin/env bash
# SyncLayer cloud environment setup (Ubuntu/Debian with Node >= 20 preinstalled).
#
# Idempotent: safe to re-run. Performs no git operations and needs no pre-existing secrets.
# Status: reviewed and syntax-checked (`bash -n`) on the author's Windows machine; NOT executed in a
# Linux cloud environment yet. Treat the first cloud run as the real verification.
set -euo pipefail
umask 077   # files created below (.env, data dirs) are private to the current user

SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
MONGO_PORT="${MONGO_PORT:-27017}"
MONGO_DBPATH="${MONGO_DBPATH:-$HOME/.synclayer/mongo}"
log() { printf '\n==> %s\n' "$*"; }
wait_for() { # wait_for <description> <timeout-seconds> <command...>
  local what="$1" t="$2"; shift 2
  for _ in $(seq 1 "$t"); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done
  echo "ERROR: timed out waiting for $what" >&2; return 1
}

command -v node >/dev/null || { echo "ERROR: Node.js is required" >&2; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "ERROR: Node >= 20 required" >&2; exit 1; }

# 1. System packages: Redis (queues / pub-sub / presence) and tools used below.
log "Installing Redis"
$SUDO apt-get update -y
$SUDO apt-get install -y redis-server curl gnupg lsb-release openssl

# 2. MongoDB Community. If it cannot be installed (e.g. apt egress blocked), the API's tests and dev
#    server fall back to mongodb-memory-server, so this step is non-fatal.
if ! command -v mongod >/dev/null 2>&1; then
  log "Installing MongoDB 8.0"
  {
    curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | $SUDO gpg --dearmor --yes -o /usr/share/keyrings/mongodb-8.0.gpg &&
    echo "deb [signed-by=/usr/share/keyrings/mongodb-8.0.gpg] https://repo.mongodb.org/apt/ubuntu $(lsb_release -cs)/mongodb-org/8.0 multiverse" \
      | $SUDO tee /etc/apt/sources.list.d/mongodb-org-8.0.list >/dev/null &&
    $SUDO apt-get update -y && $SUDO apt-get install -y mongodb-org
  } || echo "WARN: mongod could not be installed; using mongodb-memory-server fallback (needs fastdl.mongodb.org)"
fi

# 3. Project dependencies (skipped until the repository has a package.json).
if [ -f package.json ]; then
  log "Installing Node dependencies"
  if [ -f package-lock.json ]; then npm ci; else npm install; fi
  npx playwright install --with-deps chromium || echo "WARN: Playwright browser install failed (E2E tests unavailable)"
fi

# 4. Start services (idempotent) and wait until they are really ready.
log "Starting Redis"
redis-cli -p 6379 ping >/dev/null 2>&1 || redis-server --daemonize yes --bind 127.0.0.1 >/dev/null
wait_for "Redis" 20 redis-cli -p 6379 ping

if command -v mongod >/dev/null 2>&1; then
  log "Starting MongoDB (replica set rs0: required for transactions)"
  mkdir -p "$MONGO_DBPATH"
  if ! pgrep -x mongod >/dev/null 2>&1; then
    mongod --fork --logpath "$MONGO_DBPATH/mongod.log" --dbpath "$MONGO_DBPATH" \
      --replSet rs0 --bind_ip 127.0.0.1 --port "$MONGO_PORT" >/dev/null
  fi
  SH="$(command -v mongosh || true)"
  if [ -n "$SH" ]; then
    wait_for "mongod" 30 "$SH" --quiet --port "$MONGO_PORT" --eval 'db.runCommand({ping:1}).ok'
    # Explicit member host: a bare rs.initiate() advertises the machine hostname, which may not resolve.
    "$SH" --quiet --port "$MONGO_PORT" --eval \
      "try { rs.status().ok } catch (e) { rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:${MONGO_PORT}'}]}) }" >/dev/null
    wait_for "replica-set PRIMARY" 30 "$SH" --quiet --port "$MONGO_PORT" --eval 'if(!db.hello().isWritablePrimary) quit(1)'
  else
    echo "WARN: mongosh not found; replica set not initialised" >&2
  fi
fi

# 5. Environment file: created from the template; blank secrets are generated once and never overwritten.
if [ -f .env.example ]; then
  [ -f .env ] || cp .env.example .env
  chmod 600 .env 2>/dev/null || true
  for k in JWT_ACCESS_SECRET JWT_REFRESH_SECRET COOKIE_SECRET; do
    if grep -Eq "^${k}=$" .env; then
      sed -i "s|^${k}=\$|${k}=$(openssl rand -hex 32)|" .env   # hex output contains no '|' or '&'
    fi
  done
fi
log "SyncLayer cloud setup complete."
