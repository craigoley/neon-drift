import { expect, it } from 'vitest';
import { bestToBeat, crossedBest } from '../newBest';

it('NEONDRIFT-T17 crossedBest fires when the score first passes a saved best', () => {
  expect(crossedBest(11999, 12000, false)).toBe(false);
  expect(crossedBest(12000, 12000, false)).toBe(false);
  expect(crossedBest(12001, 12000, false)).toBe(true);
});

it('NEONDRIFT-T17 crossedBest does not fire again once shown', () => {
  expect(crossedBest(12002, 12000, true)).toBe(false);
});

it('NEONDRIFT-T17 crossedBest stays quiet with no saved best', () => {
  expect(crossedBest(1, 0, false)).toBe(false);
});

it("NEONDRIFT-T32 a Daily run is measured against today's Daily best", () => {
  const best = bestToBeat(true, 50000, 1200);
  expect(best).toBe(1200);
  expect(crossedBest(1200, best, false)).toBe(false);
  expect(crossedBest(1201, best, false)).toBe(true);
});

it('NEONDRIFT-T32 a Classic run is still measured against the Classic best', () => {
  const best = bestToBeat(false, 50000, 1200);
  expect(best).toBe(50000);
  expect(crossedBest(1201, best, false)).toBe(false);
});

it('NEONDRIFT-T32 the first Daily run of the day shows no NEW BEST!', () => {
  expect(crossedBest(900, bestToBeat(true, 50000, 0), false)).toBe(false);
});
