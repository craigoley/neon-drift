import type { GameState } from '../game/GameState';
import type { PowerupKind } from '../utils/constants';

export interface RaceMoments {
  nearMisses: number;
  nearMissClosest: number;
  collected: PowerupKind | null;
  shieldBlocked: boolean;
  rampBoosts: number;
}

export const EMPTY_MOMENTS: Readonly<RaceMoments> = {
  nearMisses: 0,
  nearMissClosest: Infinity,
  collected: null,
  shieldBlocked: false,
  rampBoosts: 0,
};

export function addMoments(moments: RaceMoments, events: GameState['lastEvents']): void {
  moments.nearMisses += events.nearMisses;
  moments.nearMissClosest = Math.min(moments.nearMissClosest, events.nearMissClosest ?? Infinity);
  if (events.collected) moments.collected = events.collected;
  if (events.shieldBlocked) moments.shieldBlocked = true;
  moments.rampBoosts += events.rampBoosts ?? 0;
}
