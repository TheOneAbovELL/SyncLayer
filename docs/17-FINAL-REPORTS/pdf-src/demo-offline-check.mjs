// Rehearses the documented offline demo method (stop the web container, edit, reload, restart). Run from apps/web.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const { chromium, request } = createRequire(process.cwd() + '/package.json')('@playwright/test');
const B = 'http://localhost:18080', API = `${B}/api/v1`, PW = 'correct-horse-battery', web = (c) => execSync(`wsl -d Ubuntu -u root -- docker ${c} synclayer-web-1`);
const api = await request.newContext(); const email = `reh${Date.now()}@demo.test`;
const u = await (await api.post(`${API}/auth/register`, { data: { email, name: 'Rehearsal', password: PW } })).json(); const h = { Authorization: `Bearer ${u.accessToken}` };
const ws = (await (await api.post(`${API}/workspaces`, { headers: h, data: { name: 'Rehearsal' } })).json()).workspace._id;
const doc = (await (await api.post(`${API}/workspaces/${ws}/documents`, { headers: h, data: { title: 'Rehearsal' } })).json()).document._id;
const b = await chromium.launch(); const p = await (await b.newContext({ baseURL: B })).newPage();
try {
  await p.goto('/login'); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(PW); await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForURL(/workspaces/);
  await p.goto(`/w/${ws}/d/${doc}`); const ed = p.locator('.ProseMirror'); await ed.click(); await p.keyboard.type('ONLINE. ');
  const st = p.getByTestId('sync-status'); const is = async (s) => p.waitForFunction((v) => document.querySelector('[data-testid=sync-status]')?.getAttribute('data-state') === v, s, { timeout: 45000 });
  await is('synced'); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await is('synced'); console.log('PASS synced');
  web('stop'); await ed.click(); await p.keyboard.press('Control+End'); await p.keyboard.type('OFFLINE. '); await is('pending'); console.log('PASS pending after web stopped');
  await p.reload(); await ed.getByText('OFFLINE.').waitFor({ timeout: 20000 }); console.log('PASS reload keeps text, state', await st.getAttribute('data-state'));
  web('start'); await is('synced'); console.log('PASS resynced');
} catch (e) { console.log('FAIL', e.message.split('\n')[0]); } finally { web('start'); await b.close(); }
