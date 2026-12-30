import { RACE_START } from './constants';
import { clamp } from './math';

/** Ease the rival's rendered grid position back to its sim position. */
export function startGridShift(distance: number): number {
  const t = clamp(distance / RACE_START.gridFadeDistance, 0, 1);
  return RACE_START.gridOffset * (1 - t) ** 2 * (1 + 2 * t);
}
