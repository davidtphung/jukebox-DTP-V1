import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const check = async (page: Page, where: string) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect.soft(r.violations.map((v) => `${where}: ${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).slice(0, 4).join(' | ')}`)).toEqual([]);
};

for (const dark of [false, true]) test(`every screen passes the automatic accessibility checks, ${dark ? 'dark' : 'light'}`, async ({ page, browser }) => {
  // Reduced motion also keeps half-faded colours out of the contrast check.
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
  await page.goto('/'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await check(page, 'start');
  await page.getByRole('button', { name: 'What can be mixed' }).click(); await check(page, 'mix sheet'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page.locator('.queue li').first()).toContainText('Beat-matched', { timeout: 30_000 }); await check(page, 'room');
  await page.getByRole('button', { name: 'Invite' }).click(); await check(page, 'invite'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'My files' }).click(); await check(page, 'add'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More for Copper Sun' }).click(); await check(page, 'menu'); await page.keyboard.press('Escape');
  const room = page.url();
  for (const p of ['settings', 'render', 'ipod']) { await page.goto(`${room}/${p}`); await expect(page.locator('h1')).toBeAttached(); await page.waitForTimeout(400); await check(page, p); }
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' })).newPage();
  await guest.goto(room); await expect(guest.getByLabel('Your name')).toBeVisible(); await check(guest, 'join');
  await guest.getByLabel('Your name').fill('Mika'); await guest.getByRole('button', { name: 'Join' }).click(); await expect(guest.getByText('Up next')).toBeVisible(); await check(guest, 'phone');
  await guest.goto('/r/nothing-here'); await expect(guest.getByRole('heading', { name: 'This room has ended' })).toBeVisible(); await check(guest, 'gone');
});

test('nothing runs off the side at 320 pixels, which is 400 percent zoom', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await wide()).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page.locator('.queue li').first()).toBeVisible();
  const room = page.url();
  expect(await wide()).toBeLessThanOrEqual(320);
  for (const p of ['settings', 'render', 'ipod']) { await page.goto(`${room}/${p}`); await expect(page.locator('h1')).toBeAttached(); await page.waitForTimeout(300); expect(await wide(), p).toBeLessThanOrEqual(320); }
});

test('Tab reaches the controls in reading order, and the queue is one stop', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page.locator('.queue li')).toHaveCount(5, { timeout: 30_000 });
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); document.body.tabIndex = -1; document.body.focus(); });
  const seen: string[] = [];
  for (let i = 0; i < 22; i++) { await page.keyboard.press('Tab'); seen.push(await page.evaluate(() => { const e = document.activeElement as HTMLElement; return e.getAttribute('aria-label') ?? e.id ?? e.textContent ?? ''; }).then(async (l) => l || await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''))); }
  const order = ['Skip to the music', 'Jukebox DTP', 'New room', 'iPod view', 'Jukebox render', 'Room settings', 'Use dark colours', 'Invite', 'Covers', 'Back to the start', 'Pause', 'Next', 'Position', 'Mute', 'Volume', 'YouTube or Spotify link', 'My files', 'Add to queue', 'Flow mode', 'Copper Sun', 'More for Copper Sun'];
  let at = -1;
  for (const o of order) { const n = seen.findIndex((x, i) => i > at && x.includes(o)); expect(n, `${o} after ${seen[at]} in ${JSON.stringify(seen)}`).toBeGreaterThan(at); at = n; }
  await page.getByRole('group', { name: /Copper Sun/ }).focus(); await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('group', { name: /Paper Lanterns/ })).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('.queue li').first()).toContainText('Paper Lanterns');
});
