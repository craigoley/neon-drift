import { expect, test } from '@playwright/test';
import { boot } from './_helpers';
import { DAILY_STORAGE_KEY, SETTINGS_STORAGE_KEY } from '../src/utils/constants';

/** The phone HUD: the pause button sits in the top-left corner and must cover no reading. */

const PHONES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];
/** The longest text each reading can hold in a long run, in HUD order. */
const LONG_VALUES = ['186 MPH', '12.34 mi', '123456 PTS', 'x10.0', 'today 123456'];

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
          '.hud-roadcue': 'SHIELD · SURVIVES ONE HIT',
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

    test('NEONDRIFT-T41 no race readout lies over another or over a button', async ({ page }) => {
      // Keep software rendering cheap while the browser measures the DOM.
      await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ lowFx: true })), SETTINGS_STORAGE_KEY);
      await boot(page);
      await page.locator('.shell-vscpu-open').click();
      await page.locator('.bot-race-ui').getByRole('button', { name: 'MEDIUM', exact: true }).click();
      await expect(page.locator('.bot-race-strip')).toBeVisible();
      await expect(page.locator('.bot-race-strip')).toHaveText('RACING · vs COMPUTER · MEDIUM');
      await expect(page.locator('.race-progress')).toBeVisible();
      await expect(page.locator('.hud-stats')).toBeVisible();
      await expect(page.locator('.shell-pause-btn')).toBeVisible();
      if (touch) await expect(page.locator('.touch-slowmo')).toBeVisible();

      await expect(page.locator('.race-count')).toHaveCount(0);
      // The game updates the gap and chips every frame, so set the readings and measure in one call.
      const { overlaps, readouts, toastBottom, goalsHidden, chipsVisible } = await page.evaluate(() => {
        const chips = document.querySelectorAll<HTMLElement>('.hud-pup');
        for (const chip of chips) {
          chip.style.display = 'flex';
          chip.querySelector('.hud-pup-timer')!.textContent = '2/4';
        }
        const gap = document.querySelector('.race-hud > :first-child > :last-child')!;
        gap.textContent = '+0.25 mi ahead';
        const toast = document.querySelector<HTMLElement>('.race-toast')!;
        toast.textContent = 'OVERTAKE!';
        toast.style.opacity = '1';

        const box = (el: Element) => {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          return { text: el.textContent || el.className, left, top, right, bottom };
        };
        const readouts = Array.from(document.querySelectorAll('.race-hud > *, .race-progress'), box);
        const chipBoxes = Array.from(chips, box);
        const controls = Array.from(document.querySelectorAll('.hud-stats > *, .shell-pause-btn, .touch-slowmo'), box);
        const otherBoxes = [...chipBoxes, ...controls].filter((b) => b.right > b.left && b.bottom > b.top);
        const overlaps = readouts.flatMap((a, index) =>
          [...readouts.slice(index + 1), ...otherBoxes]
            .filter((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
            .map((b) => `${a.text} overlaps ${b.text}`),
        );
        return {
          overlaps,
          readouts,
          toastBottom: box(toast).bottom,
          goalsHidden: getComputedStyle(document.querySelector('.hud-objectives')!).display === 'none',
          chipsVisible: chipBoxes.length > 0 && chipBoxes.every((b) => b.right > b.left && b.bottom > b.top),
        };
      });

      expect(readouts).toHaveLength(5);
      expect(chipsVisible).toBe(true);
      expect(overlaps).toEqual([]);
      for (const { text, left, top, right, bottom } of readouts) {
        expect(right, text).toBeGreaterThan(left);
        expect(bottom, text).toBeGreaterThan(top);
        expect(left, text).toBeGreaterThanOrEqual(0);
        expect(right, text).toBeLessThanOrEqual(width);
      }
      expect(toastBottom).toBeLessThan(height * 0.6);
      expect(goalsHidden).toBe(true);
    });

    test('NEONDRIFT-T59 the start count is clear of the car and of every button', async ({ page }) => {
      await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ lowFx: true })), SETTINGS_STORAGE_KEY);
      await boot(page);
      await page.locator('.shell-vscpu-open').click();
      const medium = page.locator('.bot-race-ui').getByRole('button', { name: 'MEDIUM', exact: true });
      if (touch) await medium.tap();
      else await medium.click();

      const count = page.locator('.race-count');
      await expect(page.locator('.hud-stats')).toBeVisible();
      await expect(page.locator('.shell-pause-btn')).toBeVisible();
      if (touch) await expect(page.locator('.touch-slowmo')).toBeVisible();
      const { box, overlaps } = await count.evaluate((number) => {
        const box = number.getBoundingClientRect();
        const overlaps = [...document.querySelectorAll('.hud-stats > *, button')]
          .filter((el) => {
            const other = el.getBoundingClientRect();
            return other.width > 0 && other.height > 0 && getComputedStyle(el).visibility === 'visible' &&
              box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top;
          })
          .map((el) => el.textContent || el.className);
        return { box: box.toJSON(), overlaps };
      });
      expect(box.width).toBeGreaterThan(0);
      expect(box.height).toBeGreaterThan(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThan(height * 0.4);
      expect(overlaps).toEqual([]);
      await expect(count).toHaveCount(0);
    });
  });
}

