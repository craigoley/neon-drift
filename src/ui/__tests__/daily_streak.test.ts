// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { DailyStore } from '../../state/DailyStore';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { Shell } from '../Shell';
import { streakLine } from '../streakLine';

const TODAY = 20261230;
const RUN = { score: 700, distance: 100 };

function makeShell() {
  const parent = document.createElement('div');
  const store = new DailyStore(null);
  let dateKey = TODAY;
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(null), new LeaderboardStore(null), audio, {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onPlay: () => {},
    onPause: () => {},
    onResume: () => {},
    onMenu: () => {},
    applyCar: () => {},
    onCarPickerEnter: () => {},
    onCarPickerCar: () => {},
    onCarPickerExit: () => {},
    daily: {
      today: () => store.today(dateKey),
      streak: () => store.streak(dateKey),
      history: () => store.history(),
    },
  });
  const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
  addListener.mockRestore();
  onTestFinished(() => {
    if (keydownListener) window.removeEventListener('keydown', keydownListener);
    document.body.classList.remove('playing');
  });

  return {
    shell,
    store,
    target: parent.querySelector<HTMLElement>('.shell-crash-target')!,
    best: parent.querySelector<HTMLElement>('.shell-crash-best')!,
    openDaily(date = TODAY) {
      dateKey = date;
      shell.showStart();
      parent.querySelector<HTMLButtonElement>('.shell-daily-open')!.click();
      expect(parent.querySelector<HTMLElement>('.shell-daily')!.style.display).toBe('flex');
      return parent.querySelector<HTMLElement>('.shell-daily-streak')!;
    },
    finishDaily(startKey = TODAY, endKey = startKey) {
      dateKey = endKey;
      const result = store.submitDaily(startKey, RUN.score, RUN.distance, 'pulse', endKey);
      shell.showCrash(RUN.score, RUN.distance, RUN, 1, [], [], null, result);
      return result;
    },
  };
}

it('NEONDRIFT-T72 the streak line says how many days and what the next one makes', () => {
  expect(streakLine(-1, false)).toBe('');
  expect(streakLine(0, false)).toBe('');
  expect(streakLine(0, true)).toBe('');
  expect(streakLine(1, false)).toBe('Play today to make it 2 days in a row');
  expect(streakLine(1, true)).toBe('Play tomorrow to make it 2 days in a row');
  expect(streakLine(3, false)).toBe('3 days in a row · play today to make it 4');
  expect(streakLine(3, true)).toBe('3 days in a row · play tomorrow to make it 4');
});

it('NEONDRIFT-T72 the Daily screen shows the streak and what today or tomorrow adds', () => {
  const { store, openDaily, finishDaily } = makeShell();
  const freshLine = openDaily();
  expect(freshLine.textContent).toBe('');
  expect(freshLine.style.display).toBe('none');

  store.submitDaily(20261228, RUN.score, RUN.distance, 'pulse');
  store.submitDaily(20261229, RUN.score, RUN.distance, 'pulse');
  const before = openDaily();
  expect(before.textContent).toBe('2 days in a row · play today to make it 3');
  expect(before.style.display).toBe('');

  finishDaily();
  const after = openDaily();
  expect(after.textContent).toBe('3 days in a row · play tomorrow to make it 4');
  expect(after.style.display).toBe('');

  const expired = openDaily(20270101);
  expect(expired.textContent).toBe('');
  expect(expired.style.display).toBe('none');
});

it('NEONDRIFT-T72 WIPEOUT after a Daily run shows the streak and what tomorrow adds', () => {
  const { finishDaily, target } = makeShell();
  expect(finishDaily().firstOfDay).toBe(true);
  expect(target.textContent).toBe('Play tomorrow to make it 2 days in a row');
  expect(target.style.display).toBe('');

  expect(finishDaily().firstOfDay).toBe(false);
  expect(target.textContent).toBe('Play tomorrow to make it 2 days in a row');
  expect(target.style.display).toBe('');
});

it('NEONDRIFT-T105 WIPEOUT after midnight says to play today', () => {
  const { finishDaily, target, best } = makeShell();
  finishDaily(TODAY, 20261231);
  expect(target.textContent).toBe('Play today to make it 2 days in a row');
  expect(target.style.display).toBe('');
  expect(best.textContent).toMatch(/^that day 700 · /);

  finishDaily(TODAY, 20270102);
  expect(target.textContent).toBe('');
  expect(target.style.display).toBe('none');

  finishDaily(20270102);
  expect(target.textContent).toBe('Play tomorrow to make it 2 days in a row');
  expect(target.style.display).toBe('');
  expect(best.textContent).toMatch(/^today 700 · /);
});

it('NEONDRIFT-T72 WIPEOUT after a Classic run shows the gap to the next rank and no streak', () => {
  const { shell, finishDaily, target } = makeShell();
  finishDaily();
  expect(target.textContent).toContain('tomorrow');

  shell.showCrash(RUN.score, RUN.distance, RUN, 1, [], [], {
    rank: 3,
    isCarBest: false,
    carId: 'pulse',
    target: { rank: 2, score: 1900, gap: 1200 },
  });
  expect(target.textContent).toBe('just 1,200 from #2');
  expect(target.style.display).toBe('');

  finishDaily();
  shell.showCrash(RUN.score, RUN.distance, RUN, 1);
  expect(target.textContent).toBe('');
  expect(target.style.display).toBe('none');
});
