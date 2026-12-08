import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { env: { NODE_ENV: 'test', REFRESH_REUSE_LEEWAY_MS: '0', AUTH_CACHE_TTL_MS: '0' }, testTimeout: 60_000, hookTimeout: 240_000, pool: 'forks', fileParallelism: false } });
