import { expect, test } from '@playwright/test';
import { boot } from './_helpers';

test.use({ baseURL: 'http://localhost:4174' });

test('NEONDRIFT-T47 a second visit with no network opens the menu, a run and Zen', async ({ page, context }) => {
  await boot(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  await context.setOffline(true);
  await expect(page.evaluate(() => fetch('/robots.txt', { cache: 'no-store' }))).rejects.toThrow();

  const offlinePage = await page.reload();
  expect(offlinePage?.fromServiceWorker()).toBe(true);
  await page.waitForFunction(() => window.__READY__ === true);
  await expect(page.locator('.shell-start')).toBeVisible();
  await page.locator('.shell-play').click();
  await expect(page.locator('body.playing')).toBeVisible();

  await page.reload();
  await page.waitForFunction(() => window.__READY__ === true);
  await page.locator('.shell-zen-open').click();
  await expect(page.locator('.zen-overlay')).toBeVisible();
});
