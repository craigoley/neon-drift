// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { UI } from '../../utils/constants';
import { Shell } from '../Shell';
import { startsRun } from '../startKey';

function makeShell() {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const onPlay = vi.fn();
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onPlay,
    onPause: () => {},
    onResume: () => {},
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
    parent.remove();
  });
  return { shell, parent, onPlay };
}

function keydown(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
}

it('NEONDRIFT-T89 a shortcut or a function key starts no run', () => {
  for (const key of ['Control', 'Meta', 'Alt', 'Shift', 'Tab', 'Escape', 'F5', 'F11', 'F12', 'CapsLock', 'AudioVolumeUp']) {
    expect(startsRun(keydown({ key })), key).toBe(false);
  }

  expect(startsRun(keydown({ key: 'c', ctrlKey: true }))).toBe(false);
  expect(startsRun(keydown({ key: '4', metaKey: true }))).toBe(false);
  expect(startsRun(keydown({ key: 'Enter', altKey: true }))).toBe(false);
});

it('NEONDRIFT-T89 a letter, Space, Enter or an arrow key starts a run', () => {
  const { shell, onPlay } = makeShell();

  for (const key of ['a', 'A', ' ', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    shell.showStart();
    const event = keydown({ key, shiftKey: key === 'A' });
    expect(startsRun(event), key).toBe(true);
    document.body.dispatchEvent(event);
    expect(onPlay, key).toHaveBeenCalledTimes(1);
    onPlay.mockClear();
  }
});

it('NEONDRIFT-T89 WIPEOUT stays while a shortcut is pressed', () => {
  const { shell, parent, onPlay } = makeShell();
  const crashAt = 1500;
  const now = vi.spyOn(performance, 'now').mockReturnValue(crashAt);
  onTestFinished(() => now.mockRestore());
  shell.showCrash(700, 700, { distance: 700, score: 700 }, 1);
  now.mockReturnValue(crashAt + UI.crashRetryDelayMs);

  for (const init of [
    { key: 'Meta', metaKey: true },
    { key: 'Shift', metaKey: true, shiftKey: true },
    { key: '4', metaKey: true, shiftKey: true },
    { key: 'Control', ctrlKey: true },
    { key: 'c', ctrlKey: true },
  ]) {
    const event = keydown(init);
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented, init.key).toBe(false);
  }

  expect(onPlay).not.toHaveBeenCalled();
  expect(parent.querySelector<HTMLElement>('.shell-crash')!.style.display).not.toBe('none');
});

it('NEONDRIFT-T89 F5 on the start screen is left to the browser', () => {
  const { shell, onPlay } = makeShell();
  shell.showStart();
  const event = keydown({ key: 'F5' });
  document.body.dispatchEvent(event);

  expect(onPlay).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

it('NEONDRIFT-T89 Enter on a focused menu button starts no run', () => {
  const { shell, parent, onPlay } = makeShell();
  shell.showStart();
  const cars = parent.querySelector<HTMLButtonElement>('.shell-cars')!;
  cars.focus();
  expect(document.activeElement).toBe(cars);
  const event = keydown({ key: 'Enter' });
  cars.dispatchEvent(event);

  expect(onPlay).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});
