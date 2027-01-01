import { expect, test, type Page } from '@playwright/test';
import { boot, trackErrors } from './_helpers';
import { UI } from '../src/utils/constants';

/**
 * PHASE 3 — INTERACTION FLOWS: full WIRING between screens, not just presence.
 * Catches broken inter-screen plumbing (a button that renders but does the wrong
 * thing, state that leaks between runs, a persisted setting that doesn't stick).
 *
 * CANVAS WALL: verification uses the DOM, localStorage, and the read-only debug mirror.
 * The HUD distinguishes
 * mode via `.hud-lives` (slalom-only) and `.hud-combo` ("x1.0" classic vs
 * "CLEAN x" slalom). No in-scene assertions.
 */

const PROGRESS_KEY = 'neon-drift.progress';
const SETTINGS_KEY = 'neon-drift.settings';
const ALL_CARS = ['pulse', 'vapor', 'ember', 'ghost', 'nova', 'onyx', 'slipstream'];

const lsNumber = (page: Page, sel: string) =>
  page.locator(sel).textContent().then((t) => parseInt((t ?? '').replace(/[^\d]/g, ''), 10) || 0);

test('NEONDRIFT-T89 a shortcut key leaves the start screen and WIPEOUT alone', async ({ page }) => {
  const start = page.locator('.shell-start');
  const wipeout = page.locator('.shell-crash');
  const body = page.locator('body');
  await boot(page);
  await page.keyboard.press('Control');
  await expect(start).toBeVisible();
  await page.keyboard.press('F2');
  await expect(start).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(body).toHaveClass(/\bplaying\b/);

  await page.goto('/?screen=wipeout-best');
  await expect(wipeout).toBeVisible();
  await page.waitForTimeout(UI.crashRetryDelayMs);
  await page.keyboard.press('Control');
  await expect(wipeout).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(wipeout).toBeHidden();
  await expect(body).toHaveClass(/\bplaying\b/);
});

test('classic crash → PLAY AGAIN restarts a CLEAN run (score reset, classic mode)', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 21); // straight run crashes ~3s
  await page.locator('.shell-play').click();
  await expect(page.locator('.shell-crash')).toBeVisible({ timeout: 20_000 });
  const crashedScore = await lsNumber(page, '.shell-crash-score');
  expect(crashedScore, 'first run actually scored').toBeGreaterThan(0);

  await page.locator('.shell-play-again').click();
  await expect(page.locator('.shell-crash')).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  // Fresh run: the live HUD score is back near zero (NOT the carried-over crash
  // score), combo reset, and it's classic (lives row hidden).
  expect(await lsNumber(page, '.hud-stat >> nth=2'), 'score reset on restart').toBeLessThan(200);
  await expect(page.locator('.hud-combo')).toHaveText('x1.0');
  await expect(page.locator('.hud-lives')).toBeHidden();
  expect(errors).toEqual([]);
});

test('classic vs daily PLAY launch the correct mode (HUD lives row is the tell)', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);
  // Classic: no lives row, numeric combo.
  await page.locator('.shell-play').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  await expect(page.locator('.hud-lives')).toBeHidden();
  await expect(page.locator('.hud-combo')).toHaveText(/^x\d/);

  // Back to menu, then DAILY: lives row visible, CLEAN combo.
  await page.keyboard.press('Escape'); // pause
  await page.locator('.shell-quit').click();
  await expect(page.locator('.shell-start')).toBeVisible();
  await page.locator('.shell-daily-open').click();
  await page.locator('.shell-play-daily').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  await expect(page.locator('.hud-lives')).toBeVisible();
  await expect(page.locator('.hud-combo')).toHaveText(/CLEAN x/);
  expect(errors).toEqual([]);
});

test('daily crash → PLAY AGAIN replays DAILY mode, not classic [slow]', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);
  await page.locator('.shell-daily-open').click();
  await page.locator('.shell-play-daily').click();
  await expect(page.locator('.hud-lives')).toBeVisible(); // daily/slalom confirmed
  // A straight daily run crashes in ~12s (3 missed gate-walls) — generous wait.
  await expect(page.locator('.shell-crash')).toBeVisible({ timeout: 30_000 });

  await page.locator('.shell-play-again').click();
  await expect(page.locator('.shell-crash')).toBeHidden();
  // The replay must stay DAILY (lives row visible again) — not fall back to classic.
  await expect(page.locator('.hud-lives')).toBeVisible();
  await expect(page.locator('.hud-combo')).toHaveText(/CLEAN x/);
  expect(errors).toEqual([]);
});

