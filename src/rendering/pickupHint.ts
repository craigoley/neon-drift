import { PowerupKind } from '../utils/constants';

export function pickupHint(kind: PowerupKind, slalom: boolean, touch: boolean): string | null {
  switch (kind) {
    case PowerupKind.Shield:
      return 'SHIELD · SURVIVES ONE HIT';
    case PowerupKind.SlowMo:
      return touch ? 'SLOW-MO · TAP THE BUTTON' : 'SLOW-MO · PRESS SPACE';
    case PowerupKind.ScoreBoost:
      return slalom ? null : 'SCORE ×2 · DOUBLE POINTS';
    case PowerupKind.Magnet:
      return 'MAGNET · PULLS POWERUPS';
  }
}
