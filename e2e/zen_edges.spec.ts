import { expect, test, type Locator } from '@playwright/test';
import { boot } from './_helpers';

const PHONES = [
  { viewport: { width: 390, height: 844 }, insets: { top: 59, right: 0, bottom: 34, left: 0 } },
  { viewport: { width: 844, height: 390 }, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
];

const bounds = (locator: Locator) => locator.evaluate((element) => {
  const { top, right, bottom, left } = element.getBoundingClientRect();
  return { top, right, bottom, left };
});

for (const { viewport, insets } of PHONES) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T45 the notch and the home bar cover nothing a Zen player needs', async ({ page }) => {
      await boot(page);
      await page.locator('.shell-zen-open').tap();

      const overlay = page.locator('.zen-overlay');
      await expect(overlay).toBeVisible({ timeout: 30_000 });
      const exit = overlay.locator('.zen-exit');
      const map = overlay.locator('.zen-minimap');
      const gas = overlay.getByRole('button', { name: 'GAS', exact: true });
      const brake = overlay.getByRole('button', { name: 'BRAKE', exact: true });
      const hint = overlay.locator('.zen-hint');
      const controls = { EXIT: exit, map, GAS: gas, BRAKE: brake };
      for (const control of Object.values(controls)) await expect(control).toBeVisible();
      await expect(hint).toBeVisible();

      expect(await bounds(exit)).toMatchObject({ top: 12, left: 12 });
      expect(await bounds(map)).toMatchObject({ top: 14, right: viewport.width - 14 });

      await overlay.evaluate((element, edges) => {
        for (const [side, px] of Object.entries(edges)) {
          element.style.setProperty(`--safe-${side}`, `${px}px`);
        }
      }, insets);

      for (const [name, control] of Object.entries(controls)) {
        const box = await bounds(control);
        expect(box.top, name).toBeGreaterThanOrEqual(insets.top);
        expect(box.right, name).toBeLessThanOrEqual(viewport.width - insets.right);
        expect(box.bottom, name).toBeLessThanOrEqual(viewport.height - insets.bottom);
        expect(box.left, name).toBeGreaterThanOrEqual(insets.left);
      }

      const hintBox = await bounds(hint);
      const mapBox = await bounds(map);
      expect(hintBox.top).toBeGreaterThanOrEqual(insets.top);
      if (viewport.width === 390) expect(hintBox.top - mapBox.bottom).toBe(12);
      else expect(hintBox.right).toBeLessThanOrEqual(mapBox.left);

      await exit.tap();
      await expect(page.locator('.shell-start')).toBeVisible();
      await expect(overlay).toHaveCount(0);
    });
  });
}