test('NEONDRIFT-T105 a Daily run over midnight leaves the new day unplayed', async ({ page }) => {
  test.slow(); // A full run can take longer with software rendering.
  await page.setViewportSize({ width: 800, height: 600 });
  const errors = trackErrors(page);
  const [beforeMidnight, afterMidnight] = await page.evaluate(() => [
    new Date(2026, 11, 31, 23, 59).getTime(),
    new Date(2027, 0, 1, 0, 1).getTime(),
  ]);
  await page.clock.setFixedTime(beforeMidnight);
  await boot(page);
  await page.locator('.shell-daily-open').click();
  await page.locator('.shell-play-daily').click();
  await expect(page.locator('.hud-lives')).toBeVisible();
  await page.clock.setFixedTime(afterMidnight);

  const crash = page.locator('.shell-crash');
  await expect(crash).toBeVisible({ timeout: 90_000 });
  await expect(crash.locator('.shell-crash-target')).toHaveText('Play today to make it 2 days in a row');
  await expect(crash.locator('.shell-crash-best')).toHaveText(/^that day /);

  await crash.getByRole('button', { name: 'MENU', exact: true }).click();
  await page.locator('.shell-daily-open').click();
  await expect(page.locator('.shell-daily-today')).toHaveText('TODAY: not played yet');
  const rows = page.locator('.shell-daily-history .shell-daily-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('.shell-lb-date')).toHaveText('2026-12-31');
  expect(errors).toEqual([]);
});

test('car selection persists to localStorage (and survives reopening the picker)', async ({ page }) => {
  const errors = trackErrors(page);
  // Unlock every car so a non-starter is selectable (fresh profile = starter only).
  await page.addInitScript(([key, cars]) => {
    localStorage.setItem(key as string, JSON.stringify({ unlocked: cars }));
  }, [PROGRESS_KEY, ALL_CARS]);
  await boot(page);

  await page.locator('.shell-cars').click();
  await page.locator('.shell-next').click(); // pulse → vapor (next in roster)
  const shown = (await page.locator('.shell-car-name').textContent())?.trim().toLowerCase();
  expect(shown).toBe('vapor');
  await page.locator('.shell-carpicker .shell-close').click(); // DONE

  const persisted = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').selectedCarId, SETTINGS_KEY);
  expect(persisted, 'selectedCarId persisted').toBe('vapor');

  // Reopen the picker — it should still be on vapor.
  await page.locator('.shell-cars').click();
  expect((await page.locator('.shell-car-name').textContent())?.trim().toLowerCase()).toBe('vapor');
  expect(errors).toEqual([]);
});

test('NEONDRIFT-T110 a bought car is the car of the next run', async ({ page }) => {
  const errors = trackErrors(page);
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ credits: 1200, unlocked: ['pulse'] }));
  }, PROGRESS_KEY);
  await boot(page);

  const openCars = page.locator('.shell-cars');
  const picker = page.locator('.shell-carpicker');
  const carName = picker.locator('.shell-car-name');
  const carLock = picker.locator('.shell-car-lock');
  await openCars.click();
  for (let i = 0; i < ALL_CARS.indexOf('nova'); i++) {
    await picker.getByRole('button', { name: 'next car' }).click();
  }
  await expect(carName).toHaveText('Nova');
  await expect(carLock).toContainText('Hit an ×10 combo');
  await picker.getByRole('button', { name: 'DONE' }).click();

  await page.locator('.shell-store-open').click();
  const store = page.locator('.shell-store');
  const nova = store.locator('.shell-store-cars .shell-store-row').filter({ hasText: 'Nova' });
  await nova.getByRole('button', { name: '1200 ★' }).click();
  await nova.getByRole('button', { name: 'DRIVE', exact: true }).click();
  await expect(nova.locator('.shell-store-owned')).toHaveText('DRIVING');
  const selected = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').selectedCarId, SETTINGS_KEY);
  expect(selected).toBe('nova');

  await store.getByRole('button', { name: 'Back to menu' }).click();
  await openCars.click();
  await expect(carName).toHaveText('Nova');
  await expect(carLock).toBeEmpty();
  expect(errors).toEqual([]);
});

test('settings: every row and CLOSE fit on a phone held sideways, music switch included', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');
  await page.waitForFunction(() => window.__READY__ === true);
  await page.locator('.shell-settings-open').click();
  await expect(page.locator('.shell-settings .shell-subtitle')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.shell-settings .shell-close')).toBeInViewport({ ratio: 1 });
  await page.locator('.shell-toggle-music').click();
  await expect(page.locator('.shell-toggle-music')).toHaveAttribute('aria-checked', 'false');
});

