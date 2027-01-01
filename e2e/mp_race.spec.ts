import { expect, test } from '@playwright/test';
import { NET } from '../src/utils/constants';
import { boot, trackErrors } from './_helpers';

/**
 * MP-1 PR2 — the in-game 2P entry mounts from the start menu (DOM layer only).
 * Guards the menu button + overlay wiring. It does NOT exercise a live race or
 * lockstep sync — those need two browsers + the deployed signaling function and are
 * the manual device playtest. Canvas wall applies.
 */
test('2P RACE menu button opens the Host/Join race overlay, no console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await boot(page);

  const mpBtn = page.locator('.shell-mp-open');
  await expect(mpBtn).toBeVisible();
  await expect(mpBtn).toHaveText('2P RACE');
  await mpBtn.click();

  const ui = page.locator('.mp-race-ui');
  await expect(ui).toBeVisible();
  await expect(ui.getByRole('button', { name: 'HOST' })).toBeVisible();
  await expect(ui.getByRole('button', { name: 'JOIN' })).toBeVisible();
  await expect(ui).toContainText('2-PLAYER RACE');

  // Backing out returns to the start menu cleanly.
  await ui.getByRole('button', { name: 'BACK' }).click();
  await expect(page.locator('.shell-start')).toBeVisible();

  expect(errors, 'no console errors opening/closing the 2P overlay').toEqual([]);
});

test('the join-code field accepts "P" (global pause-on-P must not swallow it)', async ({ page }) => {
  // Regression: the window-global Shell key handler preventDefault'd 'P' (pause),
  // eating it before the focused input — and the match-code alphabet CONTAINS P, so
  // P-containing codes were un-joinable. Type a P-containing code via real keystrokes
  // (pressSequentially fires keydown, exercising the handler) and assert it lands.
  await boot(page);
  await page.locator('.shell-mp-open').click();
  const input = page.locator('.mp-race-ui input');
  await input.focus();
  await input.pressSequentially('PQRSP'); // two Ps + the other control-bound R
  await expect(input).toHaveValue('PQRSP');
});

test('NEONDRIFT-T71 a link with a code opens the lobby with that code', async ({ page }) => {
  await page.goto('/?race=PQRSZ&seed=123');

  const lobby = page.locator('.mp-race-ui');
  const start = page.locator('.shell-start');
  await expect(lobby).toBeVisible();
  await expect(start).toBeHidden();
  await expect(lobby.getByPlaceholder('CODE')).toHaveValue('PQRSZ');
  await expect(lobby.getByRole('status')).toHaveText('Your friend is waiting. Press JOIN to race.');
  await expect(page).toHaveURL('/?seed=123');

  await lobby.getByRole('button', { name: 'BACK' }).click();
  await expect(lobby).toHaveCount(0);
  await expect(start).toBeVisible();

  await page.reload();
  await expect(start).toBeVisible();
  await expect(lobby).toHaveCount(0);
});

for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }, { width: 740, height: 300 }]) {
  test.describe(`${viewport.width}×${viewport.height} touch`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('NEONDRIFT-T107 the 2P lobby can be read and left on a phone on its side', async ({ page }) => {
      await page.route('**/api/signal?*', (route) =>
        route.fulfill({ status: route.request().method() === 'POST' ? 200 : 404 }));
      await boot(page);
      await page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
      });

      await page.locator('.shell-mp-open').tap();
      const lobby = page.locator('.mp-race-ui');
      const heading = lobby.getByRole('heading', { name: '2-PLAYER RACE' });
      await expect(heading).toBeInViewport({ ratio: 1 });

      await lobby.getByRole('button', { name: 'HOST', exact: true }).tap();
      const code = lobby.getByText(new RegExp(`^[${NET.codeAlphabet}]{${NET.codeLength}}$`));
      const status = lobby.getByRole('status');
      await expect(status).toHaveText('Send this code to your friend. The race starts when they join.');
      await expect(heading).toBeInViewport({ ratio: 1 });
      await expect(code).toBeInViewport({ ratio: 1 });
      await expect(status).toBeInViewport({ ratio: 1 });
      await expect(lobby.getByRole('button', { name: 'SEND LINK' })).toBeInViewport({ ratio: 1 });

      const back = lobby.getByRole('button', { name: 'BACK', exact: true });
      await back.scrollIntoViewIfNeeded();
      const box = await back.boundingBox();
      if (!box) throw new Error('BACK must have a box after scrolling');
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
      await back.tap();
      await expect(lobby).toHaveCount(0);
      await expect(page.locator('.shell-start')).toBeVisible();
    });
  });
}
