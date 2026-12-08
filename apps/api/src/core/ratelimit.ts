// Where rate-limit counters live. One long-running server keeps them in memory; on Vercel, where requests spread over
// short-lived instances, they are shared through Redis so the limits still mean something.
import { Redis } from 'ioredis';
import type { Options, Store } from 'express-rate-limit';
import { config } from './config.js';
import { serverless } from './runtime.js';

let redis: Redis | undefined;

export class RedisRateStore implements Store {
  private windowMs = 60_000;
  constructor(
    private client: Redis,
    readonly prefix: string,
  ) {}
  init(options: Options) {
    this.windowMs = options.windowMs;
  }
  async increment(key: string) {
    const k = this.prefix + key;
    // the first request of a window creates the counter with its expiry; later ones only count
    const replies = await this.client.multi().set(k, 0, 'PX', this.windowMs, 'NX').incr(k).pttl(k).exec();
    const totalHits = Number(replies?.[1]?.[1]);
    if (!totalHits) throw new Error('rate limit counter unavailable');
    return { totalHits, resetTime: new Date(Date.now() + Math.max(Number(replies![2][1]), 0)) };
  }
  async decrement(key: string) {
    await this.client.decr(this.prefix + key);
  }
  async resetKey(key: string) {
    await this.client.del(this.prefix + key);
  }
}

/** Spread into a rateLimit() call. If Redis is unreachable, requests are let through rather than failed. */
export function limiterStore(name: string): { store?: Store; passOnStoreError?: boolean } {
  if (!serverless || !config.REDIS_URL) return {};
  if (!redis) {
    redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1 });
    redis.on('error', () => undefined);
  }
  return { store: new RedisRateStore(redis, `synclayer:rate:${name}:`), passOnStoreError: true };
}
