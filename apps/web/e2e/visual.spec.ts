import { test, expect, request, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seed, login } from './helpers';
import { mkdirSync } from 'node:fs';

const API = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';
const SHOTS = process.env.SHOT_DIR ?? '../../docs/17-FINAL-REPORTS/screenshots/v2';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
mkdirSync(SHOTS, { recursive: true });

async function populate() {
  const s = await seed(); const c = await request.newContext(); const h = s.alice.h;
  const post = async (p: string, data: object) => (await (await c.post(`${API}${p}`, { headers: h, data })).json());
  const ms = (await post(`/workspaces/${s.ws}/projects/${s.project}/milestones`, { name: 'Beta release', dueDate: '2030-01-01' })).milestone._id;
  for (const [i, t] of ['Design onboarding', 'Write release notes', 'Fix login bug', 'QA pass'].entries())
    await post(`/workspaces/${s.ws}/projects/${s.project}/tasks`, { title: t, priority: ['low', 'medium', 'high', 'urgent'][i], status: ['todo', 'in_progress', 'review', 'done'][i], milestone: ms, assignee: i % 2 ? s.bob.id : s.alice.id, dueDate: new Date(Date.now() + (i - 1) * 86400_000).toISOString() });
  await post('/workspaces/' + s.ws + '/projects', { name: 'Secret roadmap', visibility: 'private' });
  return s;
}
const pages = (s: Awaited<ReturnType<typeof populate>>) => [
  ['dashboard', `/w/${s.ws}`], ['projects', `/w/${s.ws}/projects`], ['board', `/w/${s.ws}/p/${s.project}`], ['list', `/w/${s.ws}/p/${s.project}?view=list`], ['calendar', `/w/${s.ws}/p/${s.project}?view=calendar`],
  ['overview', `/w/${s.ws}/p/${s.project}?view=overview`], ['milestones', `/w/${s.ws}/p/${s.project}?view=milestones`], ['access', `/w/${s.ws}/p/${s.project}?view=access`], ['documents', `/w/${s.ws}/docs`],
  ['editor', `/w/${s.ws}/d/${s.doc}`], ['members', `/w/${s.ws}/members`], ['activity', `/w/${s.ws}/activity`], ['settings', `/w/${s.ws}/settings`], ['notifications', '/notifications'], ['profile', '/profile'], ['timeline', `/w/${s.ws}/p/${s.project}?view=timeline`], ['trash', `/w/${s.ws}/trash`],
] as const;
async function settle(page: Page) { await page.waitForLoadState('networkidle').catch(() => undefined); await page.waitForTimeout(500); }

const VIEWPORTS = [{ n: 'wide', w: 1440, h: 900 }, { n: 'desktop', w: 1280, h: 800 }, { n: 'tablet-l', w: 1024, h: 768 }, { n: 'tablet', w: 768, h: 1024 }, { n: 'mobile', w: 390, h: 844 }, { n: 'narrow', w: 360, h: 740 }];
// Every viewport is checked for overflow + axe; screenshots are kept for desktop and mobile only (the documented set).
const KEEP = new Set(['desktop', 'mobile']);
for (const theme of ['light', 'dark'] as const) for (const vp of VIEWPORTS) {
  test(`visual + a11y sweep: ${theme} ${vp.n}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, colorScheme: theme });
    await ctx.addInitScript((t) => localStorage.setItem('sl-theme', t), theme);
    const page = await ctx.newPage(); const s = await populate(); await login(page, s.alice.email);
    const problems: string[] = [];
    // Under the Docker stack nginx sends a strict CSP: any violation (blocked script/style/connection) is a defect.
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(`CSP: ${m.text().slice(0, 200)}`);
    });
    for (const [name, path] of pages(s)) {
      await page.goto(path); await settle(page);
      if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/);
      // no horizontal page overflow (responsive check)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${name}: horizontal overflow ${overflow}px`);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      for (const v of axe.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) problems.push(`${name}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.nodes[0]?.target.join(' ')}`);
      if (KEEP.has(vp.n)) await page.screenshot({ path: `${SHOTS}/${theme}-${vp.n}-${name}.png`, fullPage: false });
    }
    await ctx.close();
    expect(problems, problems.join('\n')).toEqual([]);
    void PNG;
  });
}

test('public pages (landing, sign-in, register) pass axe and do not overflow at every width', async ({ browser, baseURL }) => {
  test.setTimeout(360_000); // 6 widths x 2 themes x 4 pages, each with an axe run
  const problems: string[] = [];
  for (const vp of VIEWPORTS) for (const theme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: { width: vp.w, height: vp.h }, colorScheme: theme });
    await ctx.addInitScript((t) => localStorage.setItem('sl-theme', t), theme);
    const page = await ctx.newPage();
    for (const path of ['/', '/login', '/register', '/forgot']) {
      await page.goto(path); await settle(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 1) problems.push(`${path} ${vp.n}: overflow ${overflow}px`);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      for (const v of axe.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) problems.push(`${path} ${theme} ${vp.n}: ${v.id} x${v.nodes.length}: ${v.nodes[0]?.target.join(' ')}`);
      if (KEEP.has(vp.n) && path !== '/forgot') await page.screenshot({ path: `${SHOTS}/${theme}-${vp.n}-public${path === '/' ? '-landing' : path.replace('/', '-')}.png` });
    }
    await ctx.close();
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
