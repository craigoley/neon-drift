import { describe, expect, it } from 'vitest';
import { cameraJitter } from '../cameraJitter';
import { JUICE } from '../../utils/constants';

const SHAKES = [0, 0.05, 1, 5];
const SPEEDS = [0, JUICE.rumbleThreshold, (1 + JUICE.rumbleThreshold) / 2, 1];

describe('cameraJitter', () => {
  it('NEONDRIFT-T4 reduced motion gives no jitter at any shake or speed', () => {
    for (const shake of SHAKES) for (const speed of SPEEDS) expect(cameraJitter(shake, speed, true)).toBe(0);
  });

  it('NEONDRIFT-T4 without the setting the larger of shake and rumble wins', () => {
    expect(cameraJitter(0, JUICE.rumbleThreshold, false)).toBe(0);
    expect(cameraJitter(0, 1, false)).toBeCloseTo(JUICE.rumbleMagnitude, 10);
    expect(cameraJitter(0, (1 + JUICE.rumbleThreshold) / 2, false)).toBeCloseTo(JUICE.rumbleMagnitude / 2, 10);
    expect(cameraJitter(JUICE.rumbleMagnitude / 2, 1, false)).toBeCloseTo(JUICE.rumbleMagnitude, 10);
    expect(cameraJitter(JUICE.rumbleMagnitude * 3, 1, false)).toBe(JUICE.rumbleMagnitude * 3);
  });
});
