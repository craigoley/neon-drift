// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { Shell } from '../Shell';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';
import { UI } from '../../utils/constants';

function makePausedShell(raceGoesOn?: () => boolean) {
  vi.useFakeTimers();
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const onResume = vi.fn();
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(null), new LeaderboardStore(null), audio, {
    isTouch: true,
    shareUrl: 'https://neon.example/',
    raceGoesOn,
    onPlay: () => {},
    onPause: () => {},
    onResume,
    onMenu: () => {},
    applyCar: () => {},
    onCarPickerEnter: () => {},
    onCarPickerCar: () => {},
    onCarPickerExit: () => {},
  });
  const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
  addListener.mockRestore();
  onTestFinished(() => {
    if (keydownListener) window.removeEventListener('keydown', keydownListener);
    document.body.classList.remove('playing');
    vi.clearAllTimers();
    vi.useRealTimers();
  });
  shell.hide();
  shell.requestPause();
  const count = parent.querySelector<HTMLElement>('.shell-resume-count')!;
  const resume = () => parent.querySelector<HTMLButtonElement>('.shell-resume')!.click();
  return { shell, count, resume, onResume };
}

const countDuration = UI.resumeCountFrom * UI.resumeCountStepMs;

it('NEONDRIFT-T56 RESUME counts down and only then goes on', () => {
  const { shell, count, resume, onResume } = makePausedShell();
  expect(count.hidden).toBe(true);
  onResume.mockImplementation(() => expect(count.hidden).toBe(true));

  resume();
  expect(shell.isPaused).toBe(false);
  expect(count.getAttribute('role')).toBe('status');
  for (const number of ['3', '2', '1']) {
    expect(count.hidden).toBe(false);
    expect(count.textContent).toBe(number);
    vi.advanceTimersByTime(UI.resumeCountStepMs - 1);
    expect(count.textContent).toBe(number);
    expect(onResume).not.toHaveBeenCalled();
    expect(document.body.classList.contains('playing')).toBe(false);
    vi.advanceTimersByTime(1);
  }

  expect(onResume).toHaveBeenCalledOnce();
  expect(count.hidden).toBe(true);
  expect(document.body.classList.contains('playing')).toBe(true);
  vi.advanceTimersByTime(countDuration);
  expect(onResume).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T56 a pause during the count opens PAUSED again and the run stays still', () => {
  const { shell, count, resume, onResume } = makePausedShell();
  const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  resume();
  vi.advanceTimersByTime(UI.resumeCountStepMs);
  shell.requestPause(); // Also the entry point for visibility and picture loss.
  expect(shell.isPaused).toBe(true);
  expect(count.hidden).toBe(true);
  vi.advanceTimersByTime(countDuration);
  expect(onResume).not.toHaveBeenCalled();

  resume();
  expect(count.hidden).toBe(false);
  expect(count.textContent).toBe('3');
  vi.advanceTimersByTime(UI.resumeCountStepMs);
  escape();
  expect(shell.isPaused).toBe(true);
  expect(count.hidden).toBe(true);
  vi.advanceTimersByTime(countDuration);
  expect(onResume).not.toHaveBeenCalled();
  expect(document.body.classList.contains('playing')).toBe(false);
});

it('opening the start screen cancels a pending resume', () => {
  const { shell, count, resume, onResume } = makePausedShell();
  resume();
  shell.showStart();
  expect(count.hidden).toBe(true);
  vi.advanceTimersByTime(countDuration);
  expect(onResume).not.toHaveBeenCalled();
});

it('NEONDRIFT-T56 a 2P race goes on at once', () => {
  const { shell, count, resume, onResume } = makePausedShell(() => true);
  resume();
  expect(onResume).toHaveBeenCalledOnce();
  expect(shell.isPaused).toBe(false);
  expect(count.hidden).toBe(true);
  expect(document.body.classList.contains('playing')).toBe(true);
});
