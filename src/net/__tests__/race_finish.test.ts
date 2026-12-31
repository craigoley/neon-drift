// @vitest-environment jsdom
import { expect, it, onTestFinished } from 'vitest';
import { MP_RACE, UI } from '../../utils/constants';
import { RaceHud, type RaceView } from '../RaceHud';

const liveView: RaceView = {
  localDistance: MP_RACE.finishDistance - 2,
  rivalDistance: MP_RACE.finishDistance - 2,
  finishDistance: MP_RACE.finishDistance,
  gap: 0,
  localLeads: true,
  finished: false,
  result: null,
  disconnected: false,
};

function mount() {
  const root = document.createElement('div');
  const hud = new RaceHud(root, { onLeave() {} });
  onTestFinished(() => hud.remove());
  const card = root.querySelector<HTMLElement>('.race-result')!;
  const readouts = ['.race-hud', '.race-progress'].map((selector) => root.querySelector<HTMLElement>(selector)!);
  return { hud, card, readouts };
}

it('NEONDRIFT-T74 the card of a finished race waits as long as WIPEOUT does', () => {
  for (const [result, localCrossed, rivalCrossed] of [
    ['win', true, false],
    ['lose', false, true],
    ['draw', true, true],
  ] as const) {
    const { hud, card, readouts } = mount();
    hud.render(liveView);
    expect(readouts.map((el) => el.style.display)).toEqual(['flex', 'block']);

    const localDistance = localCrossed ? liveView.finishDistance : liveView.localDistance;
    const rivalDistance = rivalCrossed ? liveView.finishDistance : liveView.rivalDistance;
    hud.render({
      ...liveView,
      localDistance,
      rivalDistance,
      gap: localDistance - rivalDistance,
      localLeads: localDistance >= rivalDistance,
      finished: true,
      result,
    });
    expect(card.style.display).toBe('flex');
    expect(card.style.getPropertyValue('--crash-reveal')).toBe(`${UI.crashRevealMs}ms`);
    expect(readouts.map((el) => el.style.display)).toEqual(['none', 'none']);
  }
});

it('NEONDRIFT-T74 a friend who drops out brings the card at once', () => {
  const disconnectedView: RaceView = { ...liveView, finished: true, result: 'win', disconnected: true };
  const fresh = mount();
  fresh.hud.render(disconnectedView);
  expect(fresh.card.style.display).toBe('flex');
  expect(fresh.card.style.getPropertyValue('--crash-reveal')).toBe('0ms');

  const rematch = mount();
  rematch.hud.render({ ...liveView, localDistance: liveView.finishDistance, gap: 2, finished: true, result: 'win' });
  expect(rematch.card.style.getPropertyValue('--crash-reveal')).toBe(`${UI.crashRevealMs}ms`);
  rematch.hud.raceAgain();
  rematch.hud.render(liveView);
  rematch.hud.render(disconnectedView);
  expect(rematch.card.style.display).toBe('flex');
  expect(rematch.card.style.getPropertyValue('--crash-reveal')).toBe('0ms');
});
