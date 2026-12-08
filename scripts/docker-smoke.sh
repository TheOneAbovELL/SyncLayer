#!/usr/bin/env bash
# Smoke/verification checks for the compose stack (run from the repo root, with the stack already up).
# Verifies: health, Redis in use, SMTP delivery through the worker, graceful shutdown, and data persistence across down/up.
# Never uses `prune` and never removes volumes.
set -uo pipefail
PORT="${WEB_PORT:-18080}"; BASE="http://localhost:${PORT}"; MAIL="http://localhost:8025"
pass=0; fail=0
ok()  { echo "PASS  $*"; pass=$((pass+1)); }
bad() { echo "FAIL  $*"; fail=$((fail+1)); }
json() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }

for s in mongo redis mailpit api worker web; do
  st=$(docker compose ps --format '{{.Service}} {{.Health}}' | awk -v s="$s" '$1==s{print $2}')
  [ "$st" = "healthy" ] && ok "service $s healthy" || bad "service $s health='$st'"
done
[ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/healthz)" = 200 ] && ok "web /healthz" || bad "web /healthz"
# security headers on the SPA shell and on hashed assets (nginx drops server-level add_header in locations that add their own)
asset=$(curl -s $BASE/ | grep -o '/assets/[^"]*\.js' | head -1)
for p in /login "$asset"; do
  h=$(curl -sI "$BASE$p" | tr -d '\r')
  echo "$h" | grep -qi "^content-security-policy: default-src 'self'; script-src 'self';" && echo "$h" | grep -qi '^x-frame-options: DENY' && echo "$h" | grep -qi '^x-content-type-options: nosniff' \
    && ok "security headers (CSP, XFO, nosniff) on $p" || bad "missing security headers on $p"
done
rz=$(docker compose exec -T api wget -qO- http://127.0.0.1:4000/readyz); echo "$rz" | grep -q '"ready"' && ok "api /readyz reports ready (db connected)" || bad "api /readyz: $rz"
[ "$(docker compose exec -T mongo mongosh --quiet --eval 'db.hello().isWritablePrimary')" = true ] && ok "mongo is writable primary of a replica set" || bad "mongo not primary"

# register -> mail through the worker/SMTP -> Mailpit
email="smoke$(date +%s)@smoke.test"
reg=$(curl -s -X POST $BASE/api/v1/auth/register -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"name\":\"Smoke\",\"password\":\"correct-horse-battery\"}")
tok=$(echo "$reg" | json "d['accessToken']" 2>/dev/null); [ -n "$tok" ] && ok "register via nginx -> api" || bad "register: $reg"
for i in $(seq 1 20); do n=$(curl -s "$MAIL/api/v1/search?query=to:$email" | json "d['messages_count']" 2>/dev/null); [ "${n:-0}" -ge 1 ] && break; sleep 1; done
[ "${n:-0}" -ge 1 ] && ok "verification email delivered over SMTP (api -> outbox -> worker -> mailpit)" || bad "no email in mailpit for $email"

# websocket upgrade through nginx (101 expected; 401/400 acceptable proof it reaches the api rather than nginx 404)
code=$(curl -s -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "$BASE/events?token=bad")
case "$code" in 101|400|401|403) ok "/events reaches the api through nginx (HTTP $code for a bad token)";; *) bad "/events returned $code";; esac

# redis in use for presence
docker compose exec -T redis redis-cli dbsize >/dev/null && ok "redis reachable ($(docker compose exec -T redis redis-cli dbsize | tr -d '\r'))" || bad "redis"

# persistence across a full down/up (volumes kept)
docker compose down 2>&1 | tail -1
docker compose up -d --wait 2>&1 | tail -1
login=$(curl -s -X POST $BASE/api/v1/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"password\":\"correct-horse-battery\"}")
echo "$login" | grep -q accessToken && ok "user survived down/up (mongo volume persisted)" || bad "login after restart: $login"

# graceful shutdown: should exit well inside the 20s grace period, via SIGTERM handlers
s=$(date +%s); docker compose stop api worker >/dev/null 2>&1; e=$(date +%s)
echo "stop took $((e-s))s"; [ $((e-s)) -lt 15 ] && ok "api+worker stopped gracefully in $((e-s))s (no SIGKILL timeout)" || bad "slow stop $((e-s))s"
docker compose logs api worker 2>&1 | grep -E "graceful shutdown|worker shutting down" | sed 's/^/      /' | cut -c1-160 | tail -4
docker compose ps -a --format '{{.Service}} exit={{.ExitCode}}' | grep -E '^(api|worker)'
docker compose start api worker >/dev/null 2>&1
echo "== $pass passed, $fail failed =="; [ "$fail" = 0 ]
