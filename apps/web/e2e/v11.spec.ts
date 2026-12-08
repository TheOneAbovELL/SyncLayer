import { test, expect, request, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { seed, newUserPage, login, openDoc, status } from './helpers';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';
const PW = 'correct-horse-battery';

const card = (page: Page, title: string) => page.locator('[data-task]', { hasText: title });
const column = (page: Page, name: string) => page.locator(`section[aria-label="${name}"]`);

test('tasks work offline: create and edit survive a reload, then sync once, with a real conflict reported', async ({ browser }) => {
  const s = await seed();
  const api = await request.newContext();
  const mk = async (title: string) => (await (await api.post(`${API}/workspaces/${s.ws}/projects/${s.project}/tasks`, { headers: s.alice.h, data: { title } })).json()).task;
  const shared = await mk('Shared decision');
  await mk('Move me');
  const a = await newUserPage(browser, s.alice.email, BASE);
  await a.page.goto(`/w/${s.ws}/p/${s.project}`);
  await expect(card(a.page, 'Move me')).toBeVisible();
  await a.page.evaluate(() => navigator.serviceWorker.ready);
  await a.page.waitForTimeout(1500); // let the shell and the data cache be written

  await a.ctx.setOffline(true);
  await a.page.getByRole('button', { name: 'Task', exact: true }).click();
  await a.page.getByLabel('Title').fill('Written on the train');
  await a.page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(card(a.page, 'Written on the train')).toContainText('not sent');
  await card(a.page, 'Move me').focus();
  await a.page.keyboard.press('Alt+ArrowRight');
  await expect(column(a.page, 'In progress')).toContainText('Move me');
  await card(a.page, 'Shared decision').click();
  const drawer = a.page.getByRole('dialog', { name: 'Task details' });
  await drawer.getByLabel('Priority').selectOption('urgent');
  await drawer.getByLabel('Status').selectOption('review');
  await drawer.getByRole('button', { name: 'Close task' }).click();
  await expect(a.page.getByTestId('task-sync')).toContainText('3');

  // Someone else changes the priority of the same task meanwhile
  const r = await api.patch(`${API}/workspaces/${s.ws}/tasks/${shared._id}`, { headers: s.bob.h, data: { priority: 'low', version: shared.version } });
  expect(r.status()).toBe(200);

  await a.page.reload(); // still offline: everything comes from this device
  await expect(card(a.page, 'Written on the train')).toBeVisible();
  await expect(column(a.page, 'In progress')).toContainText('Move me');

  await a.ctx.setOffline(false);
  await expect(a.page.getByTestId('task-sync')).toBeHidden({ timeout: 30_000 });
  const list = (await (await api.get(`${API}/workspaces/${s.ws}/projects/${s.project}/tasks`, { headers: s.alice.h })).json()).tasks as { title: string; status: string; priority: string }[];
  expect(list.filter((t) => t.title === 'Written on the train')).toHaveLength(1);
  expect(list.find((t) => t.title === 'Move me')!.status).toBe('in_progress');
  const merged = list.find((t) => t.title === 'Shared decision')!;
  expect(merged.status).toBe('review'); // nobody else touched it: applied
  expect(merged.priority).toBe('low'); // both touched it: theirs kept, mine reported
  await a.page.getByRole('button', { name: /to review/ }).click();
  await expect(a.page.getByRole('list', { name: 'Changes to review' })).toContainText('priority');
  await a.ctx.close();
});

test('sample workspace, timeline, trash with undo and restore, command palette', async ({ page }) => {
  const s = await seed();
  await login(page, s.alice.email);
  await page.goto('/workspaces');
  await page.getByRole('button', { name: 'Explore a sample workspace' }).click();
  await page.waitForURL(/\/w\/[a-f0-9]{24}$/);
  const sample = page.url();
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill('Mobile app');
  await page.getByRole('option', { name: /Mobile app launch/ }).click();
  await expect(card(page, 'Build offline-first sync engine')).toContainText('1/3'); // subtasks
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await expect(page.getByRole('button', { name: /^Load-test the API:/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Board' }).click();

  await card(page, 'Launch announcement').click();
  await page.getByRole('button', { name: 'Delete task' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(card(page, 'Launch announcement')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'Launch announcement')).toBeVisible();

  await card(page, 'Launch announcement').click();
  await page.getByRole('button', { name: 'Delete task' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.goto(`${sample}/trash`);
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Trash is empty')).toBeVisible();

  // labels and bulk editing in the list view
  await page.goBack();
  await page.goto(`${sample}/projects`);
  await page.getByRole('link', { name: /Mobile app launch/ }).click();
  await page.getByRole('tab', { name: 'List' }).click();
  await page.getByLabel('Select all tasks').check();
  await page.getByLabel('Set priority').selectOption('high');
  await expect(page.getByText(/Updated \d+ task/)).toBeVisible();
});

test('a document sentence becomes a linked task, and the document exports to Markdown', async ({ page }) => {
  const s = await seed();
  await login(page, s.alice.email);
  await openDoc(page, s.ws, s.doc);
  await page.locator('.ProseMirror').click();
  await page.keyboard.type('Measure sync on slow networks');
  await expect(status(page)).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  await page.keyboard.press('Shift+Home');
  await page.getByRole('button', { name: 'Linked tasks' }).click();
  await page.getByRole('button', { name: 'Task from selection' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Measure sync on slow networks');
  await page.getByRole('button', { name: 'Create task' }).click();
  await page.getByRole('complementary', { name: 'Linked tasks' }).getByRole('link', { name: /Measure sync/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Task details' });
  await expect(drawer.getByRole('link', { name: 'Shared plan' })).toBeVisible();

  await openDoc(page, s.ws, s.doc);
  await page.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Markdown' }).click()]);
  expect(download.suggestedFilename()).toBe('Shared plan.md');
});

const totp = (b32: string, step = Math.floor(Date.now() / 30000)) => {
  const bits = [...b32].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', key).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
};

test('two-factor sign-in: enrol with the QR code, then the code is required to sign in', async ({ page }) => {
  const s = await seed();
  await login(page, s.bob.email);
  await page.goto('/profile');
  const box = page.getByRole('region', { name: 'Two-factor sign-in' });
  await box.getByLabel('Confirm your password').fill(PW);
  await box.getByRole('button', { name: 'Set up' }).click();
  await expect(box.getByRole('img', { name: /QR code/ })).toBeVisible();
  const secret = (await box.getByTestId('totp-secret').textContent())!.trim();
  await box.getByLabel('Code from the app').fill(totp(secret));
  await box.getByRole('button', { name: 'Turn on' }).click();
  await expect(box.getByText('Save these recovery codes now')).toBeVisible();

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(s.bob.email);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Authentication code').fill(totp(secret, Math.floor(Date.now() / 30000) + 1));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/workspaces/);
});

test('an invitation link takes a new person through sign-up to joining', async ({ page }) => {
  const s = await seed();
  const api = await request.newContext();
  const email = `invitee${Date.now()}@e2e.test`;
  const inv = await (await api.post(`${API}/workspaces/${s.ws}/invitations`, { headers: s.alice.h, data: { email, role: 'member' } })).json();
  test.skip(!inv.devToken, 'production-mode stack: the token is only in the email (covered by the API test)');
  await page.goto(`/invitations#token=${inv.devToken}`);
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByLabel('Full name').fill('Invited Person');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Password/).fill(PW);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Invitation token')).toHaveValue(inv.devToken);
  await page.getByRole('button', { name: 'Accept' }).click();
  await page.waitForURL(new RegExp(`/w/${s.ws}`));
});
