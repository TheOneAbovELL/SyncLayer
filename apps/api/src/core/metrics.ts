export const metrics = { requests: 0, errors5xx: 0, collabConnections: 0, eventConnections: 0, syncFailures: 0, latencyMsSum: 0 };
export function renderMetrics(): string {
  return [
    `synclayer_http_requests_total ${metrics.requests}`,
    `synclayer_http_5xx_total ${metrics.errors5xx}`,
    `synclayer_http_latency_ms_sum ${metrics.latencyMsSum.toFixed(1)}`,
    `synclayer_collab_connections ${metrics.collabConnections}`,
    `synclayer_event_connections ${metrics.eventConnections}`,
    `synclayer_sync_failures_total ${metrics.syncFailures}`,
    '',
  ].join('\n');
}
