// @vitest-environment jsdom
import { expect, it, onTestFinished } from 'vitest';
import { MP_RACE } from '../../utils/constants';
import { RaceHud, type RaceHudOptions, type RaceView } from '../RaceHud';
import { finishMargin } from '../raceLogic';

const liveView: RaceView = {
  localDistance: MP_RACE.finishDistance - 1000,
  rivalDistance: MP_RACE.finishDistance - 1000,
  finishDistance: MP_RACE.finishDistance,
  gap: 0,
  localLeads: true,
  finished: false,
  result: null,
  disconnected: false,
};

function finishView(gap: number, result: 'win' | 'lose'): RaceView {
  return {
    ...liveView,
    localDistance: liveView.finishDistance + Math.min(0, gap),
    rivalDistance: liveView.finishDistance - Math.max(0, gap),
    gap,
    localLeads: gap >= 0,
    finished: true,
    result,
  };
}

function mount(winSubtitle?: RaceHudOptions['winSubtitle']) {
  const root = document.createElement('div');
  const hud = new RaceHud(root, { onLeave() {}, winSubtitle });
  onTestFinished(() => hud.remove());
  const card = root.querySelector<HTMLElement>('.race-result')!;
  const subtitle = card.querySelector('p')!;
  return { hud, card, subtitle };
}

it('NEONDRIFT-T92 the margin reads in feet, in miles and as less than a foot', () => {
  for (const [gap, expected] of [
    [73.152, '240 ft'],
    [500, '0.3 mi'],
    [0, 'less than a foot'],
    [0.2, 'less than a foot'],
  ] as const) {
    expect(finishMargin(gap)).toBe(expected);
    expect(finishMargin(-gap)).toBe(expected);
  }
});

it('NEONDRIFT-T92 a win says by how much, against the computer and against a friend', () => {
  const bot = mount(() => 'you beat the HARD bot');
  const friend = mount();
  const win = finishView(73.152, 'win');
  bot.hud.render(win);
  friend.hud.render(win);
  expect(bot.subtitle.textContent).toBe('you beat the HARD bot by 240 ft');
  expect(friend.subtitle.textContent).toBe('you won by 240 ft');
});

it('NEONDRIFT-T92 a loss says how far ahead the rival was', () => {
  const { hud, subtitle } = mount();
  hud.render(finishView(-73.152, 'lose'));
  expect(subtitle.textContent).toBe('the rival won by 240 ft');
});

it('NEONDRIFT-T92 a rematch shows its own margin', () => {
  const { hud, card, subtitle } = mount();
  hud.render(finishView(73.152, 'win'));
  expect(subtitle.textContent).toBe('you won by 240 ft');

  hud.raceAgain();
  hud.render(liveView);
  expect(card.style.display).toBe('none');

  hud.render(finishView(-500, 'lose'));
  expect(card.style.display).toBe('flex');
  expect(subtitle.textContent).toBe('the rival won by 0.3 mi');
});

it('NEONDRIFT-T92 a friend who drops out gives a win with no margin', () => {
  const { hud, subtitle } = mount();
  hud.render({
    ...liveView,
    rivalDistance: liveView.localDistance - 500,
    gap: 500,
    finished: true,
    result: 'win',
    disconnected: true,
  });
  expect(subtitle.textContent).toBe('opponent disconnected — win by default');
});
