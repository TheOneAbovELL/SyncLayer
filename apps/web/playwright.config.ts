import { defineConfig, devices } from '@playwright/test';
// API runs against an in-memory MongoDB replica set (no MONGODB_URI) so E2E needs no external infrastructure.
export default defineConfig({
  testDir: './e2e', timeout: 90_000, fullyParallel: false, workers: 1, retries: 0, reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  // E2E_BROWSERS=chromium,firefox,webkit runs the suite once per engine (default: chromium only).
  projects: (process.env.E2E_BROWSERS ?? 'chromium').split(',').map((name) => ({
    name,
    use: { ...devices[({ chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' } as Record<string, string>)[name.trim()]] },
  })),
  // E2E_EXTERNAL=1 runs against an already-running stack (e.g. docker compose on :8080) instead of starting dev servers.
  webServer: process.env.E2E_EXTERNAL ? undefined : [
    { command: 'npm run dev -w @synclayer/api', cwd: '../..', url: 'http://localhost:4000/readyz', timeout: 240_000, reuseExistingServer: true, env: { NODE_ENV: 'development', API_PORT: '4000', AUTH_RATE_LIMIT: '5000', REMINDER_INTERVAL_MS: '2000' } },
    { command: 'npx vite preview --port 4173 --strictPort', cwd: '.', url: 'http://localhost:4173', timeout: 60_000, reuseExistingServer: true },
    { command: 'npm run dev -w @synclayer/web', cwd: '../..', url: 'http://localhost:5173', timeout: 60_000, reuseExistingServer: true },
  ],
});
