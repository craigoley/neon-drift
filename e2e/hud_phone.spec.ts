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

const MESSAGE_VIEWPORTS = [
  { width: 360, height: 640, touch: true },
  { width: 844, height: 390, touch: true },
  { width: 1280, height: 720, touch: false },
];

for (const { width, height, touch } of MESSAGE_VIEWPORTS) {
  test.describe(`message stack at ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });

    test('NEONDRIFT-T26 no HUD message lies over another', async ({ page }) => {
      await boot(page);
      await page.locator('.shell-daily-open').click();
      await page.locator('.shell-play-daily').click();
      await expect(page.locator('.hud-lives')).toBeVisible();
      await expect(page.locator('.shell-pause-btn')).toBeVisible();
      if (touch) await expect(page.locator('.touch-slowmo')).toBeVisible();

      // Populate and measure in one frame so the game cannot rewrite the fixture.
      const { overlaps, messages } = await page.evaluate(() => {
        const chips = Array.from(document.querySelectorAll<HTMLElement>('.hud-pup'));
        for (const chip of chips) {
          chip.style.display = 'flex';
          chip.querySelector('.hud-pup-timer')!.textContent = '2/4';
        }
        const copy = {
          '.hud-nearmiss': 'MISS · 2 LEFT',
          '.hud-toast': 'POWERUPS COLLECTED!',
          '.hud-roadcue': 'HEAVY TRAFFIC AHEAD',
        };
        const lines = Object.entries(copy).map(([selector, text]) => {
          const line = document.querySelector<HTMLElement>(selector)!;
          line.textContent = text;
          line.style.opacity = '1';
          return line;
        });
        const box = (el: Element) => {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          return { text: el.textContent || el.className, left, top, right, bottom };
        };
        const messages = lines.map(box);
        const otherBoxes = [...chips, ...document.querySelectorAll(
          '.hud-lives, .shell-pause-btn, .hud-stats > *',
        )].map(box).filter((b) => b.right > b.left && b.bottom > b.top);
        const overlaps = messages.flatMap((a, index) =>
          [...messages.slice(index + 1), ...otherBoxes]
            .filter((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
            .map((b) => `${a.text} overlaps ${b.text}`),
        );
        return { overlaps, messages };
      });

      expect(overlaps).toEqual([]);
      for (const { text, left, top, right, bottom } of messages) {
        expect(right, text).toBeGreaterThan(left);
        expect(bottom, text).toBeGreaterThan(top);
        expect(left, text).toBeGreaterThanOrEqual(0);
        expect(right, text).toBeLessThanOrEqual(width);
      }
      expect(messages.at(-1)!.bottom).toBeLessThan(height * 0.6);
    });
  });
}
