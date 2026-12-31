import { CAR_VIS, RIVAL_FADE } from './constants';
import { clamp, lerp } from './math';

/** Fade a rival based on the clearance between the two cars' hulls. */
export function rivalOpacity(dx: number, dz: number): number {
  const gap = Math.max(Math.abs(dx) - CAR_VIS.width, Math.abs(dz) - CAR_VIS.length);
  const { minOpacity, clearance } = RIVAL_FADE;
  return lerp(minOpacity, 1, clamp(gap / clearance, 0, 1));
}
