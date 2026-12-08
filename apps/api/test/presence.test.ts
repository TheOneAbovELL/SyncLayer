import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Redis } from 'ioredis';
import { connectDb, disconnectDb } from '../src/core/db.js';
import { User } from '../src/models/index.js';
import { createPresence } from '../src/collab/presence.js';

beforeAll(async () => { await connectDb(); });
afterAll(async () => { await disconnectDb(); });

// Runs only when a real Redis is provided (docker compose test overlay): REDIS_URL=redis://127.0.0.1:6380
describe.runIf(!!process.env.REDIS_URL)('presence on a real Redis', () => {
  it('stores heartbeats in a Redis sorted set, lists online users, and removes them on leave', async () => {
    const presence = createPresence(process.env.REDIS_URL);
    const u = await User.create({ email: `p${Date.now()}@t.dev`, name: 'Pres Ence', passwordHash: 'x' });
    const ws = `ws-${Date.now()}`;
    await presence.touch(ws, String(u._id));
    expect((await presence.list(ws)).map((x) => x.name)).toEqual(['Pres Ence']);
    const raw = new Redis(process.env.REDIS_URL!); // independent connection proves the data is really in Redis, not process memory
    expect(await raw.zrange(`presence:${ws}`, 0, -1)).toEqual([String(u._id)]);
    expect(await raw.pttl(`presence:${ws}`)).toBeGreaterThan(0);
    await presence.leave(ws, String(u._id));
    expect(await raw.zcard(`presence:${ws}`)).toBe(0);
    raw.disconnect();
  });
});

describe('presence when Redis is unreachable', () => {
  it('degrades to in-process memory instead of failing or silently dropping users', async () => {
    const presence = createPresence('redis://127.0.0.1:1'); // nothing listens on port 1
    const u = await User.create({ email: `q${Date.now()}@t.dev`, name: 'Fallback User', passwordHash: 'x' });
    await presence.touch('ws-degraded', String(u._id));
    expect((await presence.list('ws-degraded')).map((x) => x.name)).toEqual(['Fallback User']);
  });
});
