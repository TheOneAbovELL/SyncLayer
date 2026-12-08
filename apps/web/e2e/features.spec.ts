import { test, expect, request } from '@playwright/test';
import { seed, login, newUserPage, openDoc, BASE } from './helpers';

const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';
// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const api = async (h: Record<string, string>, method: 'post' | 'patch' | 'get', path: string, data?: object) => { const c = await request.newContext(); const r = await c[method](`${API}${path}`, { headers: h, data }); return r.json(); };

test('milestones: create, assign a task, see progress update when it is done', async ({ page }) => {
  const s = await seed(); await login(page, s.alice.email);
  await page.goto(`/w/${s.ws}/p/${s.project}?view=milestones`);
  await page.getByRole('button', { name: 'Create milestone' }).click(); await page.getByLabel('Name').fill('Beta release'); await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Beta release' })).toBeVisible();
  await api(s.alice.h, 'post', `/workspaces/${s.ws}/projects/${s.project}/tasks`, { title: 'Ship it' });
  await page.goto(`/w/${s.ws}/p/${s.project}`); await page.getByRole('article', { name: /Ship it/ }).click();
  await page.getByLabel('Milestone').selectOption({ label: 'Beta release' });
  await page.getByLabel('Status').selectOption('done');
  await page.getByLabel('Close task').click(); await page.getByRole('tab', { name: 'Milestones' }).click();
  await expect(page.getByRole('progressbar', { name: 'Beta release progress' })).toHaveAttribute('aria-valuenow', '100');
  await expect(page.getByText('1/1 tasks')).toBeVisible();
});

