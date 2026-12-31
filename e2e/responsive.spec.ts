import { expect, test, type Page } from '@playwright/test';
import { DAILY_STORAGE_KEY } from '../src/utils/constants';
import { assertButtonsLabelled, boot, invisibleTextIn, trackErrors } from './_helpers';

/**
 * PHASE 4 — RESPONSIVE / A11Y (DOM/viewport layer; canvas wall applies).
 *
 * The game is mobile-first; this sweeps a few viewport sizes and asserts the menu
 * chrome adapts: no horizontal overflow, the primary CTA stays on-screen, the
 * canvas fills the viewport. Plus a light a11y pass: buttons have accessible names,
 * interactive elements are focusable, no invisible-on-same-color text. This is NOT
 * a full WCAG audit — it flags the obvious gaps only. Nothing here tests the scene.
 */

const VIEWPORTS = [
  { name: 'small-phone', width: 360, height: 640 },
  { name: 'large-phone', width: 414, height: 896 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop-wide', width: 1440, height: 900 },
];

/** No horizontal overflow anywhere on the page (the classic mobile breakage). */
async function assertNoHorizontalOverflow(page: Page, width: number): Promise<void> {
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollW, 'no horizontal page overflow').toBeLessThanOrEqual(width + 1);
}

/** A locator's box sits fully within the viewport (reachable without scroll). */
async function assertInViewport(page: Page, sel: string, width: number, height: number): Promise<void> {
  const box = await page.locator(sel).boundingBox();
  expect(box, `${sel} has a box`).not.toBeNull();
  if (!box) return;
  expect(box.x, `${sel} left edge`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${sel} top edge`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${sel} right edge within width`).toBeLessThanOrEqual(width + 1);
  expect(box.y + box.height, `${sel} bottom edge within height`).toBeLessThanOrEqual(height + 1);
}

for (const vp of VIEWPORTS) {
  test(`start menu adapts at ${vp.name} (${vp.width}×${vp.height})`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await boot(page);

    // Canvas fills the viewport.
    const canvas = await page.locator('canvas').first().boundingBox();
    expect(canvas?.width ?? 0, 'canvas ~full width').toBeGreaterThanOrEqual(vp.width - 2);
    expect(canvas?.height ?? 0, 'canvas ~full height').toBeGreaterThanOrEqual(vp.height - 2);

    // No horizontal overflow; primary CTA and title are on-screen.
    await assertNoHorizontalOverflow(page, vp.width);
    await assertInViewport(page, '.shell-play', vp.width, vp.height);
    await assertInViewport(page, '.shell-start .shell-title', vp.width, vp.height);

    // a11y basics: labels + no invisible text.
    await assertButtonsLabelled(page, '.shell-start');
    expect(await invisibleTextIn(page, '.shell-start'), 'no invisible text').toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`car picker adapts at ${vp.name}`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await boot(page);
    await page.locator('.shell-cars').click();
    await expect(page.locator('.shell-carpicker')).toBeVisible();
    await assertNoHorizontalOverflow(page, vp.width);
    // The arrows + DONE must be reachable on-screen.
    for (const sel of ['.shell-prev', '.shell-next', '.shell-carpicker .shell-close']) {
      await assertInViewport(page, sel, vp.width, vp.height);
    }
    await assertButtonsLabelled(page, '.shell-carpicker');
    expect(await invisibleTextIn(page, '.shell-carpicker'), 'no invisible text in picker').toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const viewport of [{ width: 960, height: 600 }, { width: 1366, height: 650 }]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test('NEONDRIFT-T11 the start menu fits a short computer window', async ({ page }) => {
      await boot(page);

      const start = page.locator('.shell-start');
      const settings = start.locator('.shell-settings-open');
      const titleBox = await start.locator('.shell-title').boundingBox();
      const settingsBox = await settings.boundingBox();
      if (!titleBox || !settingsBox) throw new Error('The title and Settings button must have boxes');

      expect(titleBox.y, 'title starts inside the viewport').toBeGreaterThanOrEqual(0);
      expect(titleBox.y, 'title starts below Settings').toBeGreaterThanOrEqual(settingsBox.y + settingsBox.height);
      await expect(settings).toBeInViewport({ ratio: 1 });
      await expect(start.locator('.shell-play')).toBeInViewport({ ratio: 1 });

      // Pause the WebGL loop after boot so software rendering cannot delay the tile checks.
      await page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });

      const tiles = start.locator('.shell-tile');
      await expect(tiles).toHaveCount(8);
      for (const tile of await tiles.all()) {
        await tile.scrollIntoViewIfNeeded();
        await expect(tile).toBeInViewport({ ratio: 1 });
      }
    });
  });
}

