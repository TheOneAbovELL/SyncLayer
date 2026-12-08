import http from 'node:http';
import { createApp } from './app.js';
import { config } from './core/config.js';
import { connectDb, disconnectDb } from './core/db.js';
import { attachCollab } from './collab/server.js';
import { logger } from './core/logger.js';
import { runMigrations } from './core/migrate.js';
import { startWorker, stopWorker } from './core/worker.js';
import { startEventBridge, stopEventBridge } from './core/events.js';

await connectDb();
await runMigrations();
await startEventBridge();
const server = http.createServer(createApp());
const collab = attachCollab(server);
if (config.WORKER_ENABLED === 'true') startWorker();
server.listen(config.API_PORT, () => logger.info({ port: config.API_PORT }, 'SyncLayer API listening'));

let closing = false;
async function shutdown(sig: string) {
  if (closing) return;
  closing = true;
  logger.info({ sig }, 'graceful shutdown');
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close();
  stopWorker();
  await collab.close(); // flushes derived text, closes sockets (clients reconnect and resync from their local state)
  await stopEventBridge();
  await disconnectDb();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (e) => logger.error({ err: e }, 'unhandledRejection'));
