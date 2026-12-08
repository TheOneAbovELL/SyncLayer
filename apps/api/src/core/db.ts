import mongoose from 'mongoose';
import { config } from './config.js';
import { logger } from './logger.js';

let memServer: { stop: () => Promise<boolean>; getUri: () => string } | undefined;

/** Connects to MONGODB_URI, or (non-production only) to an in-memory replica set. */
export async function connectDb(uri = config.MONGODB_URI): Promise<void> {
  if (!uri) {
    if (config.NODE_ENV === 'production') throw new Error('MONGODB_URI required in production');
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    const rs = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    memServer = rs;
    uri = rs.getUri();
    logger.warn('MONGODB_URI not set: using ephemeral in-memory MongoDB (data is lost on exit)');
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  await mongoose.syncIndexes();
}
export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  await memServer?.stop();
}
