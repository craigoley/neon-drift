// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { crashLineClass } from '../crashLines';
import { Shell } from '../Shell';

const missionLine = 'MISSION COMPLETE: Collect 15 powerups';
const rankLine = 'RANK UP: Cruiser!';

function makeShell() {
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
  });
  return {
    crash: (missionLines?: string[]) => shell.showCrash(700, 700, { distance: 700, score: 700 }, 1, [], missionLines),
    parent,
  };
}

it('NEONDRIFT-T30 crashLineClass marks only a RANK UP line as a rank', () => {
  expect(crashLineClass(rankLine)).toBe('shell-crash-mission-line shell-crash-rank-line');
  for (const line of [missionLine, 'UNLOCKED: Midnight', 'RIVAL GHOST BEATEN!', 'NEW RIVAL GHOST SET', 'RANK UP:Cruiser!']) {
    expect(crashLineClass(line)).toBe('shell-crash-mission-line');
  }
});

it('NEONDRIFT-T30 a rank up on the wipeout screen is drawn as a rank line beside the mission lines', () => {
  const { crash, parent } = makeShell();
  crash([missionLine, rankLine]);

  const lines = parent.querySelectorAll('span.shell-crash-mission-line');
  expect(Array.from(lines, (line) => line.textContent)).toEqual([missionLine, rankLine]);
  const ranks = parent.querySelectorAll('.shell-crash-rank-line');
  expect(ranks).toHaveLength(1);
  expect(ranks[0].textContent).toBe(rankLine);
});

it('NEONDRIFT-T30 the rank line leaves with the wipeout it was shown on', () => {
  const { crash, parent } = makeShell();
  crash([missionLine, rankLine]);
  expect(parent.querySelector('.shell-crash-rank-line')?.textContent).toBe(rankLine);

  crash([missionLine]);
  expect(parent.querySelector('.shell-crash-rank-line')).toBeNull();
  expect(parent.querySelector('.shell-crash-mission-line')?.textContent).toBe(missionLine);

  crash();
  const missions = parent.querySelector<HTMLElement>('.shell-crash-missions');
  expect(missions?.style.display).toBe('none');
  expect(missions?.textContent).toBe('');
});
