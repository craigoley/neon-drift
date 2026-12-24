import { expect, test } from '@playwright/test';
import { boot } from './_helpers';

/** The phone HUD: the pause button sits in the top-left corner and must cover no reading. */

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];
/** The longest text each reading can hold in a long run, in HUD order. */
const LONG_VALUES = ['186 MPH', '12.34 mi', '123456 PTS', 'x10.0', 'best 123456'];

for (const viewport of PHONES) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T6 the pause button covers no reading', async ({ page }) => {
      await boot(page);
      await page.locator('.shell-daily-open').tap();
      await page.locator('.shell-play-daily').tap();
      await expect(page.locator('.shell-pause-btn')).toBeVisible();
      await expect(page.locator('.hud-lives')).toBeVisible();

      // One call writes the text and reads the boxes, because the game rewrites the text each frame.
      const measure = (values: readonly string[] | null) =>
        page.evaluate((texts) => {
          const readings = Array.from(document.querySelectorAll<HTMLElement>('.hud-stats > *'));
          if (texts) readings.forEach((reading, i) => (reading.textContent = texts[i]));
          const box = (el: Element) => {
            const { left, top, right, bottom } = el.getBoundingClientRect();
            return { text: el.textContent || el.className, left, top, right, bottom };
          };
          const button = box(document.querySelector('.shell-pause-btn')!);
          const boxes = [...readings, document.querySelector('.hud-lives')!].map(box);
          return {
            covered: boxes
              .filter((b) => b.right > b.left)
              .filter((b) => b.left < button.right && b.right > button.left && b.top < button.bottom && b.bottom > button.top)
              .map((b) => b.text),
            rightmost: Math.max(...boxes.map((b) => b.right)),
          };
        }, values);

      for (const values of [null, LONG_VALUES]) {
        const { covered, rightmost } = await measure(values);
        expect(covered).toEqual([]);
        expect(rightmost).toBeLessThanOrEqual(viewport.width);
      }
    });
  });
}
