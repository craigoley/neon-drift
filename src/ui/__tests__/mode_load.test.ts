// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { openMode, ZEN_LOAD_FAILED_TEXT } from '../modeLoad';
import { Shell } from '../Shell';

function makeShell() {
  const parent = document.createElement('div');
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
  });

  return {
    shell,
    parent,
    onPlay,
    startScreen: parent.querySelector<HTMLElement>('.shell-start')!,
    notice: parent.querySelector<HTMLElement>('.shell-start-notice')!,
    tagline: parent.querySelector<HTMLElement>('.shell-tagline')!,
  };
}

it('NEONDRIFT-T34 a mode that fails to load never starts and reports it once', async () => {
  const error = new Error('Module request failed');
  const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => logError.mockRestore());
  const start = vi.fn();
  const onFail = vi.fn();

  await openMode(() => Promise.reject(error), start, onFail);

  expect(start).not.toHaveBeenCalled();
  expect(onFail).toHaveBeenCalledTimes(1);
  expect(logError).toHaveBeenCalledExactlyOnceWith(error);
});

it('NEONDRIFT-T34 a mode that loads starts with its module and reports nothing', async () => {
  const mod = { ZenSession: class {} };
  const start = vi.fn();
  const onFail = vi.fn();

  await openMode(() => Promise.resolve(mod), start, onFail);

  expect(start).toHaveBeenCalledExactlyOnceWith(mod);
  expect(start.mock.calls[0][0]).toBe(mod);
  expect(onFail).not.toHaveBeenCalled();
});

it('NEONDRIFT-T34 the start screen shows the notice in place of the tagline', () => {
  const { shell, startScreen, notice, tagline } = makeShell();
  shell.hideForExternal();
  expect(startScreen.style.display).toBe('none');

  shell.showStart(ZEN_LOAD_FAILED_TEXT);

  expect(startScreen.style.display).toBe('flex');
  expect(notice.getAttribute('role')).toBe('alert');
  expect(notice.textContent).toBe("Zen couldn't load. Check your connection, then reload the page.");
  expect(notice.style.display).not.toBe('none');
  expect(tagline.style.display).toBe('none');
});

it('NEONDRIFT-T34 the notice leaves when the player opens a page or starts a run', () => {
  const { shell, parent, onPlay, startScreen, notice, tagline } = makeShell();
  shell.showStart(ZEN_LOAD_FAILED_TEXT);
  parent.querySelector<HTMLButtonElement>('.shell-leaderboard-open')!.click();
  expect(startScreen.style.display).toBe('none');
  expect(notice.textContent).toBe('');
  expect(notice.style.display).toBe('none');

  parent.querySelector<HTMLButtonElement>('.shell-back-leaderboard')!.click();
  expect(startScreen.style.display).toBe('flex');
  expect(notice.style.display).toBe('none');
  expect(tagline.style.display).not.toBe('none');

  shell.showStart(ZEN_LOAD_FAILED_TEXT);
  parent.querySelector<HTMLButtonElement>('.shell-play')!.click();
  expect(onPlay).toHaveBeenCalledTimes(1);
  expect(notice.textContent).toBe('');
  expect(notice.style.display).toBe('none');
});

it('NEONDRIFT-T34 an ordinary start screen shows the tagline and no notice', () => {
  const { shell, startScreen, notice, tagline } = makeShell();
  shell.showStart();

  expect(startScreen.style.display).toBe('flex');
  expect(tagline.style.display).not.toBe('none');
  expect(notice.textContent).toBe('');
  expect(notice.style.display).toBe('none');
});
