import { expect, it } from 'vitest';
import { CAR_VIS, RACE_START } from '../constants';
import { startGridShift } from '../startGrid';

it("NEONDRIFT-T59 the rival starts clear of the player's car and is in its true place by the fade distance", () => {
  const { gridOffset, gridFadeDistance } = RACE_START;
  expect(startGridShift(0)).toBe(gridOffset);
  expect(startGridShift(0)).toBeGreaterThan(CAR_VIS.width);
  expect(startGridShift(gridFadeDistance / 2)).toBeGreaterThan(0);
  for (let distance = 1; distance <= gridFadeDistance; distance++) {
    expect(startGridShift(distance)).toBeLessThanOrEqual(startGridShift(distance - 1));
  }
  expect(startGridShift(gridFadeDistance)).toBe(0);
  expect(startGridShift(gridFadeDistance + 1)).toBe(0);
});
