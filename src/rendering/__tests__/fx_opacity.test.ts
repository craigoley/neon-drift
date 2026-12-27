import { expect, it } from 'vitest';
import { JUICE, SLALOM_FX } from '../../utils/constants';
import { fxOpacity } from '../fxOpacity';

const crashDuration = JUICE.freezeFrame * JUICE.crashFlashMultiplier;
const edgePeaks = [...JUICE.nearMissEdge, SLALOM_FX.gatePulseMin, SLALOM_FX.gatePulseMax, SLALOM_FX.milestonePulse];

it('NEONDRIFT-T18 with less motion no screen effect is brighter than the cap', () => {
  const cap = JUICE.lessMotionFxPeak;
  expect(fxOpacity(crashDuration, crashDuration, 1, true)).toBe(cap);
  expect(fxOpacity(JUICE.pickupFlash, JUICE.pickupFlash, 1, true)).toBe(cap);
  for (const peak of edgePeaks) {
    expect(fxOpacity(JUICE.nearMissPulse, JUICE.nearMissPulse, peak, true)).toBe(Math.min(peak, cap));
  }
});

it('NEONDRIFT-T18 with less motion a crash flash still shows', () => {
  const start = fxOpacity(crashDuration, crashDuration, 1, true);
  expect(start).toBeGreaterThan(0);
  expect(fxOpacity(crashDuration / 2, crashDuration, 1, true)).toBe(start / 2);
  expect(fxOpacity(0, crashDuration, 1, true)).toBe(0);
});

it('NEONDRIFT-T18 without the setting every effect fades as before', () => {
  for (const fraction of [1, 0.73, 0.25, 0, -0.1]) {
    for (const duration of [crashDuration, JUICE.pickupFlash]) {
      const remaining = duration * fraction;
      expect(fxOpacity(remaining, duration, 1, false)).toBe(Math.max(0, remaining / duration));
    }
    const remaining = JUICE.nearMissPulse * fraction;
    for (const peak of edgePeaks) {
      expect(fxOpacity(remaining, JUICE.nearMissPulse, peak, false)).toBe(
        Math.max(0, (remaining / JUICE.nearMissPulse) * peak),
      );
    }
  }
});
