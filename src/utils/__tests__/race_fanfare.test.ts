import { expect, it } from 'vitest';
import { AUDIO } from '../constants';
import { raceFanfare } from '../raceFanfare';

it('NEONDRIFT-T33 a race won at the line plays the win fanfare', () => {
  expect(raceFanfare('win', false)).toBe('win');
});

it('NEONDRIFT-T33 a race lost at the line plays the falling lose tune', () => {
  expect(raceFanfare('lose', false)).toBe('lose');
  const notes = AUDIO.raceLoseHz;
  notes.slice(1).forEach((note, index) => {
    expect(note).toBeLessThan(notes[index]);
  });
});

it('NEONDRIFT-T33 a dead heat plays the draw chime', () => {
  expect(raceFanfare('draw', false)).toBe('draw');
});

it('NEONDRIFT-T33 the race-win fanfare rises and is its own, shorter than the rank up', () => {
  const notes = AUDIO.raceWinHz;
  notes.slice(1).forEach((note, index) => {
    expect(note).toBeGreaterThan(notes[index]);
  });
  for (const fanfare of [AUDIO.milestoneHz, AUDIO.newBestHz, AUDIO.shieldSaveHz, AUDIO.rankUpHz]) {
    expect(notes[0]).not.toBe(fanfare[0]);
  }
  expect(notes.length).toBeLessThan(AUDIO.rankUpHz.length);
});

it('NEONDRIFT-T33 a win by disconnect or an unfinished race plays no fanfare', () => {
  expect(raceFanfare('win', true)).toBeNull();
  expect(raceFanfare(null, false)).toBeNull();
});
