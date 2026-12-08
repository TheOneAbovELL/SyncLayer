import { test, expect } from '@playwright/test';
import { seed, newUserPage, openDoc, status } from './helpers';

const PREVIEW = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const offlineDbs = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => ((await indexedDB.databases?.()) ?? []).map((d) => d.name).filter((n) => n?.startsWith('synclayer-doc-')));

// Shared-computer safety: signing out removes offline document copies, and warns first when edits have not reached the server.
test('sign-out warns about unsynced offline edits and then wipes local document copies', async ({ browser }) => {
  const s = await seed();
  const a = await newUserPage(browser, s.alice.email, PREVIEW);
  await openDoc(a.page, s.ws, s.doc);
  await a.page.locator('.ProseMirror').click();
  await a.page.keyboard.type('Saved on this device. ');
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  expect(await offlineDbs(a.page)).toContain(`synclayer-doc-${s.doc}`);

  // Make an edit the server never receives
  await a.ctx.setOffline(true);
  await a.page.evaluate(() => (window as unknown as { __slProvider?: { disconnect(): void } }).__slProvider?.disconnect());
  await a.page.keyboard.type('UNSYNCED ');
  await expect(status(a.page)).toHaveAttribute('data-state', 'pending');

  const openMenu = async () => {
    await a.page.locator('header details summary').click();
    await a.page.getByRole('button', { name: 'Sign out' }).click();
  };
  // 1. A warning dialog appears; cancelling keeps the user signed in with the local copy intact
  await openMenu();
  const dialog = a.page.getByRole('dialog', { name: 'Sign out with unsynced edits?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(a.page.locator('.ProseMirror')).toContainText('UNSYNCED');

  // 2. Confirming while still offline signs out and removes every offline copy and cached identity
  await openMenu();
  await a.page.getByRole('dialog').getByRole('button', { name: 'Sign out anyway' }).click();
  await a.page.waitForURL(/\/login/);
  expect(await offlineDbs(a.page)).toEqual([]);
  const leftovers = await a.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sl-') && k !== 'sl-theme' && k !== 'sl-e2e'));
  expect(leftovers).toEqual([]);
  // 3. The server could not be told while offline: after reconnecting and reloading, the old session must not come back
  await a.ctx.setOffline(false);
  await a.page.goto('/workspaces');
  await a.page.waitForURL(/\/login/);
  await a.page.reload();
  await expect(a.page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await a.ctx.close();
});
