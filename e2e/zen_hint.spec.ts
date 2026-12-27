/**
 * The ZEN hint teaches the controls, then gets out of the way: it stays while the player has not
 * driven yet and goes for good once they have. The lights it speaks of are there.
 */
import { test, expect, type Page } from '@playwright/test';
import { boot } from './_helpers';

const lights = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __neonDebug?: { zen?: { lights: number } } }).__neonDebug?.zen?.lights ?? 0);

test('the Zen hint goes away once the player drives', async ({ page }) => {
  await boot(page);
  await page.locator('.shell-zen-open').click();
  const hint = page.locator('.zen-hint');
  await expect(hint).toBeVisible();

  await page.keyboard.down('ArrowUp');
  await expect(hint).toBeHidden({ timeout: 30_000 });

  // By now there is a trail of lights to follow, as the hint said.
  await expect.poll(() => lights(page)).toBeGreaterThan(0);

  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(1_000);
  await expect(hint).toBeHidden();
});

test('a place already found is not new again after EXIT, even when storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => { throw new Error('storage is blocked'); },
    });
  });
  await boot(page);
  const name = page.locator('.zen-place p').first();
  const note = page.locator('.zen-place p').last();

  await page.locator('.shell-zen-open').click();
  await expect(note).toHaveText(/^new place · 1 of/, { timeout: 30_000 });
  const world = await name.textContent();

  await page.locator('.zen-exit').click();
  await page.locator('.shell-zen-open').click();
  await expect(name).toHaveText(world ?? '', { timeout: 30_000 });
  await expect(note).toHaveText('');
});
