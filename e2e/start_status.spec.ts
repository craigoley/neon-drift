import { expect, test } from '@playwright/test';

test('NEONDRIFT-T76 a slow start says Loading and a failed one offers RELOAD', async ({ page, context }) => {
  const entryModule = '**/src/main.ts*';
  const release = Promise.withResolvers<void>();
  await page.route(entryModule, async (route) => {
    await release.promise;
    await route.continue();
  });

  const status = page.locator('#start-status');
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(status).toBeVisible();
    await expect(status).toHaveText('Loading Neon Drift…');
  } finally {
    release.resolve();
  }
  await page.waitForLoadState();
  await expect(page.locator('.shell-start')).toBeVisible();
  await expect(status).toHaveCount(0);
  await page.close();

  const failed = await context.newPage();
  await failed.route(entryModule, (route) => route.abort());
  await failed.goto('/');
  await expect(failed.getByText("Neon Drift couldn't start. Check your connection, then reload the page. If that doesn't help, update your browser.")).toBeVisible();
  await failed.unroute(entryModule);
  await Promise.all([
    failed.waitForEvent('load'),
    failed.getByRole('button', { name: 'RELOAD' }).click(),
  ]);
  await expect(failed.locator('.shell-start')).toBeVisible();
  await expect(failed.locator('#start-status')).toHaveCount(0);
});