test('settings: sound toggle persists to localStorage and survives a reload', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);
  await page.locator('.shell-settings-open').click();
  const before = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').soundEnabled ?? true, SETTINGS_KEY);
  await page.locator('.shell-toggle-sound').click();
  const after = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').soundEnabled, SETTINGS_KEY);
  expect(after, 'soundEnabled flipped + persisted').toBe(!before);

  // Survives a reload (the readout reflects the persisted value).
  await page.reload();
  await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 30_000 });
  await page.locator('.shell-settings-open').click();
  const reloaded = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}').soundEnabled, SETTINGS_KEY);
  expect(reloaded).toBe(after);
  expect(errors).toEqual([]);
});

test('menu round-trips through every panel without sticking; PLAY still works after', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);
  for (const [open, close] of [
    ['.shell-leaderboard-open', '.shell-close-leaderboard'],
    ['.shell-daily-open', '.shell-close-daily'],
    ['.shell-missions-open', '.shell-close-missions'],
    ['.shell-cars', '.shell-carpicker .shell-close'],
    ['.shell-settings-open', '.shell-settings .shell-close'],
  ] as const) {
    await page.locator(open).click();
    await page.locator(close).click();
    await expect(page.locator('.shell-start'), `back to start after ${open}`).toBeVisible();
  }
  // Plumbing intact after all that navigation: PLAY still launches a run.
  await page.locator('.shell-play').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  expect(errors).toEqual([]);
});

test.describe('phone Back navigation', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('NEONDRIFT-T70 Back steps back through a run, Zen and the race screens', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/robots.txt');
    await boot(page);
    const gameUrl = page.url();
    const start = page.locator('.shell-start');

    await page.locator('.shell-missions-open').tap();
    await expect(page.locator('.shell-missions')).toBeVisible();
    await page.goBack();
    await expect(start).toBeVisible();

    await page.locator('.shell-play').tap();
    await expect(page.getByRole('button', { name: 'deploy slow-mo' })).toBeVisible();
    await page.goBack();
    await expect(page.locator('.shell-pause')).toBeVisible();
    await page.waitForFunction(() => history.state?.neonBack === true);
    await page.goBack();
    await expect(start).toBeVisible();

    for (const [open, panel] of [
      ['.shell-zen-open', '.zen-overlay'],
      ['.shell-vscpu-open', '.bot-race-ui'],
      ['.shell-mp-open', '.mp-race-ui'],
    ]) {
      await page.locator(open).tap();
      await expect(page.locator(panel)).toBeVisible();
      await page.goBack();
      await expect(start).toBeVisible();
      await expect(page.locator(panel)).toHaveCount(0);
      await expect(page).toHaveURL(gameUrl);
    }

    await page.goBack();
    await expect(page).toHaveURL('/robots.txt');
    expect(errors).toEqual([]);
  });
});

test('NEONDRIFT-T88 Esc leaves Zen and the race lobbies', async ({ page }) => {
  test.slow(); // Loading Zen and opening all three panels can be slow with software rendering.
  const errors = trackErrors(page);
  await boot(page);
  const start = page.locator('.shell-start');
  const pause = page.locator('.shell-pause');

  for (const [open, panelSelector] of [
    ['.shell-zen-open', '.zen-overlay'],
    ['.shell-vscpu-open', '.bot-race-ui'],
    ['.shell-mp-open', '.mp-race-ui'],
  ]) {
    const panel = page.locator(panelSelector);
    await page.locator(open).click();
    // Zen loads its module on first entry.
    await expect(panel).toBeVisible({ timeout: 15_000 });
    if (panelSelector === '.zen-overlay') {
      await expect(panel.getByText('Esc to leave')).toBeVisible();
    } else if (panelSelector === '.mp-race-ui') {
      const code = panel.getByPlaceholder('CODE');
      await code.focus();
      await expect(code).toBeFocused();
    }

    await page.keyboard.press('Escape');
    await expect(start).toBeVisible();
    await expect(panel).toHaveCount(0);
    await expect(pause).toBeHidden();
  }

  await page.locator('.shell-play').click();
  await expect(page.locator('body')).toHaveClass(/\bplaying\b/);
  await page.keyboard.press('Escape');
  await expect(pause).toBeVisible();
  expect(errors).toEqual([]);
});

