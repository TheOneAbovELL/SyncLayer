// Captures real screenshots of the running stack with disposable demo accounts and the sample workspace.
// Run from apps/web:  node ../../docs/17-FINAL-REPORTS/pdf-src/screenshots.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium, request } = createRequire(process.cwd() + '/package.json')('@playwright/test');
const B = 'http://localhost:18080',
  API = `${B}/api/v1`,
  OUT = new URL('./shots/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  PW = 'correct-horse-battery';
fs.mkdirSync(OUT, { recursive: true });
const c = await request.newContext();
const t = Date.now().toString(36);
const post = async (p, h, data) => (await c.post(API + p, { headers: h, data })).json();
const get = async (p, h) => (await c.get(API + p, { headers: h })).json();
const user = async (n, e) => {
  const email = `${e}.${t}@demo.test`;
  const r = await post('/auth/register', {}, { email, name: n, password: PW });
  return { email, id: r.user.id, h: { Authorization: `Bearer ${r.accessToken}` } };
};
const pm = await user('Priya Manager', 'priya'),
  dev = await user('Devon Developer', 'devon');
const wid = (await post('/workspaces/sample', pm.h)).workspaceId;
await post(`/workspaces/${wid}/invitations`, pm.h, { email: dev.email, role: 'member' });
let token;
for (let i = 0; i < 40 && !token; i++) {
  const l = await (await c.get(`http://localhost:8025/api/v1/search?query=to:${dev.email}+subject:Invitation`)).json();
  if (l.messages?.length) {
    const m = await (await c.get(`http://localhost:8025/api/v1/message/${l.messages[0].ID}`)).json();
    token = /token: (\S+)/i.exec(m.Text)?.[1];
  } else await new Promise((r) => setTimeout(r, 500));
}
await post('/invitations/accept', dev.h, { token });
const proj = (await get(`/workspaces/${wid}/projects`, pm.h)).projects.find((p) => p.name === 'Mobile app launch')._id;
const doc = (await get(`/workspaces/${wid}/documents`, pm.h)).documents.find((d) => d.title === 'Launch plan')._id;
const tasks = (await get(`/workspaces/${wid}/projects/${proj}/tasks`, pm.h)).tasks;
const core = tasks.find((x) => x.title === 'Build offline-first sync engine');
await post(`/workspaces/${wid}/comments`, pm.h, { targetType: 'task', targetId: core._id, body: 'Devon, can you measure this on a slow network?', mentions: [dev.id] });
// something in the trash
const doomed = (await post(`/workspaces/${wid}/projects/${proj}/tasks`, pm.h, { title: 'Old idea: printed flyers' })).task._id;
await c.delete(`${API}/workspaces/${wid}/tasks/${doomed}`, { headers: pm.h });

const browser = await chromium.launch();
const shot = async (p, n, wait = 1300) => {
  await p.waitForTimeout(wait);
  await p.screenshot({ path: `${OUT}${n}.png` });
  console.log('shot', n);
};
const open = async (u, w = 1360, h = 850, scheme = 'light') => {
  const ctx = await browser.newContext({ baseURL: B, viewport: { width: w, height: h }, colorScheme: scheme });
  await ctx.addInitScript((s) => {
    localStorage.setItem('sl-e2e', '1');
    if (s === 'dark') localStorage.setItem('sl-theme', 'dark');
  }, scheme);
  const p = await ctx.newPage();
  await p.goto('/login');
  await p.getByLabel('Email').fill(u.email);
  await p.getByLabel('Password').fill(PW);
  await p.getByRole('button', { name: 'Sign in' }).click();
  await p.waitForURL(/workspaces/);
  return { ctx, p };
};
const anon = await (await browser.newContext({ baseURL: B, viewport: { width: 1360, height: 850 } })).newPage();
await anon.goto('/');
await shot(anon, 'landing', 1800);
await anon.goto('/login');
await shot(anon, 'login');

const A = await open(pm),
  D = await open(dev);
for (const [n, path] of [
  ['dashboard', `/w/${wid}`],
  ['board', `/w/${wid}/p/${proj}`],
  ['timeline', `/w/${wid}/p/${proj}?view=timeline`],
  ['milestones', `/w/${wid}/p/${proj}?view=milestones`],
  ['access', `/w/${wid}/p/${proj}?view=access`],
  ['members', `/w/${wid}/members`],
  ['trash', `/w/${wid}/trash`],
]) {
  await A.p.goto(path);
  await shot(A.p, n);
}
await A.p.goto(`/w/${wid}/p/${proj}?view=list`);
await A.p.getByLabel('Select Load-test the API').check();
await A.p.getByLabel('Select Prepare app store listing').check();
await shot(A.p, 'list');
await A.p.goto(`/w/${wid}/p/${proj}?task=${core._id}`);
await shot(A.p, 'task');
await A.p.goto(`/w/${wid}`);
await A.p.waitForTimeout(800);
await A.p.keyboard.press('Control+k');
await A.p.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill('launch');
await shot(A.p, 'palette');
await A.p.keyboard.press('Escape');

await A.p.goto(`/w/${wid}/d/${doc}`);
await D.p.goto(`/w/${wid}/d/${doc}`);
await A.p.locator('.ProseMirror').waitFor();
await D.p.locator('.ProseMirror').getByText('Weekly').or(D.p.locator('.ProseMirror')).first().waitFor();
await D.p.waitForTimeout(1500);
await D.p.locator('.ProseMirror p').last().click();
await D.p.keyboard.press('Control+End');
await D.p.keyboard.type(' Devon is testing it now.');
await shot(A.p, 'editor-two-users', 1800);
await A.p.getByRole('button', { name: 'Linked tasks' }).click();
await shot(A.p, 'doc-tasks');

// tasks changed while offline
await A.p.goto(`/w/${wid}/p/${proj}`);
await A.p.waitForTimeout(1200);
await A.ctx.setOffline(true);
await A.p.getByRole('button', { name: 'Task', exact: true }).click();
await A.p.getByLabel('Title').fill('Note taken on the train');
await A.p.getByRole('button', { name: 'Create', exact: true }).click();
await shot(A.p, 'offline-board', 1200);
await A.ctx.setOffline(false);
await A.p.waitForTimeout(3000);

await A.p.goto(`/w/${wid}/d/${doc}/history`);
await shot(A.p, 'history');
await D.p.goto('/notifications');
await shot(D.p, 'notifications');
await D.p.goto('/profile');
const box = D.p.getByRole('region', { name: 'Two-factor sign-in' });
await box.getByLabel('Confirm your password').fill(PW);
await box.getByRole('button', { name: 'Set up' }).click();
await box.getByRole('img', { name: /QR code/ }).waitFor();
await box.scrollIntoViewIfNeeded();
await shot(D.p, 'two-factor');

const dk = await open(pm, 1360, 850, 'dark');
await dk.p.goto(`/w/${wid}/p/${proj}`);
await shot(dk.p, 'board-dark');
const mob = await open(pm, 390, 760);
await mob.p.goto(`/w/${wid}`);
await shot(mob.p, 'mobile-dashboard');
await browser.close();

const img = new URL('../../images/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
fs.mkdirSync(img, { recursive: true });
for (const [from, to] of [['board', 'board'], ['editor-two-users', 'editor'], ['timeline', 'timeline'], ['board-dark', 'dark']]) fs.copyFileSync(`${OUT}${from}.png`, `${img}${to}.png`);
