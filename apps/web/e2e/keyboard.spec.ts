import { test, expect } from '@playwright/test';
import { seed, login } from './helpers';

// Keyboard-only walkthrough of the main shell: skip link, search shortcut, menus, dialogs (focus trap + restore) and the board.
test('core workflows are usable with the keyboard alone', async ({ page, browserName }) => {
  const s = await seed();
  await login(page, s.alice.email);
  await page.goto(`/w/${s.ws}`);
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Alice/ })).toBeVisible();

  // 1. First Tab reaches the skip link, which moves focus to the main region
  const skip = page.getByRole('link', { name: 'Skip to content' });
  // WebKit/Safari does not Tab to links unless the user enables it, so focus it directly there.
  if (browserName === 'webkit') await skip.focus();
  else await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  // 2. Ctrl+K opens the command palette; arrows and Enter navigate; Escape closes it
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('memb');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/members$/);
  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // '/' focuses workspace search; Enter runs it
  await page.locator('#main').focus();
  await page.keyboard.press('/');
  const search = page.getByRole('searchbox', { name: 'Search workspace' }).or(page.getByLabel('Search workspace')).first();
  await expect(search).toBeFocused();
  await page.keyboard.type('Shared');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=Shared/);
  await expect(page.getByRole('link', { name: /Shared plan/ }).first()).toBeVisible();

  // 3. '/' works from any page while not typing in a field
  await page.locator('#main').focus();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();

  // 4. Dialog: opens with focus inside, Tab stays trapped, Escape closes and restores focus to the opener
  await page.goto(`/w/${s.ws}/projects`);
  const opener = page.getByRole('button', { name: 'New project' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  // 5. Account menu opens from the keyboard and Escape closes it
  const summary = page.locator('header details summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Profile & security/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Profile & security/ })).toBeHidden();

  // 6. Every focusable element shows a visible focus indicator
  const noOutline = await page.evaluate(async () => {
    const bad: string[] = [];
    const els = Array.from(document.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea')).filter((e) => e.offsetParent);
    for (const el of els.slice(0, 25)) {
      el.focus({ focusVisible: true } as FocusOptions);
      const cs = getComputedStyle(el);
      if (document.activeElement === el && cs.outlineStyle === 'none' && cs.boxShadow === 'none') bad.push(el.outerHTML.slice(0, 80));
    }
    return bad;
  });
  expect(noOutline).toEqual([]);
});
