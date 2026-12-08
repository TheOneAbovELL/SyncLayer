import { expect, type Browser, type BrowserContext, type Page, request } from '@playwright/test';
export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';
const PW = 'correct-horse-battery';
let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`;

const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
/** Polls Mailpit for the newest message to `to` whose subject contains `subject` and extracts the token from its body. */
export async function mailToken(ctx: Awaited<ReturnType<typeof request.newContext>>, to: string, subject: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const list = await (await ctx.get(`${MAILPIT}/api/v1/search`, { params: { query: `to:${to} subject:${subject}` } })).json().catch(() => ({ messages: [] }));
    const id = list.messages?.[0]?.ID;
    if (id) {
      const m = await (await ctx.get(`${MAILPIT}/api/v1/message/${id}`)).json();
      const t = /token: (\S+)/i.exec(m.Text ?? '');
      if (t) return t[1];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no ${subject} email for ${to} in Mailpit`);
}

/** Test fixtures are created through the public API (the same endpoints the UI uses). */
export async function seed() {
  const ctx = await request.newContext();
  const reg = async (name: string) => {
    const email = `${name.toLowerCase()}${uniq()}@e2e.test`;
    const r = await ctx.post(`${API}/auth/register`, { data: { email, name, password: PW } });
    const b = await r.json();
    return { email, id: b.user.id as string, h: { Authorization: `Bearer ${b.accessToken}` } };
  };
  const alice = await reg('Alice'),
    bob = await reg('Bob'),
    eve = await reg('Eve');
  const ws = (await (await ctx.post(`${API}/workspaces`, { headers: alice.h, data: { name: 'E2E Co' } })).json()).workspace._id as string;
  const inv = await (await ctx.post(`${API}/workspaces/${ws}/invitations`, { headers: alice.h, data: { email: bob.email, role: 'member' } })).json();
  // Production-mode stacks (docker compose) do not return devToken: read the real invitation email from the SMTP sink instead.
  const token = inv.devToken ?? (await mailToken(ctx, bob.email, 'Invitation'));
  await ctx.post(`${API}/invitations/accept`, { headers: bob.h, data: { token } });
  const project = (await (await ctx.post(`${API}/workspaces/${ws}/projects`, { headers: alice.h, data: { name: 'Launch' } })).json()).project._id as string;
  const doc = (await (await ctx.post(`${API}/workspaces/${ws}/documents`, { headers: alice.h, data: { title: 'Shared plan' } })).json()).document._id as string;
  return { alice, bob, eve, ws, project, doc, password: PW };
}
export async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/workspaces/);
}
export async function openDoc(page: Page, ws: string, doc: string) {
  await page.goto(`/w/${ws}/d/${doc}`);
  await expect(page.locator('.ProseMirror')).toBeVisible();
}
export const status = (page: Page) => page.getByTestId('sync-status');
export async function newUserPage(browser: Browser, email: string, baseURL = BASE): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL });
  await ctx.addInitScript(() => localStorage.setItem('sl-e2e', '1'));
  const page = await ctx.newPage();
  await login(page, email);
  return { ctx, page };
}
/** Document text excluding remote-cursor name labels (those legitimately differ per viewer). */
export const docText = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('.ProseMirror')!.cloneNode(true) as HTMLElement;
    c.querySelectorAll('.collaboration-cursor__label').forEach((e) => e.remove());
    return (c.textContent ?? '').replace(/\s+/g, ' ').trim();
  });

/** True if every character of `small` appears in `big` in order. Concurrent inserts at one position may interleave, but never lose or reorder a user's own keystrokes. */
export const isSubsequence = (small: string, big: string) => {
  let i = 0;
  for (const ch of big) if (ch === small[i]) i++;
  return i === small.length;
};
