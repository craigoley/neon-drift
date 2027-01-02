import { PowerupKind } from './constants';

export type PickupMoment = 'shieldSave' | 'boost' | 'pickup';

export const SHIELD_SAVED_TEXT = 'SHIELD SAVED!';

export function boostCount(rampBoosts: number, collected: PowerupKind | null, inRace: boolean): number {
  return rampBoosts + (inRace && collected === PowerupKind.ScoreBoost ? 1 : 0);
}

export function pickupMoment(collected: boolean, shieldBlocked: boolean, boosts: number): PickupMoment | null {
  if (shieldBlocked) return 'shieldSave';
  if (boosts > 0) return 'boost';
  return collected ? 'pickup' : null;
}
