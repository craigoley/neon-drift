import { expect, it } from 'vitest';
import { AUDIO, MILESTONE_FX, MILESTONES } from '../constants';
import { isBigMilestone, milestoneText } from '../milestoneMoment';

it('NEONDRIFT-T29 the LEGEND milestone and every one after it is a big moment', () => {
  for (const id of ['m5000', 'm7500', 'm10000']) {
    const { label } = MILESTONES.find((milestone) => milestone.id === id)!;
    expect(isBigMilestone(label)).toBe(true);
  }
});

it('NEONDRIFT-T29 the big-milestone fanfare is longer than the milestone and new-best fanfares', () => {
  expect(MILESTONE_FX.bigHz.length).toBeGreaterThan(AUDIO.milestoneHz.length);
  expect(MILESTONE_FX.bigHz.length).toBeGreaterThan(AUDIO.newBestHz.length);
  expect(MILESTONE_FX.bigHz.slice(0, AUDIO.milestoneHz.length)).toEqual(AUDIO.milestoneHz);
});

it('NEONDRIFT-T29 the early milestones stay ordinary', () => {
  for (const id of ['m1000', 'm2000', 'm3000', 'm4000']) {
    const { label } = MILESTONES.find((milestone) => milestone.id === id)!;
    expect(isBigMilestone(label)).toBe(false);
  }
});

it('NEONDRIFT-T29 no milestone or an unknown label is never big', () => {
  for (const label of [null, undefined, '', 'NEW BEST!']) {
    expect(isBigMilestone(label)).toBe(false);
  }
});

it('NEONDRIFT-T60 a far milestone in the Daily is still a big moment', () => {
  const bigIds = ['m5000', 'm7500', 'm10000'];
  for (const milestone of MILESTONES) {
    const big = bigIds.includes(milestone.id);
    expect(isBigMilestone(milestoneText(milestone, false))).toBe(big);
    expect(isBigMilestone(milestoneText(milestone, true))).toBe(big);
  }
});
