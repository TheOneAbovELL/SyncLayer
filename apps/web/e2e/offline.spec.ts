import { test, expect, request } from '@playwright/test';
import { execSync } from 'node:child_process';
import { seed, newUserPage, openDoc, status, docText } from './helpers';

// Runs against the PRODUCTION build (vite preview, :4173) because offline reload needs the service worker app shell.
const PREVIEW = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';

test('offline edit survives a browser refresh, then syncs on reconnect and merges with a concurrent edit', async ({ browser }) => {
  const s = await seed();
  const a = await newUserPage(browser, s.alice.email, PREVIEW), b = await newUserPage(browser, s.bob.email, PREVIEW);
  await openDoc(a.page, s.ws, s.doc); await openDoc(b.page, s.ws, s.doc);
  await a.page.locator('.ProseMirror').click(); await a.page.keyboard.type('Base text. ');
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 }); await expect(b.page.locator('.ProseMirror')).toContainText('Base text.');
  await a.page.evaluate(() => navigator.serviceWorker.ready); await a.page.reload(); await expect(a.page.locator('.ProseMirror')).toContainText('Base text.'); // shell now cached

  // ---- Alice goes offline ----
  await a.ctx.setOffline(true);
  await a.page.evaluate(() => (window as any).__slProvider?.disconnect());
  await expect(status(a.page)).not.toHaveAttribute('data-state', 'synced', { timeout: 10_000 });
  await a.page.locator('.ProseMirror').click(); await a.page.keyboard.press('Control+End'); await a.page.keyboard.type('OFFLINE-ALICE ');
  await expect(status(a.page)).toHaveAttribute('data-state', 'pending'); // not shown as synced
  // Bob edits concurrently while Alice is away
  await b.page.locator('.ProseMirror').click(); await b.page.keyboard.press('Control+End'); await b.page.keyboard.type('ONLINE-BOB ');
  await expect(b.page.locator('.ProseMirror')).toContainText('ONLINE-BOB');
  await expect(a.page.locator('.ProseMirror')).not.toContainText('ONLINE-BOB');

  // ---- Alice refreshes the page while still offline: content and pending state come back from IndexedDB ----
  await a.page.reload();
  await expect(a.page.locator('.ProseMirror')).toContainText('OFFLINE-ALICE', { timeout: 15_000 });
  await expect(status(a.page)).toHaveAttribute('data-state', 'pending');

  // ---- Reconnect ----
  await a.ctx.setOffline(false);
  await a.page.evaluate(() => (window as any).__slProvider?.connect()).catch(() => {});
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 30_000 });
  for (const p of [a.page, b.page]) { await expect(p.locator('.ProseMirror')).toContainText('OFFLINE-ALICE', { timeout: 15_000 }); await expect(p.locator('.ProseMirror')).toContainText('ONLINE-BOB'); await expect(p.locator('.ProseMirror')).toContainText('Base text.'); }
  const merged = await docText(a.page);
  expect(merged).toBe(await docText(b.page));
  await a.ctx.close(); await b.ctx.close();

  // ---- Persistence: optionally restart the server stack, then a brand-new browser profile (empty IndexedDB) must load the merged text from the server ----
  if (process.env.E2E_RESTART_CMD) {
    execSync(process.env.E2E_RESTART_CMD, { stdio: 'inherit' });
    const api = await request.newContext();
    await expect.poll(async () => (await api.get(`${API}/auth/me`).catch(() => null))?.status() ?? 0, { timeout: 120_000, intervals: [1000] }).toBe(401);
  }
  const c = await newUserPage(browser, s.bob.email, PREVIEW);
  await openDoc(c.page, s.ws, s.doc);
  await expect(status(c.page)).toHaveAttribute('data-state', 'synced', { timeout: 30_000 });
  expect(await docText(c.page)).toBe(merged);
  await c.ctx.close();
});
