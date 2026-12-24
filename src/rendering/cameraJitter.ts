import { JUICE } from '../utils/constants';

/**
 * How far the camera may shake this frame, in world units: the larger of the decaying
 * shake (near misses, gates, crashes) and the rumble that builds near top speed.
 * `speedNorm` is 0..1. Players who ask their device for less motion get none. PURE.
 */
export function cameraJitter(shakeAmount: number, speedNorm: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  const rumble =
    speedNorm > JUICE.rumbleThreshold
      ? ((speedNorm - JUICE.rumbleThreshold) / (1 - JUICE.rumbleThreshold)) * JUICE.rumbleMagnitude
      : 0;
  return Math.max(shakeAmount, rumble);
}
