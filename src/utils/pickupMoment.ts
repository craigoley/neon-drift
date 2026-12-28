export type PickupMoment = 'shieldSave' | 'pickup';

export const SHIELD_SAVED_TEXT = 'SHIELD SAVED!';

export function pickupMoment(collected: boolean, shieldBlocked: boolean, rampBoosts: number): PickupMoment | null {
  if (shieldBlocked) return 'shieldSave';
  return collected || rampBoosts > 0 ? 'pickup' : null;
}
