// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Shell } from '../Shell';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';

function makeShell(isTouch: boolean, raceGoesOn?: () => boolean) {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const shell = new Shell(parent, new SettingsStore(null), new LeaderboardStore(null), audio, {
    isTouch,
    shareUrl: 'https://neon.example/',
    ...(raceGoesOn ? { raceGoesOn } : {}),
    onPlay: () => {},
    onPause: () => {},
    onResume: () => {},
    onMenu: () => {},
    applyCar: () => {},
    onCarPickerEnter: () => {},
    onCarPickerCar: () => {},
    onCarPickerExit: () => {},
  });
  const pauseScreen = parent.querySelector<HTMLElement>('.shell-pause')!;
  return { shell, pauseScreen };
}

it('NEONDRIFT-T37 the pause screen in a 2P race says RACE STILL ON and names the control the player has', () => {
  for (const [isTouch, hint] of [
    [true, 'Your rival is still driving · tap RESUME to drive'],
    [false, 'Your rival is still driving · Esc / P to drive'],
  ] as const) {
    const { shell, pauseScreen } = makeShell(isTouch, () => true);
    shell.hide();
    shell.requestPause();

    expect(pauseScreen.style.display).toBe('flex');
    expect(pauseScreen.querySelector('.shell-subtitle')?.textContent).toBe('RACE STILL ON');
    expect(pauseScreen.querySelector('.shell-hint')?.textContent).toBe(hint);
    expect(pauseScreen.querySelector('button.shell-resume')?.textContent).toBe('RESUME');
    expect(pauseScreen.querySelector('button.shell-quit')?.textContent).toBe('QUIT TO MENU');
  }
});

it('NEONDRIFT-T37 a solo run after a 2P race reads PAUSED again', () => {
  let liveRace = true;
  const { shell, pauseScreen } = makeShell(false, () => liveRace);
  shell.hide();
  shell.requestPause();
  expect(pauseScreen.querySelector('.shell-subtitle')?.textContent).toBe('RACE STILL ON');

  pauseScreen.querySelector<HTMLButtonElement>('.shell-resume')!.click();
  expect(pauseScreen.style.display).toBe('none');
  liveRace = false;
  shell.requestPause();

  expect(pauseScreen.style.display).toBe('flex');
  expect(pauseScreen.querySelector('.shell-subtitle')?.textContent).toBe('PAUSED');
  expect(pauseScreen.querySelector('.shell-hint')?.textContent).toBe('Esc / P to resume');
});

it('NEONDRIFT-T37 a pause with no live race reads as before', () => {
  for (const [isTouch, hint] of [
    [true, 'tap RESUME to continue'],
    [false, 'Esc / P to resume'],
  ] as const) {
    const { shell, pauseScreen } = makeShell(isTouch);
    shell.hide();
    shell.requestPause();

    expect(pauseScreen.style.display).toBe('flex');
    expect(pauseScreen.querySelector('.shell-subtitle')?.textContent).toBe('PAUSED');
    expect(pauseScreen.querySelector('.shell-hint')?.textContent).toBe(hint);
  }
});
