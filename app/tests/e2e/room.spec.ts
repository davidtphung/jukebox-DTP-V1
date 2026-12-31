import { devices, expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** Six seconds of a click at 120, as a file somebody might own. */
function wav(seconds = 6) {
  const sr = 44100, n = sr * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = (i / sr) % 0.5; b.writeInt16LE(Math.round(12000 * Math.exp(-t * 30) * Math.sin(t * 700)), 44 + i * 2); }
  return b;
}
const errors: string[] = [];
const watch = (p: Page) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); };
test.beforeEach(async ({ page }) => {
  errors.length = 0; watch(page);
  // YouTube's thumbnails come from outside, and these tests shouldn't need a network.
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' }));
});
test.afterEach(() => expect(errors).toEqual([]));

test('a host starts a room, a guest adds a file from a phone, and the two songs blend', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page).toHaveURL(/\/r\/[\w-]+$/);
  await expect(page.getByRole('heading', { name: 'Night Ferry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  const phone = await browser.newContext({ ...devices['iPhone 14'] }), guest = await phone.newPage(); watch(guest);
  await guest.goto(page.url());
  await guest.getByLabel('Your name').fill('Mika');
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(guest.getByText('Night Ferry').first()).toBeVisible();
  await guest.getByRole('button', { name: 'My files' }).click();
  await guest.locator('#files').setInputFiles({ name: 'Front Porch.wav', mimeType: 'audio/wav', buffer: wav(20) });
  await guest.getByRole('button', { name: 'Close' }).click();

  // It reaches the host, takes Mika's turn right after the host's song, and is measured there.
  const row = page.getByRole('group', { name: /Front Porch.*Added by Mika/ });
  await expect(row).toHaveAccessibleName(/120 beats per minute/, { timeout: 30_000 });
  await expect(page.locator('.queue li').first()).toContainText('Front Porch');
  await expect(page.locator('.queue li').first()).toContainText('Beat-matched');

  await guest.getByRole('button', { name: /Vote to skip/ }).click();
  await expect(page.getByRole('heading', { name: 'Front Porch' })).toBeVisible();

  // The host removes a song and takes it back.
  const sun = page.getByRole('group', { name: /Copper Sun/ });
  await sun.focus(); await page.keyboard.press('Delete');
  await expect(sun).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sun).toHaveCount(1);
  await phone.close();
});

test('the way out of a song is beat-matched when it plays through', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page.locator('.queue li').first()).toContainText('Beat-matched', { timeout: 30_000 });
  const bar = page.getByRole('slider', { name: 'Position' });
  await bar.focus(); await bar.press('End');
  for (let i = 0; i < 8; i++) await bar.press('ArrowLeft');
  await expect(page.locator('.title h2')).toHaveText('Copper Sun', { timeout: 45_000 });
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('a YouTube playlist goes in without an API key', async ({ page }) => {
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync('tests/e2e/youtube-stub.js', 'utf8') }));
  await page.goto('/');
  await page.getByLabel('YouTube or Spotify link').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abc');
  await page.getByRole('button', { name: 'Add to queue' }).click();
  await expect(page.getByRole('heading', { name: 'Slow Comet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add the playlist' }).click();
  await expect(page.getByRole('heading', { name: 'Up next' }).locator('..')).toContainText('3 songs');
  await expect(page.locator('.reader')).toHaveCount(0);
});

test('a YouTube video plays in its own player, stays on screen, and says why it fades', async ({ page }) => {
  await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync('tests/e2e/youtube-stub.js', 'utf8') }));
  await page.goto('/');
  await page.getByLabel('YouTube or Spotify link').fill('https://youtu.be/dQw4w9WgXcQ');
  await page.getByRole('button', { name: 'Add to queue' }).click();
  await expect(page.getByRole('heading', { name: 'Slow Comet' })).toBeVisible();
  const frame = page.locator('.stage iframe');
  await expect(frame).toBeVisible();
  const box = (await frame.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(480); expect(box.height).toBeGreaterThanOrEqual(270);
  // It keeps playing, in view, on every page of the room.
  await page.getByRole('link', { name: 'Room settings' }).click();
  await expect(frame).toBeVisible();
  await page.getByRole('link', { name: 'iPod view' }).click();
  await expect(frame).toBeVisible();
  await page.getByRole('button', { name: 'Room view' }).click();
  await page.getByRole('button', { name: 'My files' }).click();
  await page.getByRole('tab', { name: 'Demo' }).click();
  await page.getByRole('button', { name: 'Add the demo songs' }).click();
  await expect(page.locator('.queue li').first()).toContainText('YouTube');
  await expect(page.locator('.queue li').first()).toContainText('Fade');
});

test('the iPod works from its wheel and from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Demo songs' }).click();
  await expect(page.getByRole('heading', { name: 'Night Ferry' })).toBeVisible();
  await page.getByRole('link', { name: 'iPod view' }).click();
  const wheel = page.locator('.wheel'), picked = page.locator('.lcd [aria-selected=true]'), box = (await wheel.boundingBox())!, cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await expect(picked).toHaveText('Now Playing');
  // A quarter turn, clockwise from the top right.
  const on = (deg: number) => [cx + 100 * Math.cos((deg * Math.PI) / 180), cy + 100 * Math.sin((deg * Math.PI) / 180)] as const;
  await page.mouse.move(...on(-45)); await page.mouse.down();
  for (let d = -45; d <= 15; d += 5) await page.mouse.move(...on(d));
  await page.mouse.up();
  await expect(picked).toHaveText('Up Next');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(picked).toContainText('Copper Sun');
  await page.getByRole('slider', { name: 'Scroll' }).press('ArrowDown');
  await expect(picked).toContainText('Paper Lanterns');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/r\/[\w-]+$/);
});

test('the render page builds a command and never goes over the limit', async ({ page }) => {
  await page.goto('/render');
  await page.getByLabel('New audio, in seconds').fill('90');
  await expect(page.getByRole('heading', { name: "Over this room's limit" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to render queue' })).toBeDisabled();
  await page.getByRole('button', { name: 'Use 60 seconds' }).click();
  await page.getByText('See the command').click();
  await expect(page.locator('pre')).toContainText('--mode=primed');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save prompt file' }).click();
  // Exactly twelve seconds of 16-bit stereo, plus the header.
  expect(readFileSync(await (await file).path()).length).toBe(44 + 12 * 44100 * 4);
  await page.getByRole('button', { name: 'Add to render queue' }).click();
  await page.getByRole('button', { name: /^Cancel/ }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('First in line')).toHaveCount(2);
});