for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
  test.describe(`${viewport.width}×${viewport.height} touch`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T44 every screen can be read and left on a phone on its side', async ({ page }) => {
      const history = Array.from({ length: 7 }, (_, day) => ({
        dateKey: 20260101 + day,
        bestScore: 1500,
        bestDistance: 600,
        bestCarId: 'pulse',
        runs: 1,
      }));
      await page.addInitScript(({ key, history }) => {
        localStorage.setItem(key, JSON.stringify({ history }));
      }, { key: DAILY_STORAGE_KEY, history });

      const stopFrameLoop = () => page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });
      await boot(page);
      await stopFrameLoop();

      const start = page.locator('.shell-start');
      await expect(start.locator('.shell-title')).toBeInViewport({ ratio: 1 });
      await expect(start.locator('.shell-play')).toBeInViewport({ ratio: 1 });
      const tileSelector = '.shell-start .shell-tile';
      const tiles = page.locator(tileSelector);
      await expect(tiles).toHaveCount(8);
      for (const [index, tile] of (await tiles.all()).entries()) {
        await tile.scrollIntoViewIfNeeded();
        // Allow the same one-pixel scroll rounding as the other responsive checks.
        await assertInViewport(page, `${tileSelector} >> nth=${index}`, viewport.width, viewport.height);
      }

      for (const [opener, screen, exitLabel] of [
        ['.shell-missions-open', '.shell-missions', 'DONE'],
        ['.shell-cars', '.shell-carpicker', 'DONE'],
        ['.shell-daily-open', '.shell-daily', 'DONE'],
        ['.shell-settings-open', '.shell-settings', 'CLOSE'],
        ['.shell-store-open', '.shell-store', 'Back to menu'],
        ['.shell-leaderboard-open', '.shell-leaderboard', 'Back to menu'],
      ]) {
        await start.locator(opener).tap();
        const panel = page.locator(screen);
        await expect(panel.locator('.shell-subtitle')).toBeInViewport({ ratio: 1 });
        if (screen === '.shell-daily') await expect(panel.locator('.shell-daily-row')).toHaveCount(7);
        const exit = panel.getByRole('button', { name: exitLabel, exact: true });
        await expect(exit).toBeInViewport({ ratio: 1 });
        await exit.tap();
        await expect(start).toBeVisible();
      }

      await start.locator('.shell-vscpu-open').tap();
      const picker = page.locator('.bot-race-ui');
      await expect(picker.getByRole('heading', { name: 'VS COMPUTER' })).toBeInViewport({ ratio: 1 });
      const back = picker.getByRole('button', { name: 'BACK', exact: true });
      await back.scrollIntoViewIfNeeded();
      await assertInViewport(page, '.bot-race-ui button:has-text("BACK")', viewport.width, viewport.height);
      await back.tap();
      await expect(start).toBeVisible();

      const openWipeout = async () => {
        await page.goto('/?screen=wipeout-unlock');
        await page.waitForFunction(() => window.__READY__ === true);
        await stopFrameLoop();
      };
      await openWipeout();
      const crash = page.locator('.shell-crash');
      await expect(crash.locator('.shell-wipeout')).toBeInViewport({ ratio: 1 });
      const replay = crash.locator('.shell-play-again');
      await expect(replay).toBeInViewport({ ratio: 1 });
      const menu = crash.locator('.shell-menu');
      await menu.scrollIntoViewIfNeeded();
      await assertInViewport(page, '.shell-crash .shell-menu', viewport.width, viewport.height);
      await menu.tap();
      await expect(start).toBeVisible();

      await openWipeout();
      await replay.tap();
      await expect(page.locator('body')).toHaveClass(/\bplaying\b/);
      await expect(crash).toBeHidden();
    });
  });
}

