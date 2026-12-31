import { expect, test } from '@playwright/test';
import { MP_RACE } from '../src/utils/constants';
import { boot } from './_helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('NEONDRIFT-T74 the finish is seen before the result card covers it', async ({ page }) => {
  await boot(page);

  const initial = await page.evaluate(async ({ moduleUrl, finishDistance }) => {
    const { RaceHud }: typeof import('../src/net/RaceHud') = await import(moduleUrl);
    const app = document.querySelector<HTMLElement>('#app')!;
    const hud = new RaceHud(app, {
      onLeave() {},
      onRematch: () => { app.dataset.rematch = 'started'; },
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
  }, { moduleUrl: '/src/net/RaceHud.ts', finishDistance: MP_RACE.finishDistance });

  expect(initial).toEqual({ visibility: 'hidden', hitsCard: false });
  const card = page.locator('.race-result');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'REMATCH', exact: true }).tap();
  await expect(page.locator('#app')).toHaveAttribute('data-rematch', 'started');
  await expect(card).toBeHidden();
});
