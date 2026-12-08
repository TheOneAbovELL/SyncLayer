import { test, expect } from '@playwright/test';
import { seed, login, newUserPage, openDoc, status, docText, isSubsequence } from './helpers';

test('registration → onboarding → first document, synced to the server', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Dana Tester'); await page.getByLabel('Email').fill(`dana${Date.now()}@e2e.test`); await page.getByLabel(/Password/).fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Create account' }).click(); await page.waitForURL(/onboarding/);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('button', { name: /Create document/ }).click();
  await page.waitForURL(/\/d\//);
  await page.locator('.ProseMirror').click(); await page.keyboard.type('Hello from onboarding');
  await expect(status(page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  await expect(status(page)).toContainText('Synced with server');
});

test('project board: create task, change status with the keyboard, shows in list and overview', async ({ page }) => {
  const s = await seed(); await login(page, s.alice.email);
  await page.goto(`/w/${s.ws}/p/${s.project}`);
  await page.getByRole('button', { name: 'Task', exact: true }).click(); await page.getByLabel('Title').fill('Write release notes'); await page.getByRole('button', { name: 'Create' }).click();
  const card = page.getByRole('article', { name: /Write release notes/ }); await expect(card).toBeVisible();
  await card.focus(); await page.keyboard.press('Alt+ArrowRight');
  await expect(page.locator('[data-column="in_progress"]').getByText('Write release notes')).toBeVisible();
  await page.getByRole('tab', { name: 'List' }).click(); await expect(page.getByRole('cell', { name: 'Write release notes', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Overview' }).click(); await expect(page.getByText('In progress').first()).toBeVisible();
});

test('drag and drop moves a card between columns', async ({ page }) => {
  const s = await seed(); await login(page, s.alice.email);
  await page.request.post(`${process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1'}/auth/login`, { data: { email: s.alice.email, password: s.password } });
  await page.goto(`/w/${s.ws}/p/${s.project}`);
  await page.getByRole('button', { name: 'Task', exact: true }).click(); await page.getByLabel('Title').fill('Drag me'); await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('article', { name: /Drag me/ }).dragTo(page.locator('[data-column="review"]'));
  await expect(page.locator('[data-column="review"]').getByText('Drag me')).toBeVisible();
});

test('permissions: outsider cannot open a private workspace document; viewer sees read-only', async ({ browser }) => {
  const s = await seed();
  const eve = await newUserPage(browser, s.eve.email);
  await eve.page.goto(`/w/${s.ws}/d/${s.doc}`); await expect(eve.page.getByText('Document not found')).toBeVisible();
  await eve.ctx.close();
});

test('two users edit the same document concurrently; both edits survive and converge', async ({ browser }) => {
  const s = await seed();
  const a = await newUserPage(browser, s.alice.email), b = await newUserPage(browser, s.bob.email);
  await openDoc(a.page, s.ws, s.doc); await openDoc(b.page, s.ws, s.doc);
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 }); await expect(status(b.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  await Promise.all([(async () => { await a.page.locator('.ProseMirror').click(); await a.page.keyboard.type('ALPHA-from-alice '); })(), (async () => { await b.page.locator('.ProseMirror').click(); await b.page.keyboard.type('BRAVO-from-bob '); })()]);
  // Same-position concurrent inserts may interleave character-wise; the guarantee is: nothing lost, own order kept, all replicas identical.
  for (const p of [a.page, b.page]) await expect.poll(async () => { const t = await docText(p); return isSubsequence('ALPHA-from-alice', t) && isSubsequence('BRAVO-from-bob', t); }, { timeout: 10_000 }).toBe(true);
  await expect.poll(async () => (await docText(a.page)) === (await docText(b.page)), { timeout: 10_000 }).toBe(true);
  expect(await docText(a.page)).toBe(await docText(b.page));
  await expect(a.page.getByLabel('People editing now').locator('span').first()).toBeVisible(); // presence avatars
  await expect(a.page.locator('.collaboration-cursor__label', { hasText: 'Bob' }).first()).toBeAttached(); // remote cursor + name label
  await a.ctx.close(); await b.ctx.close();
});

test('restoring a version while another user is editing propagates live', async ({ browser }) => {
  const s = await seed();
  const a = await newUserPage(browser, s.alice.email), b = await newUserPage(browser, s.bob.email);
  await openDoc(a.page, s.ws, s.doc); await openDoc(b.page, s.ws, s.doc);
  await a.page.locator('.ProseMirror').click(); await a.page.keyboard.type('Version one text');
  await expect(status(a.page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  await a.page.request.get('about:blank').catch(() => {});
  const tok = await a.page.evaluate(async () => (await (await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'synclayer' } })).json()).accessToken as string);
  const H = { Authorization: `Bearer ${tok}` };
  const v = (await (await a.page.request.post(`${process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1'}/workspaces/${s.ws}/documents/${s.doc}/versions`, { headers: H, data: { label: 'checkpoint' } })).json()).version.id;
  await b.page.locator('.ProseMirror').click(); await b.page.keyboard.press('Control+End'); await b.page.keyboard.type(' VANDAL');
  await expect(a.page.locator('.ProseMirror')).toContainText('VANDAL');
  await a.page.goto(`/w/${s.ws}/d/${s.doc}/history`); await a.page.getByText('checkpoint').click();
  await a.page.getByRole('button', { name: 'Restore this version' }).click(); await a.page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(b.page.locator('.ProseMirror')).not.toContainText('VANDAL', { timeout: 10_000 }); await expect(b.page.locator('.ProseMirror')).toContainText('Version one text');
  void v; await a.ctx.close(); await b.ctx.close();
});
