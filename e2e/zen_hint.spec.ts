/**
 * The ZEN hint teaches the controls, then gets out of the way: it stays while the player has not
 * driven yet and goes for good once they have.
 */
import { test, expect } from '@playwright/test';
import { boot } from './_helpers';

test('the Zen hint goes away once the player drives', async ({ page }) => {
  await boot(page);
  await page.locator('.shell-zen-open').click();
  const hint = page.locator('.zen-hint');
  await expect(hint).toBeVisible();

  await page.keyboard.down('ArrowUp');
  await expect(hint).toBeHidden({ timeout: 30_000 });

  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(1_000);
  await expect(hint).toBeHidden();
});
