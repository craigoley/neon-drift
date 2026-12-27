import { expect, it } from 'vitest';
import { crossedBest } from '../newBest';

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
