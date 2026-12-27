// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { MissionStore } from '../../state/MissionStore';
import { missionProgress } from '../../state/Missions';
import { SettingsStore } from '../../state/Settings';
import { missionCount, Shell } from '../Shell';

it('NEONDRIFT-T16 the distance mission reads the miles or feet left', () => {
  const view = { label: 'Drive 1.9 mi in one run', have: 2500, need: 3000, done: false, distance: true };
  expect(missionCount(view)).toBe('0.3 mi to go');
  expect(missionCount({ ...view, have: 2850 })).toBe('492 ft to go');
  expect(missionCount({ ...view, have: 2999.9 })).toBe('3 ft to go');
  expect(missionCount({ ...view, have: 3000, done: true })).toBe('1.9 mi');
});

it('NEONDRIFT-T16 a score mission count shows whole numbers', () => {
  const view = { label: 'Score 6,000 in one run', have: 4523.9, need: 6000, done: false, distance: false };
  expect(missionCount(view)).toBe('4,523/6,000');
});

it('NEONDRIFT-T16 missionProgress marks the distance mission', () => {
  const missions = new MissionStore(null);
  const run = {
    nearMisses: 60, powerups: 40, shields: 5, slowMosDeployed: 5,
    distance: 2400, score: 6000, reachedMidnight: false,
  };
  const active = () => {
    const state = missions.state();
    return state.active.map((mission) => missionProgress(mission, state.stats));
  };

  expect(active().every((view) => view.distance === false)).toBe(true);
  // Clear the starting missions, then the score and slow-mo goals, then the next two counts.
  for (let i = 0; i < 3; i++) missions.commitRun(run);
  expect(missions.state().active.some((mission) => mission.defId === 'rd3k')).toBe(true);
  missions.commitRun({ ...run, slowMosDeployed: 0, distance: 2850 });
  expect(active()).toContainEqual({
    label: 'Drive 1.9 mi in one run', have: 2850, need: 3000, done: false, distance: true,
  });
  expect(missionProgress({ defId: 'unknown', baseline: 0, best: 0 }, missions.state().stats).distance).toBe(false);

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
    missions: {
      active,
      rank: () => ({ name: 'Cruiser', completed: 7, nextName: null, toNext: 0, nextUnlock: null }),
      startBiomes: () => [],
      selectStartBiome: () => {},
    },
  });
  parent.querySelector<HTMLButtonElement>('.shell-missions-open')!.click();
  const counts = [...parent.querySelectorAll('.shell-mission-count')].map((count) => count.textContent);
  expect(counts).toContain('492 ft to go');

  shell.showCrash(run.score, 2850, { score: run.score, distance: 2850 }, 1);
  expect(parent.querySelector('.shell-crash-next')?.textContent).toBe('NEXT: Drive 1.9 mi in one run · 492 ft to go');
  expect(missions.commitRun({ ...run, distance: 3000 }).completedMissions).toContain('Drive 1.9 mi in one run');
});

it('NEONDRIFT-T16 a count mission still reads have over need', () => {
  const view = { label: 'Thread 25 near-misses', have: 0, need: 25, done: false };
  expect(missionCount(view)).toBe('0/25');
  expect(missionCount({ ...view, have: 18 })).toBe('18/25');
});
