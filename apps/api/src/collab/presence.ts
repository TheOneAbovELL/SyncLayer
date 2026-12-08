import { Redis } from 'ioredis';
import { config } from '../core/config.js';
import { User } from '../models/index.js';
import { logger } from '../core/logger.js';

const TTL_MS = 45_000;
interface Store {
  touch(ws: string, user: string): Promise<void>;
  leave(ws: string, user: string): Promise<void>;
  online(ws: string): Promise<string[]>;
}

class MemoryStore implements Store {
  private m = new Map<string, Map<string, number>>();
  async touch(ws: string, u: string) {
    (this.m.get(ws) ?? this.m.set(ws, new Map()).get(ws)!).set(u, Date.now());
  }
  async leave(ws: string, u: string) {
    this.m.get(ws)?.delete(u);
  }
  async online(ws: string) {
    const now = Date.now();
    const s = this.m.get(ws);
    if (!s) return [];
    for (const [u, t] of s) if (now - t > TTL_MS) s.delete(u);
    return [...s.keys()];
  }
}
/** Redis sorted set per workspace, score = last heartbeat. Shared across API instances; entries expire by score, never stored in MongoDB. */
class RedisStore implements Store {
  constructor(private r: Redis) {}
  async touch(ws: string, u: string) {
    await this.r.zadd(`presence:${ws}`, Date.now(), u);
    await this.r.pexpire(`presence:${ws}`, TTL_MS * 4);
  }
  async leave(ws: string, u: string) {
    await this.r.zrem(`presence:${ws}`, u);
  }
  async online(ws: string) {
    await this.r.zremrangebyscore(`presence:${ws}`, 0, Date.now() - TTL_MS);
    return this.r.zrange(`presence:${ws}`, 0, 200);
  }
}
/** Redis when configured; if Redis errors, presence falls back to process memory (single-instance accuracy) instead of silently disappearing. */
class ResilientStore implements Store {
  private mem = new MemoryStore();
  private warned = false;
  constructor(private redis: Store) {}
  private async run<T>(fn: (s: Store) => Promise<T>, mem: () => Promise<T>): Promise<T> {
    try {
      return await fn(this.redis);
    } catch (e) {
      if (!this.warned) {
        this.warned = true;
        logger.warn({ err: (e as Error).message }, 'redis unavailable: presence degraded to in-process memory');
      }
      return mem();
    }
  }
  touch(ws: string, u: string) {
    return this.run(
      (s) => s.touch(ws, u),
      () => this.mem.touch(ws, u),
    );
  }
  leave(ws: string, u: string) {
    return this.run(
      (s) => s.leave(ws, u),
      () => this.mem.leave(ws, u),
    );
  }
  online(ws: string) {
    return this.run(
      (s) => s.online(ws),
      () => this.mem.online(ws),
    );
  }
}
/** Factory so tests can build a store for any Redis URL (or none) without reloading modules. */
export function createPresence(redisUrl?: string) {
  let store: Store = new MemoryStore();
  if (redisUrl) {
    // enableOfflineQueue=false: commands fail fast while disconnected (so we can degrade) instead of queueing forever.
    const r = new Redis(redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: (n) => Math.min(n * 500, 5000) });
    r.on('error', () => undefined);
    store = new ResilientStore(new RedisStore(r));
  }
  return {
    kind: redisUrl ? 'redis' : 'memory',
    touch: (ws: string, u: string) => store.touch(ws, u).catch(() => undefined),
    leave: (ws: string, u: string) => store.leave(ws, u).catch(() => undefined),
    async list(ws: string) {
      const ids = await store.online(ws).catch(() => []);
      const users = await User.find({ _id: { $in: ids } }).select('name');
      return users.map((u) => ({ id: String(u._id), name: u.name }));
    },
  };
}
export const presence = createPresence(config.REDIS_URL);