test('Esc pause → Esc resume returns to the SAME run (distance keeps climbing)', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);
  await page.locator('.shell-play').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('.shell-pause')).toBeVisible();
  // Read the RAW distance from the debug mirror (not the HUD text): the HUD now formats US miles/feet
  // (#174), so digit-stripping the label is unit-dependent + fragile across the ft↔mi switch. The raw
  // value is the unit-independent source of truth for "distance kept climbing".
  const rawDist = () => page.evaluate(() => (window as unknown as { __neonDebug?: { distance: number } }).__neonDebug?.distance ?? 0);
  const distAtPause = await rawDist(); // frozen while paused
  await page.keyboard.press('Escape'); // resume
  await expect(page.locator('.shell-pause')).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('playing'))).toBe(true);
  // Same run continued: distance advances from where it paused (not reset to 0).
  await expect.poll(rawDist).toBeGreaterThan(distAtPause);
  expect(errors).toEqual([]);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test.describe(`touch phone ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T61 the slow-mo button is dim while the bank is empty', async ({ page }) => {
      await boot(page, 21);
      await page.locator('.shell-play').tap();
      const button = page.getByRole('button', { name: 'deploy slow-mo' });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('data-state', 'empty');

      const { empty, ready } = await button.evaluate((element: HTMLElement) => {
        const empty = Number(getComputedStyle(element).opacity);
        element.dataset.state = 'ready';
        const ready = Number(getComputedStyle(element).opacity);
        return { empty, ready };
      });
      expect(empty).toBeLessThan(1);
      expect(ready).toBe(1);
    });

    test('NEONDRIFT-T56 RESUME counts down before the run goes on', async ({ page }) => {
      const errors = trackErrors(page);
      const distance = () => page.evaluate(() => window.__neonDebug?.distance ?? 0);
      const mode = () => page.evaluate(() => window.__neonDebug?.mode);
      const pause = page.locator('.shell-pause-btn');
      const slowMo = page.getByRole('button', { name: 'deploy slow-mo' });
      await boot(page);
      await page.locator('.shell-play').tap();
      await expect(slowMo).toBeVisible();
      await expect.poll(distance).toBeGreaterThan(0);
      await pause.tap();
      const resume = page.getByRole('button', { name: 'RESUME', exact: true });
      await expect(resume).toBeVisible();
      await expect.poll(mode).toBe('paused');
      const pausedDistance = await distance();

      const count = page.locator('.shell-resume-count');
      const notes = await count.evaluateHandle((element: HTMLElement) => {
        const samples: Array<{
          number: string | null; width: number; height: number; top: number; bottom: number;
          distance: number | undefined; playing: boolean;
        }> = [];
        const observer = new MutationObserver(() => {
          if (element.hidden) {
            observer.disconnect();
            return;
          }
          const { width, height, top, bottom } = element.getBoundingClientRect();
          samples.push({
            number: element.textContent, width, height, top, bottom,
            distance: window.__neonDebug?.distance,
            playing: document.body.classList.contains('playing'),
          });
        });
        observer.observe(element, { childList: true, attributes: true, attributeFilter: ['hidden'] });
        return samples;
      });

      await resume.tap();
      await expect(page.locator('body')).toHaveClass(/\bplaying\b/);
      await expect(count).toBeHidden();
      const samples = await notes.jsonValue();
      expect(samples.map(({ number }) => number)).toEqual(['3', '2', '1']);
      for (const sample of samples) {
        expect(sample.width).toBeGreaterThan(0);
        expect(sample.height).toBeGreaterThan(0);
        expect(sample.top).toBeGreaterThanOrEqual(0);
        expect(sample.bottom).toBeLessThanOrEqual(viewport.height / 3);
        expect(sample.distance).toBe(pausedDistance);
        expect(sample.playing).toBe(false);
      }
      await expect(slowMo).toBeVisible();
      await expect(pause).toBeVisible();
      await expect.poll(distance).toBeGreaterThan(pausedDistance);
      expect(errors).toEqual([]);
    });
  });
}

test('NEONDRIFT-T35 a paused VS Computer race stands still and QUIT TO MENU ends it', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page, 123);
  await page.locator('.shell-vscpu-open').click();
  await page.locator('.bot-race-ui').getByRole('button', { name: 'HARD', exact: true }).click();
  const hud = page.locator('.race-hud');
  await expect(hud).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('.shell-pause')).toBeVisible();
  await expect(hud).toBeHidden();
  const pausedText = await hud.textContent();
  await page.waitForTimeout(1000);
  expect(await hud.textContent()).toBe(pausedText);

  await page.locator('.shell-resume').click();
  await expect(hud).toBeVisible();
  await page.locator('.shell-pause-btn').click();
  await page.locator('.shell-quit').click();
  await expect(page.locator('.shell-start')).toBeVisible();
  await expect(page.locator('.race-hud, .race-progress, .race-toast, .bot-race-strip, .race-result')).toHaveCount(0);

  await page.locator('.shell-play').click();
  await expect(page.locator('body')).toHaveClass(/\bplaying\b/);
  await expect(hud).toHaveCount(0);
  expect(errors).toEqual([]);
});
