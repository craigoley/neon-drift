import { expect, it } from 'vitest';
import { AUDIO, MILESTONE_FX } from '../constants';
import { wipeoutFanfare } from '../wipeoutFanfare';

it('NEONDRIFT-T31 a rank up at the wipeout plays the rank-up fanfare, even beside missions and unlocks', () => {
  expect(wipeoutFanfare(1, 1)).toBe('rankUp');
  expect(wipeoutFanfare(2, 4)).toBe('rankUp');
});

it('NEONDRIFT-T31 the rank-up fanfare is the longest fanfare and starts on its own note', () => {
  for (const notes of [AUDIO.milestoneHz, AUDIO.newBestHz, AUDIO.shieldSaveHz, MILESTONE_FX.bigHz]) {
    expect(AUDIO.rankUpHz.length).toBeGreaterThan(notes.length);
    expect(AUDIO.rankUpHz[0]).toBeLessThan(notes[0]);
  }
  expect(AUDIO.rankUpHz.length).toBeGreaterThan(AUDIO.zenLitHz.length);
  expect(AUDIO.rankUpHz[0]).not.toBe(AUDIO.zenLitHz[0]);
});

it('NEONDRIFT-T31 a wipeout with nothing earned plays no fanfare', () => {
  expect(wipeoutFanfare(0, 0)).toBeNull();
});

it('NEONDRIFT-T31 a mission or unlock with no rank up still plays the milestone chime', () => {
  expect(wipeoutFanfare(0, 1)).toBe('celebrate');
  expect(wipeoutFanfare(0, 3)).toBe('celebrate');
});
