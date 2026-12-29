// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { Shell } from '../Shell';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';

function makeShell() {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const onPause = vi.fn();
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onPlay: () => {},
    onPause,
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
  });
  const pauseScreen = parent.querySelector<HTMLElement>('.shell-pause')!;
  return { shell, pauseScreen, onPause };
}

it('NEONDRIFT-T36 the pause screen does not open over Zen, the race picker or the 2P lobby', () => {
  const { shell, pauseScreen, onPause } = makeShell();
  shell.hideForExternal();
  shell.requestPause();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));

  expect(onPause).not.toHaveBeenCalled();
  expect(pauseScreen.style.display).toBe('none');
  expect(shell.isPaused).toBe(false);
});

it('NEONDRIFT-T36 a race that starts from the picker or the lobby can still be paused', () => {
  const { shell, pauseScreen, onPause } = makeShell();
  shell.hideForExternal();
  shell.hide();
  shell.requestPause();

  expect(onPause).toHaveBeenCalledOnce();
  expect(pauseScreen.style.display).toBe('flex');
});

it('NEONDRIFT-T36 the shell says it is paused only while the pause screen shows', () => {
  const { shell, pauseScreen } = makeShell();
  shell.hide();
  expect(shell.isPaused).toBe(false);

  shell.requestPause();
  expect(shell.isPaused).toBe(true);
  pauseScreen.querySelector<HTMLButtonElement>('.shell-resume')!.click();
  expect(shell.isPaused).toBe(false);

  shell.requestPause();
  expect(shell.isPaused).toBe(true);
  pauseScreen.querySelector<HTMLButtonElement>('.shell-quit')!.click();
  expect(shell.isPaused).toBe(false);
});
