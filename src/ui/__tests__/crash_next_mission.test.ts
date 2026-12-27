// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { nearestMission, Shell, type MissionView } from '../Shell';

function makeShell(active?: () => MissionView[]) {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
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
    missions: active && {
      active,
      rank: () => ({ name: 'Cruiser', completed: 3, nextName: null, toNext: 0, nextUnlock: null }),
      startBiomes: () => [],
      selectStartBiome: () => {},
    },
  });
  return {
    crash: () => shell.showCrash(700, 700, { distance: 700, score: 700 }, 1),
    nextLine: () => parent.querySelector<HTMLElement>('.shell-crash-next'),
  };
}

it('NEONDRIFT-T14 the wipeout screen names the closest mission and how much is left', () => {
  const { crash, nextLine } = makeShell(() => [
    { label: 'Score 6,000 in one run', have: 3600, need: 6000, done: false },
    { label: 'Drive 3,000m in one run', have: 1899.8, need: 3000, done: false },
  ]);

  crash();

  expect(nextLine()?.textContent).toBe('NEXT: Drive 3,000m in one run · 1,101 to go');
  expect(nextLine()?.style.display).toBe('');
});

it('NEONDRIFT-T14 nearestMission picks the largest share done and skips finished ones', () => {
  const closest = { label: 'Collect 5 shields', have: 4, need: 5, done: false };
  const tied = { label: 'Collect 15 powerups', have: 12, need: 15, done: false };
  const finished = { label: 'Deploy 5 slow-mos', have: 5, need: 5, done: true };
  const moreDoneInRawUnits = { label: 'Thread 25 near-misses', have: 19, need: 25, done: false };
  const unstarted = { ...closest, have: 0 };

  expect(nearestMission([finished, moreDoneInRawUnits, closest, tied])).toBe(closest);
  expect(nearestMission([finished, unstarted])).toBeNull();
  expect(nearestMission([])).toBeNull();
});

it('NEONDRIFT-T14 no next line when no mission has begun', () => {
  const mission = { label: 'Thread 25 near-misses', have: 18, need: 25, done: false };
  const { crash, nextLine } = makeShell(() => [mission]);
  crash();
  expect(nextLine()?.textContent).toBe('NEXT: Thread 25 near-misses · 7 to go');

  mission.have = 0;
  crash();
  expect(nextLine()?.textContent).toBe('');
  expect(nextLine()?.style.display).toBe('none');

  const withoutMissions = makeShell();
  withoutMissions.crash();
  expect(withoutMissions.nextLine()?.textContent).toBe('');
  expect(withoutMissions.nextLine()?.style.display).toBe('none');
});
