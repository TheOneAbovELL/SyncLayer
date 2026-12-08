import { config } from './config.js';

/**
 * Tiny TTL cache for the two lookups every authenticated request performs (user active?, workspace role).
 * Trade-off: a revoked membership / deactivated account may still be honoured for up to AUTH_CACHE_TTL_MS
 * by *other* API instances (this instance invalidates immediately). Set AUTH_CACHE_TTL_MS=0 to disable.
 * Collaboration sockets re-check access against the database every 30 s regardless.
 */
const store = new Map<string, { v: unknown; exp: number }>();
const MAX = 10_000;

export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const ttl = config.AUTH_CACHE_TTL_MS;
  if (ttl <= 0) return load();
  const hit = store.get(key);
  if (hit && hit.exp > Date.now()) return hit.v as T;
  const v = await load();
  if (v !== null && v !== undefined) {
    if (store.size >= MAX) store.clear();
    store.set(key, { v, exp: Date.now() + ttl });
  }
  return v;
}
export const userKey = (id: string) => `u:${id}`;
export const memberKey = (ws: string, user: string) => `m:${ws}:${user}`;
export const invalidate = (...keys: string[]) => keys.forEach((k) => store.delete(k));
/** Drop every entry for a workspace (role changes, deletion). */
export const invalidateWorkspace = (ws: string) => {
  for (const k of store.keys()) if (k.startsWith(`m:${ws}:`)) store.delete(k);
};
