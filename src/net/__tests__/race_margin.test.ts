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

function mount(winSubtitle?: RaceHudOptions['winSubtitle'], countWins?: boolean) {
  const root = document.createElement('div');
  const hud = new RaceHud(root, { onLeave() {}, winSubtitle, countWins });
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

const drawView: RaceView = { ...finishView(0, 'win'), result: 'draw' };
const stoppedView: RaceView = { ...liveView, finished: true, voided: true };
const droppedView: RaceView = { ...liveView, finished: true, result: 'win', disconnected: true };

function race(hud: RaceHud, v: RaceView) {
  hud.render(liveView);
  hud.render(v);
}

it('NEONDRIFT-T129 from the second race on the card counts the wins of both', () => {
  const { hud, subtitle } = mount(undefined, true);
  hud.render(finishView(73.152, 'win'));
  expect(subtitle.textContent).toBe('you won by 240 ft');

  hud.raceAgain();
  const secondWin = finishView(73.152, 'win');
  race(hud, secondWin);
  hud.render(secondWin);
  expect(subtitle.textContent).toBe('you won by 240 ft · You 2 : 0 Friend');
  const tally = subtitle.querySelectorAll('.race-tally');
  expect(tally).toHaveLength(1);
  expect(tally[0].textContent).toBe('You 2 : 0 Friend');

  hud.raceAgain();
  race(hud, finishView(-500, 'lose'));
  expect(subtitle.textContent).toBe('the rival won by 0.3 mi · You 2 : 1 Friend');
  expect(subtitle.querySelectorAll('.race-tally')).toHaveLength(1);

  hud.raceAgain();
  race(hud, drawView);
  expect(subtitle.textContent).toBe('a dead heat · You 2 : 1 Friend');
  expect(subtitle.querySelectorAll('.race-tally')).toHaveLength(1);
});

it('NEONDRIFT-T129 a stopped race and a friend who drops out count for nobody', () => {
  const stopped = mount(undefined, true);
  const stoppedText = 'Your two phones no longer showed the same race. Try REMATCH. If it stops again, reload the game on both.';
  stopped.hud.render(stoppedView);
  expect(stopped.subtitle.textContent).toBe(stoppedText);

  stopped.hud.raceAgain();
  race(stopped.hud, finishView(73.152, 'win'));
  expect(stopped.subtitle.textContent).toBe('you won by 240 ft · You 1 : 0 Friend');

  stopped.hud.raceAgain();
  race(stopped.hud, stoppedView);
  expect(stopped.subtitle.textContent).toBe(stoppedText);

  stopped.hud.raceAgain();
  race(stopped.hud, finishView(-500, 'lose'));
  expect(stopped.subtitle.textContent).toBe('the rival won by 0.3 mi · You 1 : 1 Friend');

  const dropped = mount(undefined, true);
  dropped.hud.render(finishView(73.152, 'win'));
  dropped.hud.raceAgain();
  race(dropped.hud, droppedView);
  expect(dropped.subtitle.textContent).toBe('opponent disconnected — win by default');
  expect(dropped.subtitle.querySelector('.race-tally')).toBeNull();
});

it('NEONDRIFT-T129 the first race and a race against the computer show no count', () => {
  const first = mount(undefined, true);
  first.hud.render(finishView(73.152, 'win'));
  expect(first.subtitle.textContent).toBe('you won by 240 ft');
  expect(first.subtitle.querySelector('.race-tally')).toBeNull();

  const bot = mount(() => 'you beat the HARD bot');
  bot.hud.render(finishView(73.152, 'win'));
  expect(bot.subtitle.textContent).toBe('you beat the HARD bot by 240 ft');
  bot.hud.raceAgain();
  race(bot.hud, finishView(-500, 'lose'));
  expect(bot.subtitle.textContent).toBe('the rival won by 0.3 mi');
  expect(bot.subtitle.querySelector('.race-tally')).toBeNull();
});