const BEST_VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 844, height: 390 },
];

for (const viewport of BEST_VIEWPORTS) {
  test.describe(`today's best at ${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("NEONDRIFT-T99 today's best is on the screen and covers nothing", async ({ page }) => {
      // Save a Daily record for the page's own local day, built as dailyDateKey does.
      await page.addInitScript((key) => {
        const now = new Date();
        const dateKey = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
        const history = [{ dateKey, bestScore: 123456, bestDistance: 600, bestCarId: 'pulse', runs: 1 }];
        localStorage.setItem(key, JSON.stringify({ history }));
      }, DAILY_STORAGE_KEY);
      await boot(page);
      await page.locator('.shell-daily-open').tap();
      await page.locator('.shell-play-daily').tap();
      await expect(page.locator('.shell-pause-btn')).toBeVisible();
      await expect(page.locator('.hud-lives')).toBeVisible();
      await expect(page.locator('.hud-best')).toHaveText('today 123456');

      // Show every chip and measure in one call, because the game rewrites the HUD each frame.
      const { text, best, overlaps, chips } = await page.evaluate(() => {
        const chips = Array.from(document.querySelectorAll<HTMLElement>('.hud-pup'));
        for (const chip of chips) {
          chip.style.display = 'flex';
          chip.querySelector('.hud-pup-timer')!.textContent = '2/4';
        }
        const box = (el: Element) => {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          return { text: el.textContent || el.className, left, top, right, bottom };
        };
        const bestEl = document.querySelector('.hud-best')!;
        const best = box(bestEl);
        const others = [
          ...chips,
          ...document.querySelectorAll('.hud-lives, .shell-pause-btn, .hud-stats > *'),
        ].filter((el) => el !== bestEl).map(box).filter((b) => b.right > b.left && b.bottom > b.top);
        const overlaps = others
          .filter((b) => best.left < b.right && best.right > b.left && best.top < b.bottom && best.bottom > b.top)
          .map((b) => `${best.text} overlaps ${b.text}`);
        return { text: bestEl.textContent, best, overlaps, chips: chips.length };
      });

      expect(text).toBe('today 123456');
      expect(chips).toBe(4);
      expect(best.right).toBeGreaterThan(best.left);
      expect(best.bottom).toBeGreaterThan(best.top);
      expect(best.left).toBeGreaterThanOrEqual(0);
      expect(best.top).toBeGreaterThanOrEqual(0);
      expect(best.right).toBeLessThanOrEqual(viewport.width);
      expect(best.bottom).toBeLessThanOrEqual(viewport.height);
      expect(overlaps).toEqual([]);
    });
  });
}
