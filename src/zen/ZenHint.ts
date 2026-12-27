/**
 * How long the ZEN controls hint stays on screen — PURE (no DOM, no three). It waits for a player
 * who has not driven yet, and goes for good once they have been driving long enough to have read it.
 */

import { ZEN_HINT } from '../utils/constants';

export class ZenHint {
  private driven = 0;

  /** Feed one frame. Returns true once the hint has done its job; it never comes back. */
  update(speed: number, dt: number): boolean {
    if (speed >= ZEN_HINT.drivingSpeed) this.driven += dt;
    return this.driven >= ZEN_HINT.readSeconds;
  }
}
