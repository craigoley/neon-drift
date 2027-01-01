import { CAR_HOP, RAMP } from '../utils/constants';

export function hopProgress(boostTimer: number, lessMotion: boolean): number {
  if (lessMotion || boostTimer <= 0) return 0;
  const progress = (RAMP.boostDuration - boostTimer) / CAR_HOP.seconds;
  return progress < 1 ? progress : 0;
}

export function hopHeight(progress: number): number {
  return CAR_HOP.height * Math.sin(Math.PI * progress);
}

export function hopPitch(progress: number): number {
  return CAR_HOP.pitch * Math.sin(2 * Math.PI * progress);
}
