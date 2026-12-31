/**
 * A laptop with a touch screen has 'ontouchstart' in its window but a mouse as its first pointer.
 * Its player is told about the keys as well as the finger, and the mouse holds GAS in Zen.
 */
import { test, expect, type Page } from '@playwright/test';
import { boot } from './_helpers';

interface Dbg { zen?: { speed: number } }

const speed = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __neonDebug?: Dbg }).__neonDebug?.zen?.speed ?? 0);

test.use({ viewport: { width: 1280, height: 720 }, hasTouch: true, isMobile: false });

test('NEONDRIFT-T98 a touch laptop drives with its keys and its mouse', async ({ page }) => {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q.replace(/\s/g, '') === '(pointer:coarse)'
        ? ({ ...real('not all'), matches: false, media: q } as MediaQueryList)
        : real(q);
  });
  await boot(page);
  expect(await page.evaluate(() => 'ontouchstart' in window)).toBe(true);
  expect(await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches)).toBe(false);

  const startHint = page.locator('.shell-start .shell-hint');
  await expect(startHint).toContainText('← →');
  await expect(startHint).toContainText('finger');

  await page.locator('.shell-zen-open').click();
  await expect(page.locator('.zen-overlay')).toBeVisible();
  const zenHint = page.locator('.zen-hint p').first();
  await expect(zenHint).toContainText('↑');
  await expect(zenHint).toContainText('GAS');

  const gas = page.getByRole('button', { name: 'GAS', exact: true });
  const box = (await gas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(10);

  await page.mouse.up();
  const atLetGo = await speed(page);
  await expect.poll(() => speed(page), { timeout: 15_000 }).toBeLessThan(atLetGo * 0.7);
});
