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

const setInsets = (overlay: Locator, insets: Record<string, number>) =>
  overlay.evaluate((element, edges) => {
    for (const [side, px] of Object.entries(edges)) {
      element.style.setProperty(`--safe-${side}`, `${px}px`);
    }
  }, insets);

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

      await setInsets(overlay, insets);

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

    test('NEONDRIFT-T115 Zen turns its sound off on a phone', async ({ page }) => {
      await boot(page);
      await page.locator('.shell-zen-open').tap();

      const overlay = page.locator('.zen-overlay');
      const sound = overlay.getByRole('switch', { name: 'Sound', exact: true });
      await expect(sound).toBeVisible({ timeout: 30_000 });
      await expect(sound).toHaveText('SOUND ON');
      await expect(sound).toHaveAttribute('aria-checked', 'true');
      await setInsets(overlay, insets);

      const soundBox = await bounds(sound);
      expect(soundBox.top).toBeGreaterThanOrEqual(insets.top);
      expect(soundBox.right).toBeLessThanOrEqual(viewport.width - insets.right);
      expect(soundBox.bottom).toBeLessThanOrEqual(viewport.height - insets.bottom);
      expect(soundBox.left).toBeGreaterThanOrEqual(insets.left);

      const exit = overlay.locator('.zen-exit');
      const controls = {
        EXIT: exit,
        map: overlay.locator('.zen-minimap'),
        hint: overlay.locator('.zen-hint'),
        GAS: overlay.getByRole('button', { name: 'GAS', exact: true }),
        BRAKE: overlay.getByRole('button', { name: 'BRAKE', exact: true }),
      };
      for (const [name, control] of Object.entries(controls)) {
        await expect(control).toBeVisible();
        const box = await bounds(control);
        const overlaps = soundBox.left < box.right && soundBox.right > box.left &&
          soundBox.top < box.bottom && soundBox.bottom > box.top;
        expect(overlaps, `Sound overlaps ${name}`).toBe(false);
      }

      await sound.tap();
      await expect(sound).toHaveText('SOUND OFF');
      await expect(sound).toHaveAttribute('aria-checked', 'false');
      await expect(overlay).toBeVisible();

      await exit.tap();
      await expect(overlay).toHaveCount(0);
      await page.locator('.shell-settings-open').tap();
      const savedSound = page.locator('.shell-settings .shell-toggle-sound');
      await expect(savedSound).toBeVisible();
      await expect(savedSound).toHaveText('OFF');
      await expect(savedSound).toHaveAttribute('aria-checked', 'false');

      await page.locator('.shell-settings .shell-close').tap();
      await page.locator('.shell-zen-open').tap();
      await expect(sound).toHaveText('SOUND OFF');
      await expect(sound).toHaveAttribute('aria-checked', 'false');
    });
  });
}
