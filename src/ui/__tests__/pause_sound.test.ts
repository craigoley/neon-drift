// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { Shell } from '../Shell';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';

function makeShell() {
  const parent = document.createElement('div');
  const setEnabled = vi.fn();
  const setMusicEnabled = vi.fn();
  const audio = { setEnabled, setMusicEnabled } as unknown as AudioEngine;
  const onResume = vi.fn();
  const onMenu = vi.fn();
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onPlay: () => {},
    onPause: () => {},
    onResume,
    onMenu,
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
    localStorage.clear();
  });
  return { shell, parent, setEnabled, setMusicEnabled, onResume, onMenu };
}

function expectSwitch(button: HTMLButtonElement, text: string, on: boolean): void {
  expect(button.textContent).toBe(text);
  expect(button.getAttribute('aria-checked')).toBe(String(on));
  expect(button.classList.contains('shell-toggle--on')).toBe(on);
}

it('NEONDRIFT-T87 the pause screen turns the sound off and on again', () => {
  const { shell, parent, setEnabled, onResume, onMenu } = makeShell();
  shell.hide();
  shell.requestPause();
  const pause = parent.querySelector<HTMLElement>('.shell-pause')!;
  const sound = pause.querySelector<HTMLButtonElement>('.shell-pause-sound')!;
  expectSwitch(sound, 'SOUND ON', true);

  for (const on of [false, true]) {
    sound.click();
    expectSwitch(sound, on ? 'SOUND ON' : 'SOUND OFF', on);
    expect(new SettingsStore().get('soundEnabled')).toBe(on);
    expect(setEnabled).toHaveBeenLastCalledWith(on);
    expect(pause.style.display).toBe('flex');
    expect(shell.isPaused).toBe(true);
  }
  expect(setEnabled).toHaveBeenCalledTimes(2);
  expect(onResume).not.toHaveBeenCalled();
  expect(onMenu).not.toHaveBeenCalled();
});

it('NEONDRIFT-T87 the pause screen turns the music off without the sound', () => {
  const { shell, parent, setEnabled, setMusicEnabled } = makeShell();
  shell.hide();
  shell.requestPause();
  const sound = parent.querySelector<HTMLButtonElement>('.shell-pause-sound')!;
  const music = parent.querySelector<HTMLButtonElement>('.shell-pause-music')!;
  expectSwitch(music, 'MUSIC ON', true);

  music.click();
  expectSwitch(music, 'MUSIC OFF', false);
  expectSwitch(sound, 'SOUND ON', true);
  const saved = new SettingsStore();
  expect(saved.get('musicEnabled')).toBe(false);
  expect(saved.get('soundEnabled')).toBe(true);
  expect(setMusicEnabled).toHaveBeenCalledExactlyOnceWith(false);
  expect(setEnabled).not.toHaveBeenCalled();
});

it('NEONDRIFT-T87 PAUSED and SETTINGS show the same state', () => {
  new SettingsStore().set('soundEnabled', false);
  const { shell, parent } = makeShell();
  const play = parent.querySelector<HTMLButtonElement>('.shell-play')!;
  const pauseSound = parent.querySelector<HTMLButtonElement>('.shell-pause-sound')!;
  const pauseMusic = parent.querySelector<HTMLButtonElement>('.shell-pause-music')!;
  const settingsSound = parent.querySelector<HTMLButtonElement>('.shell-toggle-sound')!;
  const settingsMusic = parent.querySelector<HTMLButtonElement>('.shell-toggle-music')!;
  shell.showStart();
  play.click();
  shell.requestPause();
  expectSwitch(pauseSound, 'SOUND OFF', false);

  pauseSound.click();
  pauseMusic.click();
  parent.querySelector<HTMLButtonElement>('.shell-quit')!.click();
  parent.querySelector<HTMLButtonElement>('.shell-settings-open')!.click();
  expectSwitch(settingsSound, 'ON', true);
  expectSwitch(settingsMusic, 'OFF', false);

  settingsSound.click();
  settingsMusic.click();
  parent.querySelector<HTMLButtonElement>('.shell-settings .shell-close')!.click();
  play.click();
  shell.requestPause();
  expectSwitch(pauseSound, 'SOUND OFF', false);
  expectSwitch(pauseMusic, 'MUSIC ON', true);
});

it('NEONDRIFT-T87 the switches in SETTINGS still turn the sound and the music on and off', () => {
  const { shell, parent, setEnabled, setMusicEnabled } = makeShell();
  shell.showStart();
  parent.querySelector<HTMLButtonElement>('.shell-settings-open')!.click();
  const sound = parent.querySelector<HTMLButtonElement>('.shell-toggle-sound')!;
  const music = parent.querySelector<HTMLButtonElement>('.shell-toggle-music')!;

  for (const [on, text] of [[false, 'OFF'], [true, 'ON']] as const) {
    sound.click();
    expectSwitch(sound, text, on);
    expect(new SettingsStore().get('soundEnabled')).toBe(on);
    expect(setEnabled).toHaveBeenLastCalledWith(on);

    music.click();
    expectSwitch(music, text, on);
    expect(new SettingsStore().get('musicEnabled')).toBe(on);
    expect(setMusicEnabled).toHaveBeenLastCalledWith(on);
  }
});

it('NEONDRIFT-T115 the sound switched off in Zen is off in SETTINGS and on the pause screen', () => {
  const { shell, parent, setEnabled } = makeShell();
  const settingsSound = parent.querySelector<HTMLButtonElement>('.shell-toggle-sound')!;
  const pauseSound = parent.querySelector<HTMLButtonElement>('.shell-pause-sound')!;

  expect(shell.toggleSound()).toBe(false);
  expect(new SettingsStore().get('soundEnabled')).toBe(false);
  expect(setEnabled).toHaveBeenCalledExactlyOnceWith(false);
  expectSwitch(settingsSound, 'OFF', false);
  expectSwitch(pauseSound, 'SOUND OFF', false);

  expect(shell.toggleSound()).toBe(true);
  expect(new SettingsStore().get('soundEnabled')).toBe(true);
  expect(setEnabled.mock.calls).toEqual([[false], [true]]);
  expectSwitch(settingsSound, 'ON', true);
  expectSwitch(pauseSound, 'SOUND ON', true);
});
