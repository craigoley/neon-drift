import type { PowerupEffects } from '../game/Powerups';

export type SlowMoState = 'empty' | 'ready' | 'running';

export function slowMoState(effects: PowerupEffects): SlowMoState {
  if (effects.slowMoTimer > 0) return 'running';
  return effects.slowMoCharges > 0 ? 'ready' : 'empty';
}

export function slowMoStarted(timerBefore: number, timerNow: number): boolean {
  return timerNow > timerBefore;
}
