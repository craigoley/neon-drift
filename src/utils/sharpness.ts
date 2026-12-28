/**
 * Decides how sharp to draw the 3D picture, from how long frames take. PURE: no DOM, no
 * three. When frames run slow it asks for fewer pixels, one step at a time. If even the
 * last step brings nothing (a slow processor, or a phone that caps the frame rate to save
 * power), it goes back to full sharpness and leaves it there.
 */

import { SHARPNESS } from './constants';

export class Sharpness {
  private step = 0;
  private settled = false;
  /** Average frame time at full sharpness, when that turned out too slow. */
  private before = 0;

  private count = 0;
  private slow = 0;
  private sum = 0;
  private skip = 0;

  /** Pixels per side, as a share of full sharpness. */
  get scale(): number {
    return SHARPNESS.steps[this.step];
  }

  /** Start measuring afresh, for example when a run starts or resumes. */
  restart(): void {
    this.count = this.slow = this.sum = 0;
    this.skip = SHARPNESS.settleMs;
  }

  /** Take one frame's duration (ms) during a run. True when `scale` has just changed. */
  push(ms: number): boolean {
    if (this.settled || ms > SHARPNESS.stallMs) return false;
    if (this.skip > 0) {
      this.skip -= ms;
      return false;
    }
    this.count++;
    this.sum += ms;
    if (ms > SHARPNESS.slowMs) this.slow++;
    if (this.sum < SHARPNESS.windowMs || this.count < SHARPNESS.minFrames) return false;

    const average = this.sum / this.count;
    const isSlow = this.slow / this.count > SHARPNESS.slowShare;
    this.restart();
    if (!isSlow) return false;

    if (this.step === 0) this.before = average;
    if (this.step + 1 < SHARPNESS.steps.length) {
      this.step++;
      return true;
    }
    this.settled = true;
    if (average < this.before * SHARPNESS.worthIt) return false;
    this.step = 0;
    return true;
  }
}

export type SharpnessMode = 'race' | 'zen';

export class ModeSharpness {
  private readonly meters: Record<SharpnessMode, Sharpness> = {
    race: new Sharpness(),
    zen: new Sharpness(),
  };
  private readonly off: boolean;

  constructor(off = false) {
    this.off = off;
  }

  scale(mode: SharpnessMode): number {
    return this.off ? 1 : this.meters[mode].scale;
  }

  enterZen(): number {
    this.meters.zen = new Sharpness();
    return this.scale('zen');
  }

  leaveZen(): number {
    return this.scale('race');
  }

  push(mode: SharpnessMode, ms: number, active: boolean): number | null {
    if (this.off) return null;
    const meter = this.meters[mode];
    if (!active) {
      meter.restart();
      return null;
    }
    return meter.push(ms) ? meter.scale : null;
  }
}
