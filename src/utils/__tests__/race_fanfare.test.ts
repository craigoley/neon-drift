import { expect, it } from 'vitest';
import { AUDIO, MILESTONE_FX } from '../constants';
import { raceFanfare } from '../raceFanfare';

it('NEONDRIFT-T33 a race won at the line plays the win fanfare', () => {
  expect(raceFanfare('win', false)).toBe('win');
});

it('NEONDRIFT-T33 a race lost at the line plays the falling lose tune', () => {
  expect(raceFanfare('lose', false)).toBe('lose');
  const notes = AUDIO.raceLoseHz;
  expect(notes).toHaveLength(4);
  for (let i = 1; i < notes.length; i++) {
    expect(notes[i]).toBeLessThan(notes[i - 1]);
  }
});

it('NEONDRIFT-T33 a dead heat plays the draw chime', () => {
  expect(raceFanfare('draw', false)).toBe('draw');
});

it('NEONDRIFT-T33 the race-win fanfare rises and is its own, shorter than the rank up', () => {
  const notes = AUDIO.raceWinHz;
  expect(notes).toHaveLength(5);
  for (let i = 1; i < notes.length; i++) {
    expect(notes[i]).toBeGreaterThan(notes[i - 1]);
  }
  for (const other of [AUDIO.milestoneHz, AUDIO.newBestHz, AUDIO.shieldSaveHz, AUDIO.rankUpHz, AUDIO.zenLitHz, MILESTONE_FX.bigHz, AUDIO.raceLoseHz]) {
    expect(notes[0]).not.toBe(other[0]);
  }
  expect(notes.length).toBeLessThan(AUDIO.rankUpHz.length);
});

it('NEONDRIFT-T33 a win by disconnect or an unfinished race plays no fanfare', () => {
  expect(raceFanfare('win', true)).toBeNull();
  expect(raceFanfare(null, false)).toBeNull();
});
