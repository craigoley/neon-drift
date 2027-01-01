import { expect, test, type Page } from '@playwright/test';
import { MP_RACE } from '../src/utils/constants';

async function mountResultCard(page: Page, offerNextLevel = false) {
  // The result card owns the keyboard during a race, with the start screen closed.
  await page.route('**/race-finish-fixture', (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/src/style.css?direct"><div id="app"></div>`,
  }));
  await page.goto('/race-finish-fixture');

  return page.evaluate(async ({ moduleUrl, finishDistance, offerNextLevel }) => {
    const { RaceHud }: typeof import('../src/net/RaceHud') = await import(moduleUrl);
    const app = document.querySelector<HTMLElement>('#app')!;
    const hud = new RaceHud(app, {
      onLeave() {},
      onRematch: () => { app.dataset.rematch = 'started'; },
      nextLevel: offerNextLevel ? () => ({
        label: 'RACE MEDIUM',
        start: () => { app.dataset.next = 'started'; },
      }) : undefined,
    });
    const gap = 5;
    hud.render({
      localDistance: finishDistance,
      rivalDistance: finishDistance - gap,
      finishDistance,
      gap,
      localLeads: true,
      finished: true,
      result: 'win',
      disconnected: false,
    });

    const card = app.querySelector<HTMLElement>('.race-result')!;
    const rematch = Array.from(card.querySelectorAll('button')).find((button) => button.textContent === 'REMATCH')!;
    const rect = rematch.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { visibility: getComputedStyle(card).visibility, hitsCard: hit ? card.contains(hit) : null };
  }, { moduleUrl: '/src/net/RaceHud.ts', finishDistance: MP_RACE.finishDistance, offerNextLevel });
}

test.describe('Phone result card', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('NEONDRIFT-T74 the finish is seen before the result card covers it', async ({ page }) => {
    const initial = await mountResultCard(page);

    expect(initial).toEqual({ visibility: 'hidden', hitsCard: false });
    const card = page.locator('.race-result');
    await expect(card).toBeVisible();
    await expect(card.locator('.race-keys')).toHaveCSS('display', 'none');
    await card.getByRole('button', { name: 'REMATCH', exact: true }).tap();
    await expect(page.locator('#app')).toHaveAttribute('data-rematch', 'started');
    await expect(card).toBeHidden();
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 667, height: 375 }]) {
    test(`NEONDRIFT-T112 the next level fits the card on a phone (${viewport.width}×${viewport.height})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await mountResultCard(page, true);

      const card = page.locator('.race-result');
      await expect(card.getByRole('heading', { name: 'YOU WIN' })).toBeInViewport({ ratio: 1 });
      const next = card.getByRole('button', { name: 'RACE MEDIUM', exact: true });
      const buttons = [
        next,
        card.getByRole('button', { name: 'REMATCH', exact: true }),
        card.getByRole('button', { name: 'MENU', exact: true }),
      ];
      for (const button of buttons) await expect(button).toBeInViewport({ ratio: 1 });

      const boxes = await Promise.all(buttons.map(async (button) => (await button.boundingBox())!));
      for (const [index, first] of boxes.entries()) {
        for (const second of boxes.slice(index + 1)) {
          const overlaps = first.x < second.x + second.width && second.x < first.x + first.width
            && first.y < second.y + second.height && second.y < first.y + first.height;
          expect(overlaps).toBe(false);
        }
      }

      await next.tap();
      await expect(page.locator('#app')).toHaveAttribute('data-next', 'started');
      await expect(card).toBeHidden();
    });
  }
});

test.describe('Desktop result card', () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });

  test('NEONDRIFT-T108 a computer reads the keys of the result card', async ({ page }) => {
    await mountResultCard(page);

    const card = page.locator('.race-result');
    const hint = card.locator('.race-keys');
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText('Enter to race again · Esc for menu');
    await page.keyboard.press('Enter');
    await expect(page.locator('#app')).toHaveAttribute('data-rematch', 'started');
    await expect(card).toBeHidden();
  });
});
