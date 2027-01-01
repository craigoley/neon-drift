// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { DailyStore } from '../../state/DailyStore';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { LEADERBOARD_STORAGE_KEY, STORAGE_KEY } from '../../utils/constants';
import { Shell, type ShellOptions } from '../Shell';

function makeShell(leaderboard: LeaderboardStore, daily?: ShellOptions['daily']): HTMLElement {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(null), leaderboard, audio, {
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
    daily,
  });
  const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
  addListener.mockRestore();
  onTestFinished(() => {
    if (keydownListener) window.removeEventListener('keydown', keydownListener);
    document.body.classList.remove('playing');
  });
  shell.showStart();
  return parent;
}

function useLosAngelesTime(): void {
  vi.stubEnv('TZ', 'America/Los_Angeles');
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
}

it('NEONDRIFT-T119 SCORES lists an evening run under the day it was driven', () => {
  useLosAngelesTime();
  const date = new Date('2027-01-01T04:00:00Z');
  expect(date.getDate()).not.toBe(date.getUTCDate());

  const ms = date.getTime();
  const leaderboard = new LeaderboardStore(null, () => ms);
  leaderboard.submit({ score: 700, distance: 100, carId: 'pulse' });
  const parent = makeShell(leaderboard);
  parent.querySelector<HTMLButtonElement>('.shell-leaderboard-open')!.click();

  expect(parent.querySelector('.shell-lb-list .shell-lb-date')?.textContent).toBe('2026-12-31');
  expect(parent.querySelector('.shell-lb-cars .shell-lb-date')?.textContent).toBe('2026-12-31');
});

it('NEONDRIFT-T119 a run from before dates were saved still shows a dash', () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ score: 700, distance: 100 }));
  onTestFinished(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LEADERBOARD_STORAGE_KEY);
  });
  const leaderboard = new LeaderboardStore(window.localStorage);
  const parent = makeShell(leaderboard);
  parent.querySelector<HTMLButtonElement>('.shell-leaderboard-open')!.click();

  expect(parent.querySelector('.shell-lb-list .shell-lb-date')?.textContent).toBe('—');
});

it('NEONDRIFT-T119 the Daily history still shows the day of its road', () => {
  useLosAngelesTime();
  const daily = new DailyStore(null);
  const today = 20270101;
  daily.submitDaily(20261231, 700, 100, 'pulse', today);
  const parent = makeShell(new LeaderboardStore(null), {
    today: () => daily.today(today),
    history: () => daily.history(),
  });
  parent.querySelector<HTMLButtonElement>('.shell-daily-open')!.click();

  expect(parent.querySelector('.shell-daily-history .shell-lb-date')?.textContent).toBe('2026-12-31');
});
