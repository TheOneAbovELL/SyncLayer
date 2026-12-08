// Standalone worker process (docker compose `worker` service): same job loop as the API's embedded worker, without HTTP.
import { connectDb, disconnectDb } from './core/db.js';
import { runMigrations } from './core/migrate.js';
import { startWorker, stopWorker } from './core/worker.js';
import { logger } from './core/logger.js';
import { stopEventBridge } from './core/events.js';

await connectDb();
await runMigrations();
startWorker();
const stop = async (sig: string) => {
  logger.info({ sig }, 'worker shutting down');
  stopWorker();
  await stopEventBridge();
  await disconnectDb();
  process.exit(0);
};
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));
