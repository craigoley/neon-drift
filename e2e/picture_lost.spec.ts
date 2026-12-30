import { expect, test } from '@playwright/test';
import { boot } from './_helpers';

declare global {
  interface Window {
    pictureLoss?: WEBGL_lose_context;
  }
}

test('NEONDRIFT-T46 a run whose picture is lost pauses, says so and goes on when it is back', async ({ page }) => {
  await boot(page);
  const canvas = page.locator('#app > canvas');
  await page.locator('.shell-play').click();
  await expect.poll(() => page.evaluate(() => window.__neonDebug?.mode)).toBe('playing');

  await canvas.evaluate((element: HTMLCanvasElement) => {
    const extension = element.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('WEBGL_lose_context is unavailable');
    window.pictureLoss = extension;
    extension.loseContext();
  });
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(/Your device stopped drawing the game\./);
  await expect(alert.getByRole('button', { name: 'RELOAD' })).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.__neonDebug?.mode)).toBe('paused');

  await page.keyboard.press('p');
  await page.keyboard.press('Tab');
  await expect(page.locator('.shell :focus')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(alert).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__neonDebug?.mode)).toBe('paused');

  await page.evaluate(() => window.pictureLoss!.restoreContext());
  await expect(alert).toHaveCount(0);
  await page.getByRole('button', { name: 'RESUME', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__neonDebug?.mode)).toBe('playing');

  await page.addStyleTag({ content: '.shell, .hud { visibility: hidden; }' });
  expect((await canvas.screenshot()).byteLength).toBeGreaterThan(5_000);
});

test('NEONDRIFT-T46 opening CARS twenty times keeps the picture', async ({ page }) => {
  await boot(page);
  const picker = page.locator('.shell-carpicker');
  const preview = picker.locator('canvas');
  for (let visit = 0; visit < 20; visit++) {
    await page.locator('.shell-cars').click();
    await expect(preview).toBeVisible();
    const context = await preview.evaluateHandle((element: HTMLCanvasElement) => element.getContext('webgl2'));
    await picker.locator('.shell-close').click();
    await expect.poll(() => context.evaluate((gl) => gl?.isContextLost())).toBe(true);
    await context.dispose();
  }

  const canvas = page.locator('#app > canvas');
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.getContext('webgl2')?.isContextLost())).toBe(false);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