for (const viewport of [{ width: 390, height: 664 }, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
  test.describe(`${viewport.width}×${viewport.height} touch`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T91 the car stays in view while a color is tried on it', async ({ page }) => {
      await boot(page);
      await page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });

      const start = page.locator('.shell-start');
      await start.locator('.shell-store-open').tap();
      const store = page.locator('.shell-store');
      await expect(store.locator('.shell-store-try')).toHaveText('tap one to see it on your car');
      const preview = store.locator('.shell-store-preview');
      await expect(preview.locator('canvas')).toBeVisible();
      const rows = store.locator('.shell-store-cosmetics .shell-store-row');

      for (const row of [rows.first(), rows.last()]) {
        const name = row.locator('.shell-store-name');
        // Scroll the way a Tab focus does, so the row honours the list's scroll-padding below the car.
        // Playwright's own scroll-to-tap may stop with the row's top edge behind the sticky car.
        await row.evaluate((element) => element.scrollIntoView({ block: 'nearest' }));
        await name.tap();
        // The car's height is a share of the screen, so its edges can fall between pixels.
        // Allow the same one-pixel scroll rounding as the other responsive checks.
        await assertInViewport(page, '.shell-store-preview', viewport.width, viewport.height);
        const previewBox = await preview.boundingBox();
        const rowBox = await row.boundingBox();
        const listBox = await store.locator('.shell-scroll').boundingBox();
        if (!previewBox || !rowBox || !listBox) throw new Error('The preview, cosmetic row and list must have boxes');
        expect(previewBox.y, 'the list does not cut off the top of the car').toBeGreaterThanOrEqual(listBox.y - 1);
        expect(previewBox.y + previewBox.height, 'the list does not cut off the bottom of the car')
          .toBeLessThanOrEqual(listBox.y + listBox.height + 1);
        expect(rowBox.y, 'cosmetic row starts below the preview').toBeGreaterThanOrEqual(previewBox.y + previewBox.height);
        const nameHitsRow = await name.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          const hit = document.elementFromPoint(x + width / 2, y + height / 2);
          return element.closest('.shell-store-row')?.contains(hit);
        });
        expect(nameHitsRow, 'the middle of the name can be tapped').toBe(true);
      }

      const scrollBox = await store.locator('.shell-scroll').boundingBox();
      const pinnedBox = await preview.boundingBox();
      if (!scrollBox || !pinnedBox) throw new Error('The scroll area and preview must have boxes');
      expect(Math.abs(pinnedBox.y - scrollBox.y), 'preview sticks to the top of the scroll area').toBeLessThanOrEqual(1);

      await expect(store).toBeVisible();
      const back = store.getByRole('button', { name: 'Back to menu', exact: true });
      await assertInViewport(page, '.shell-back-store', viewport.width, viewport.height);
      await back.tap();
      await expect(start).toBeVisible();
    });
  });
}

for (const viewport of [{ width: 360, height: 640 }, { width: 844, height: 390 }, { width: 667, height: 375 }]) {
  test.describe(`${viewport.width}×${viewport.height} touch`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T87 the pause screen fits a phone with its sound switches', async ({ page }) => {
      await boot(page);
      // Keep the run in place while checking the controls, including on slow software renderers.
      await page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });
      await page.locator('.shell-play').tap();
      const touchSlowMo = page.locator('.touch-slowmo');
      await expect(touchSlowMo).toBeVisible();
      await page.locator('.shell-pause-btn').tap();

      const pause = page.locator('.shell-pause');
      const title = pause.getByRole('heading', { name: 'PAUSED' });
      const resume = pause.getByRole('button', { name: 'RESUME', exact: true });
      const quit = pause.getByRole('button', { name: 'QUIT TO MENU' });
      const sound = pause.getByRole('switch', { name: 'Sound' });
      const music = pause.getByRole('switch', { name: 'Music' });
      for (const control of [title, resume, quit, sound, music]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      await expect(sound).toHaveText('SOUND ON');
      await sound.tap();
      await expect(sound).toHaveText('SOUND OFF');
      await expect(music).toHaveText('MUSIC ON');
      if (viewport.width === 360) {
        const soundBox = await sound.boundingBox();
        const musicBox = await music.boundingBox();
        if (!soundBox || !musicBox) throw new Error('Both sound switches must have boxes');
        expect(soundBox.y).toBe(musicBox.y);
        expect(soundBox.x + soundBox.width).toBeLessThan(musicBox.x);
      }

      await resume.tap();
      await expect(pause).toBeHidden();
      await expect(touchSlowMo).toBeVisible();
    });
  });
}

test('a11y: interactive elements are keyboard-focusable', async ({ page }) => {
  await boot(page);
  // The PLAY button can take focus (it's a real <button>, focusable by default).
  await page.locator('.shell-play').focus();
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName);
  expect(focusedTag, 'a button receives focus').toBe('BUTTON');
  // Tab moves focus to another focusable control (not stuck on body).
  await page.keyboard.press('Tab');
  const stillInteractive = await page.evaluate(() => document.activeElement?.tagName);
  expect(['BUTTON', 'A', 'INPUT'], 'Tab lands on an interactive element').toContain(stillInteractive);
});

test('a11y: the icon-only pause button has an accessible name', async ({ page }) => {
  await boot(page);
  await page.locator('.shell-play').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  const pause = page.locator('.shell-pause-btn');
  await expect(pause).toBeVisible();
  // It renders a glyph ("❚❚"); an icon-only control should still expose a name
  // (text content or aria-label) so it isn't an unlabelled button to AT.
  const label = ((await pause.textContent())?.trim() ?? '') + ((await pause.getAttribute('aria-label'))?.trim() ?? '');
  expect(label.length, 'pause button has a name').toBeGreaterThan(0);
});
