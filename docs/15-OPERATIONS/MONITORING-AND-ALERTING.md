# Monitoring and alerting

## Signals that exist
| Signal | Where | Notes |
|---|---|---|
| Structured JSON logs (pino) | `docker compose logs -f api worker` | request id in `x-request-id` and every log line; auth headers, cookies, passwords and tokens redacted; query strings dropped |
| `GET /healthz` (web) | nginx, published | liveness of the front door |
| `GET /healthz`, `GET /readyz` (api) | internal only (not proxied) | readiness = MongoDB connected; used by the container health check |
| Worker heartbeat | `WORKER_HEARTBEAT_FILE` touched after every successful queue poll | container turns `unhealthy` if the loop stalls or the DB is unreachable for > 30 s |
| `GET /metrics` (api) | internal only | Prometheus text: `synclayer_http_requests_total`, `_http_5xx_total`, `_http_latency_ms_sum`, `_collab_connections`, `_event_connections`, `_sync_failures_total` |
| Outbox state | MongoDB `outboxjobs` | `db.outboxjobs.countDocuments({status:'dead'})` = undeliverable mail; `{status:'pending', runAt:{$lt: new Date(Date.now()-600000)}}` = backlog |
| Container health | `docker compose ps` | all six services report `healthy` when OK |

## Suggested alerts
* API readiness failing > 1 min; worker `unhealthy`.
* 5xx ratio > 2 % over 5 min.
* `synclayer_sync_failures_total` increasing: document updates are not being persisted (data at risk; clients keep them as Pending).
* Dead outbox jobs > 0 (email provider rejecting); pending backlog older than 10 min.
* Disk usage of the Mongo and uploads volumes > 80 %.

## Not implemented
Latency histograms/percentiles and per-route labels, job metrics in `/metrics`, tracing, an error-tracking SDK, log shipping. Recommended next step: OpenTelemetry for HTTP + Mongo spans and a histogram per route.

## Quick commands (Windows host, WSL engine)
```powershell
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && docker compose ps"
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && docker compose logs --tail 100 api worker"
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && docker compose exec -T api wget -qO- http://127.0.0.1:4000/metrics"
```
