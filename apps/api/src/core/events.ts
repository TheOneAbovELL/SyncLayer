// Fan-out of events to a user's open sockets. Sockets live in the API process, but events are also produced by the worker
// (reminders) and could be produced by another API instance, so with Redis configured events travel over Redis publish/subscribe.
// Notifications themselves are durable in MongoDB; this channel only makes them appear immediately.
import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';
import { config } from './config.js';
import { logger } from './logger.js';
import { background } from './runtime.js';

export const bus = new EventEmitter();
bus.setMaxListeners(0);
const CHANNEL = 'synclayer:user-events';
let publisher: Redis | undefined;
let subscriber: Redis | undefined;

const local = (userId: string, event: string, payload: unknown) => bus.emit(`user:${userId}`, event, payload);

export function emitToUser(userId: string, event: string, payload: unknown, redisUrl = config.REDIS_URL) {
  if (!redisUrl) return void local(userId, event, payload);
  if (!publisher) {
    publisher = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    publisher.on('error', () => undefined);
  }
  // If publishing fails, still deliver to sockets in this process.
  background(publisher.publish(CHANNEL, JSON.stringify({ userId, event, payload })).catch(() => local(userId, event, payload)));
}

/** Called by processes that hold sockets (the API): forwards published events to local listeners. */
export async function startEventBridge(redisUrl = config.REDIS_URL) {
  if (!redisUrl || subscriber) return;
  subscriber = new Redis(redisUrl, { maxRetriesPerRequest: null });
  subscriber.on('error', () => undefined);
  subscriber.on('message', (_channel, raw) => {
    try {
      const m = JSON.parse(raw) as { userId: string; event: string; payload: unknown };
      local(m.userId, m.event, m.payload);
    } catch (e) {
      logger.warn({ err: e }, 'bad event message');
    }
  });
  await subscriber.subscribe(CHANNEL).catch((e) => logger.warn({ err: (e as Error).message }, 'event bridge not subscribed yet'));
}

export async function stopEventBridge() {
  publisher?.disconnect();
  subscriber?.disconnect();
  publisher = subscriber = undefined;
}
