// Entry point for Vercel: the same API and WebSocket gateway as server.ts, exported as an HTTP server instead of listening.
// No worker process runs there, so jobs are driven by traffic and by a daily scheduled request (see core/worker.ts).
import http from 'node:http';
import { createApp } from './app.js';
import { config } from './core/config.js';
import { connectDb } from './core/db.js';
import { attachCollab } from './collab/server.js';
import { logger } from './core/logger.js';
import { runMigrations } from './core/migrate.js';
import { runDueJobs } from './core/worker.js';
import { startEventBridge } from './core/events.js';

if (config.MAIL_DRIVER !== 'smtp') logger.warn('no SMTP_HOST: invitations, password resets and verification mail will not arrive');
await connectDb();
await runMigrations();
await startEventBridge();

/**
 * The rewrites in vercel.json send these addresses to this function, which normally still sees what the browser asked
 * for. Should it be handed the function's own address instead, the original comes from the rewrite's __route value.
 */
function restorePath(req: http.IncomingMessage) {
  const url = new URL(req.url ?? '/', 'http://x');
  const route = url.searchParams.get('__route');
  if (!url.pathname.startsWith('/api/server') || !route || !/^\/(api\/v1\/|api\/cron\/jobs$|collab\/|events$|healthz$|readyz$)/.test(route)) return;
  url.searchParams.delete('__route');
  req.url = route + url.search;
}

const app = createApp();
const server = http.createServer((req, res) => {
  restorePath(req);
  runDueJobs();
  app(req, res);
});
server.on('upgrade', restorePath); // registered first, so the gateway sees the restored address
attachCollab(server);

export default server;
