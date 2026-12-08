// Verifies the production HTTPS profile (docker-compose.prod.yml) from outside. The local certificate is self-issued, so it is not verified here.
//   HTTP_PORT=8088 HTTPS_PORT=8443 PUBLIC_URL=https://localhost:8443 docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --wait
//   node scripts/https-check.mjs https://localhost:8443
// Run from the repository root; uses the Playwright browsers installed for the web workspace.
import { createRequire } from 'node:module';
const base = process.argv[2] ?? 'https://localhost:8443';
const { chromium, webkit, request } = createRequire(new URL('../apps/web/package.json', import.meta.url))('@playwright/test');
let passed = 0,
  failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` (${extra})` : ''}`);
  ok ? passed++ : failed++;
};

const api = await request.newContext({ baseURL: base, ignoreHTTPSErrors: true });
const page = await api.get('/login');
check('app served over HTTPS', page.status() === 200);
check('HSTS header', !!page.headers()['strict-transport-security']);
check('content security policy', (page.headers()['content-security-policy'] ?? '').includes("script-src 'self'"));
const email = `https${Date.now()}@demo.test`;
const reg = await api.post('/api/v1/auth/register', { data: { email, name: 'Https Check', password: 'correct-horse-battery' } });
const cookie = reg.headers()['set-cookie'] ?? '';
check('refresh cookie is Secure, HttpOnly, SameSite=Strict', /Secure/i.test(cookie) && /HttpOnly/i.test(cookie) && /SameSite=Strict/i.test(cookie));
const auth = { Authorization: `Bearer ${(await reg.json()).accessToken}` };
const sessions = (await (await api.get('/api/v1/auth/sessions', { headers: auth })).json()).sessions;
console.log(`      session address recorded by the server: ${sessions[0]?.ip}`);

for (const [label, engine] of [
  ['chromium', chromium],
  ['webkit', webkit],
]) {
  const browser = await engine.launch();
  try {
    const ctx = await browser.newContext({ baseURL: base, ignoreHTTPSErrors: true });
    const p = await ctx.newPage();
    await p.goto('/login');
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill('correct-horse-battery');
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL(/workspaces/);
    await p.reload();
    await p.getByRole('heading', { name: 'Your workspaces' }).waitFor({ timeout: 15_000 });
    check(`${label}: session survives a reload`, true);
    await p.getByRole('button', { name: 'Explore a sample workspace' }).click();
    await p.waitForURL(/\/w\//);
    const wid = p.url().split('/w/')[1];
    await p.goto(`/w/${wid}/docs`);
    await p.getByRole('link', { name: /Launch plan/ }).click();
    await p.locator('[data-testid="sync-status"][data-state="synced"]').waitFor({ timeout: 20_000 });
    check(`${label}: document syncs over a secure WebSocket`, true);
  } catch (e) {
    check(`${label}: browser flow`, false, e.message.split('\n')[0]);
  } finally {
    await browser.close();
  }
}
console.log(`== ${passed} passed, ${failed} failed ==`);
process.exit(failed ? 1 : 0);
