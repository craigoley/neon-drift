import { JUICE } from '../utils/constants';

export function fxOpacity(remaining: number, duration: number, peak: number, lessMotion: boolean): number {
  const top = lessMotion ? Math.min(peak, JUICE.lessMotionFxPeak) : peak;
  return Math.max(0, remaining / duration) * top;
}
