/**
 * ZEN lets go of the throttle when the player looks away. A key released in another window or
 * tab sends no keyup here, so without this the car would drive on by itself.
 */
import { test, expect, type Page } from '@playwright/test';
import { boot } from './_helpers';

interface Dbg { mode: string; zen?: { speed: number } }

const speed = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __neonDebug?: Dbg }).__neonDebug?.zen?.speed ?? 0);

const LEAVING = {
  'the window loses focus': () => void window.dispatchEvent(new Event('blur')),
  'the tab is hidden': () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  },
};

for (const [what, leave] of Object.entries(LEAVING)) {
  test(`Zen lets go of the throttle when ${what}`, async ({ page }) => {
    await boot(page);
    await page.locator('.shell-zen-open').click();
    await expect(page.locator('.zen-overlay')).toBeVisible();

    await page.keyboard.down('ArrowUp');
    await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(10);

    await page.evaluate(leave);
    const atLeaving = await speed(page);
    // The key is still down as far as Playwright knows; only the game has let go.
    await expect.poll(() => speed(page), { timeout: 15_000 }).toBeLessThan(atLeaving * 0.7);
  });
}

test('NEONDRIFT-T36 coming back to Zen shows no PAUSED screen and EXIT leads to a working menu', async ({ page }) => {
  await boot(page);
  await page.locator('.shell-zen-open').click();
  await expect(page.locator('.zen-overlay')).toBeVisible();

  await page.evaluate(LEAVING['the tab is hidden']);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
  });
  await expect(page.locator('.shell-pause')).toBeHidden();
  await expect(page.locator('.zen-overlay')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('.shell-pause')).toBeHidden();
  await page.locator('.zen-exit').click();
  await expect(page.locator('.shell-start')).toBeVisible();
  await page.locator('.shell-play').click();
  await page.waitForFunction(() => window.__neonDebug?.mode === 'playing');
});
