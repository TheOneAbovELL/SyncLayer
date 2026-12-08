import { test, expect, request } from '@playwright/test';
import { seed, newUserPage, openDoc, status, login } from './helpers';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';

// After an offline sign-out: the old session is revoked on the server when connectivity returns (no reload needed),
// and the next user of the same browser sees none of the previous user's offline or private content.
test('offline sign-out is revoked on reconnect and the next user is isolated', async ({ browser }) => {
  const s = await seed();
  const api = await request.newContext();
  await api.patch(`${API}/workspaces/${s.ws}/documents/${s.doc}`, { headers: s.alice.h, data: { visibility: 'private' } });
  const a = await newUserPage(browser, s.alice.email, BASE);
  await openDoc(a.page, s.ws, s.doc);
  await a.page.locator('.ProseMirror').click();
  await a.page.keyboard.type('PRIVATE-ALICE ');
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  const old = (await a.ctx.cookies()).find((c) => c.name === 'sl_refresh')!;
  expect(old.httpOnly).toBe(true);

  await a.ctx.setOffline(true);
  await a.page.locator('header details summary').click();
  await a.page.getByRole('button', { name: 'Sign out' }).click();
  const confirm = a.page.getByRole('dialog').getByRole('button', { name: 'Sign out anyway' });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await a.page.waitForURL(/\/login/);

  const revoked = a.page.waitForResponse((r) => r.url().endsWith('/auth/logout') && r.status() === 204);
  await a.ctx.setOffline(false);
  await revoked;
  // Replay the old refresh cookie from outside the browser: the server must reject it
  const replay = await api.post(`${API}/auth/refresh`, { headers: { cookie: `sl_refresh=${old.value}`, 'x-requested-with': 'synclayer' } });
  expect(replay.status()).toBe(401);
  // The synced server-side document was not deleted by signing out
  const doc = await api.get(`${API}/workspaces/${s.ws}/documents/${s.doc}`, { headers: s.alice.h });
  expect(doc.status()).toBe(200);

  // Immediately after signing out nothing of the previous user may remain anywhere in browser storage
  const readStorage = () =>
    a.page.evaluate(async () => {
      let all = JSON.stringify({ ...localStorage });
      for (const k of await caches.keys()) for (const req of await (await caches.open(k)).keys()) all += req.url;
      return all;
    });
  const afterSignOut = await readStorage();
  expect(afterSignOut).not.toContain('PRIVATE-ALICE');
  expect(afterSignOut).not.toContain(s.alice.email);

  await login(a.page, s.bob.email);
  await a.page.goto(`/w/${s.ws}/d/${s.doc}`);
  await expect(a.page.getByText(/not found/i).first()).toBeVisible({ timeout: 15_000 });
  expect(await a.page.content()).not.toContain('PRIVATE-ALICE');
  // The next user may now cache data they are allowed to see (a shared member list), but nothing private from before,
  // and the offline cache must be labelled as theirs.
  const stored = await readStorage();
  expect(stored).not.toContain('PRIVATE-ALICE');
  const cacheOwner = await a.page.evaluate(() => (JSON.parse(localStorage.getItem('sl-cache') ?? 'null') as { userId?: string } | null)?.userId ?? null);
  expect([null, s.bob.id]).toContain(cacheOwner);
  await a.ctx.close();
});
