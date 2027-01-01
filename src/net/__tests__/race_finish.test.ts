// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { MP_RACE, UI } from '../../utils/constants';
import { RaceHud, type RaceHudOptions, type RaceView } from '../RaceHud';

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

const finishedView: RaceView = {
  ...liveView,
  localDistance: liveView.finishDistance,
  gap: 2,
  finished: true,
  result: 'win',
};

function mount(options: RaceHudOptions = { onLeave() {} }) {
  const root = document.createElement('div');
  const hud = new RaceHud(root, options);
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

function pressKey(key: string, repeat = false): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, repeat }));
}

it('NEONDRIFT-T108 Enter starts the rematch against the computer', () => {
  const onRematch = vi.fn();
  const onLeave = vi.fn();
  const { hud, card } = mount({ onLeave, onRematch });
  hud.render(liveView);
  pressKey('Enter');
  expect(onRematch).not.toHaveBeenCalled();

  hud.render(finishedView);
  pressKey('Enter', true);
  expect(onRematch).not.toHaveBeenCalled();
  expect(card.style.display).toBe('flex');

  pressKey('Enter');
  expect(onRematch).toHaveBeenCalledTimes(1);
  expect(onLeave).not.toHaveBeenCalled();
  expect(card.style.display).toBe('none');
});

it('NEONDRIFT-T108 Enter asks the friend once and never leaves while the player waits', () => {
  const onAskRematch = vi.fn();
  const onLeave = vi.fn();
  const { hud, card } = mount({ onLeave, onAskRematch });
  hud.render(finishedView);
  pressKey('Enter');
  pressKey('Enter');

  expect(onAskRematch).toHaveBeenCalledTimes(1);
  expect(onLeave).not.toHaveBeenCalled();
  expect(card.style.display).toBe('flex');
});

it('NEONDRIFT-T108 the card names the keys that work', () => {
  const hint = (card: HTMLElement) => card.querySelector('.race-keys')!.textContent;
  const withRematch = 'Enter to race again · Esc for menu';
  const withoutRematch = 'Esc for menu';

  const solo = mount();
  solo.hud.render(finishedView);
  expect(hint(solo.card)).toBe(withoutRematch);

  const computer = mount({ onLeave() {}, onRematch() {} });
  computer.hud.render(finishedView);
  expect(hint(computer.card)).toBe(withRematch);

  const friends = mount({ onLeave() {}, onAskRematch() {} });
  friends.hud.render(finishedView);
  expect(hint(friends.card)).toBe(withRematch);
  friends.card.querySelector('button')!.click();
  expect(hint(friends.card)).toBe(withoutRematch);
  friends.hud.raceAgain();
  friends.hud.render(finishedView);
  expect(hint(friends.card)).toBe(withRematch);
  friends.hud.friendLeft();
  expect(hint(friends.card)).toBe(withoutRematch);

  const disconnected = mount({ onLeave() {}, onAskRematch() {} });
  disconnected.hud.render({ ...finishedView, disconnected: true });
  expect(hint(disconnected.card)).toBe(withoutRematch);
});

it('NEONDRIFT-T108 Enter leaves when there is no rematch', () => {
  const onLeave = vi.fn();
  const solo = mount({ onLeave });
  solo.hud.render(finishedView);
  pressKey('Enter');
  expect(onLeave).toHaveBeenCalledTimes(1);
  solo.hud.remove();

  const onAskRematch = vi.fn();
  const friends = mount({ onLeave, onAskRematch });
  friends.hud.render(finishedView);
  friends.hud.friendLeft();
  pressKey('Enter');
  expect(onLeave).toHaveBeenCalledTimes(2);
  expect(onAskRematch).not.toHaveBeenCalled();
});

it('NEONDRIFT-T108 Esc still leaves the card', () => {
  const onLeave = vi.fn();
  const onRematch = vi.fn();
  const computer = mount({ onLeave, onRematch });
  computer.hud.render(finishedView);
  pressKey('Escape');
  expect(onLeave).toHaveBeenCalledTimes(1);
  expect(onRematch).not.toHaveBeenCalled();
  computer.hud.remove();

  const onAskRematch = vi.fn();
  const friends = mount({ onLeave, onAskRematch });
  friends.hud.render(finishedView);
  pressKey('Enter');
  expect(onAskRematch).toHaveBeenCalledTimes(1);
  expect(onLeave).toHaveBeenCalledTimes(1);
  pressKey('Escape');
  expect(onLeave).toHaveBeenCalledTimes(2);
  expect(onAskRematch).toHaveBeenCalledTimes(1);
});