test('attachments: upload, download-able list, hostile file rejected, delete', async ({ page }) => {
  const s = await seed(); await login(page, s.alice.email);
  await api(s.alice.h, 'post', `/workspaces/${s.ws}/projects/${s.project}/tasks`, { title: 'Needs files' });
  await page.goto(`/w/${s.ws}/p/${s.project}`); await page.getByRole('article', { name: /Needs files/ }).click();
  await page.getByLabel('Upload attachment').setInputFiles({ name: 'mock.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('mock.png')).toBeVisible(); await expect(page.getByRole('button', { name: 'Download mock.png' })).toBeVisible();
  await page.getByLabel('Upload attachment').setInputFiles({ name: 'evil.png', mimeType: 'image/png', buffer: Buffer.from('<script>alert(1)</script>') });
  await expect(page.getByText('File type not allowed')).toBeVisible(); await expect(page.getByText('evil.png')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete mock.png' }).click(); await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByText('mock.png')).toHaveCount(0);
});

test('comments on tasks and documents: post, reply, resolve, edit, delete; other user is notified of a mention', async ({ browser }) => {
  const s = await seed(); const a = await newUserPage(browser, s.alice.email), b = await newUserPage(browser, s.bob.email);
  await openDoc(a.page, s.ws, s.doc); await a.page.getByRole('button', { name: 'Comments' }).click();
  await a.page.getByLabel('Add a comment').fill('First note @Bob'); await a.page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(a.page.getByText('First note @Bob')).toBeVisible();
  await openDoc(b.page, s.ws, s.doc); await b.page.getByRole('button', { name: 'Comments' }).click(); await expect(b.page.getByText('First note @Bob')).toBeVisible();
  await b.page.getByRole('button', { name: 'Reply' }).click(); await b.page.getByLabel('Add a comment').fill('Got it'); await b.page.getByRole('button', { name: 'Reply', exact: true }).last().click(); await expect(b.page.getByText('Got it')).toBeVisible();
  await a.page.reload(); await a.page.getByRole('button', { name: 'Comments' }).click(); await expect(a.page.getByText('Got it')).toBeVisible();
  await a.page.getByRole('button', { name: 'Resolve' }).first().click(); await expect(a.page.getByText(/· resolved/)).toBeVisible();
  await a.page.getByRole('button', { name: 'Edit comment' }).first().click(); await a.page.getByLabel('Edit comment', { exact: true }).fill('First note (edited)'); await a.page.getByRole('button', { name: 'Save' }).click();
  await expect(a.page.getByText('First note (edited)')).toBeVisible();
  await b.page.goto('/notifications'); await expect(b.page.getByText('You were mentioned in a comment')).toBeVisible();
  await a.page.getByRole('button', { name: 'Delete comment' }).nth(1).click(); await a.page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(a.page.getByText('This comment was deleted.')).toBeVisible();
  await a.ctx.close(); await b.ctx.close();
});

test('profile picture: upload shows an image, rejects a spoofed file, can be removed', async ({ page }) => {
  const s = await seed(); await login(page, s.alice.email); await page.goto('/profile');
  await page.getByLabel('Upload profile picture').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Profile picture updated')).toBeVisible(); await expect(page.locator('img[alt="Alice"]').first()).toBeVisible();
  await page.getByLabel('Upload profile picture').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not an image at all') });
  await expect(page.getByText('Avatar must be a PNG')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click(); await expect(page.getByText('Picture removed')).toBeVisible();
});

test('private project: hidden from a member, then shared as read-only viewer from the Access tab', async ({ browser }) => {
  const s = await seed(); const a = await newUserPage(browser, s.alice.email), b = await newUserPage(browser, s.bob.email);
  const pid = (await api(s.alice.h, 'post', `/workspaces/${s.ws}/projects`, { name: 'Board secrets', visibility: 'private' })).project._id;
  await api(s.alice.h, 'post', `/workspaces/${s.ws}/projects/${pid}/tasks`, { title: 'Confidential task' });
  await b.page.goto(`/w/${s.ws}/projects`); await expect(b.page.getByText('Launch')).toBeVisible(); await expect(b.page.getByText('Board secrets')).toHaveCount(0);
  await b.page.goto(`/w/${s.ws}/p/${pid}`); await expect(b.page.getByText('Confidential task')).toHaveCount(0);
  await a.page.goto(`/w/${s.ws}/p/${pid}?view=access`); await a.page.getByLabel('Add person').selectOption({ label: 'Bob' }); await a.page.getByLabel('New member role').selectOption('viewer'); await a.page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.page.getByText('Member added')).toBeVisible();
  await b.page.goto(`/w/${s.ws}/p/${pid}`); await expect(b.page.getByText('Confidential task')).toBeVisible(); await expect(b.page.getByText('View only')).toBeVisible(); await expect(b.page.getByRole('button', { name: 'Task', exact: true })).toHaveCount(0);
  await a.ctx.close(); await b.ctx.close();
});

test('document images: insert through the toolbar and a collaborator sees it; dark mode persists', async ({ browser }) => {
  const s = await seed(); const a = await newUserPage(browser, s.alice.email), b = await newUserPage(browser, s.bob.email);
  await openDoc(a.page, s.ws, s.doc); await openDoc(b.page, s.ws, s.doc);
  const chooser = a.page.waitForEvent('filechooser'); await a.page.getByRole('button', { name: 'Insert image' }).click(); await (await chooser).setFiles({ name: 'pic.png', mimeType: 'image/png', buffer: PNG });
  await expect(a.page.locator('.ProseMirror img')).toBeVisible(); await expect(b.page.locator('.ProseMirror img')).toBeVisible({ timeout: 15_000 });
  await a.page.getByRole('button', { name: 'Toggle theme' }).click(); await expect(a.page.locator('html')).toHaveClass(/dark/);
  await a.page.reload(); await expect(a.page.locator('html')).toHaveClass(/dark/);
  await a.ctx.close(); await b.ctx.close();
});

test('due-date reminders: assignee gets an in-app notification from the background worker', async ({ browser }) => {
  const s = await seed(); const b = await newUserPage(browser, s.bob.email);
  await api(s.alice.h, 'post', `/workspaces/${s.ws}/projects/${s.project}/tasks`, { title: 'Pay invoice', assignee: s.bob.id, dueDate: new Date(Date.now() + 3600_000).toISOString() });
  await b.page.goto('/notifications'); await expect(async () => { await b.page.reload(); await expect(b.page.getByText(/Due soon: Pay invoice/)).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 60_000 });
  await b.ctx.close(); void BASE;
});
