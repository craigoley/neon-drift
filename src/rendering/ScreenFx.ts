/**
 * Full-screen DOM effects: slow-mo glow, near-miss and pickup pulses, and crash
 * flash. Driven by the main loop; owns no game state.
 */

import { cssHex, JUICE, POWERUP_DEFS } from '../utils/constants';
import { fxOpacity, slowMoGlow } from './fxOpacity';

export class ScreenFx {
  private readonly slowMo: HTMLElement;
  private readonly edge: HTMLElement;
  private readonly flash: HTMLElement;
  private readonly pickup: HTMLElement;
  private readonly lessMotion: MediaQueryList;
  private slowMoOpacity = 0;
  private edgeTimer = 0;
  /** Peak opacity (0..1) of the current edge pulse — scaled by near-miss tier. */
  private edgePeak = 1;
  private flashTimer = 0;
  private pickupTimer = 0;

  constructor(parent: HTMLElement) {
    this.lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.slowMo = document.createElement('div');
    this.slowMo.className = 'fx-slowmo';
    this.slowMo.style.color = cssHex(POWERUP_DEFS.slowmo.color);
    this.edge = document.createElement('div');
    this.edge.className = 'fx-edge';
    this.flash = document.createElement('div');
    this.flash.className = 'fx-flash';
    this.pickup = document.createElement('div');
    this.pickup.className = 'fx-pickup';
    parent.append(this.slowMo, this.edge, this.flash, this.pickup);
  }

  showSlowMo(timeLeft: number): void {
    const opacity = slowMoGlow(timeLeft, this.lessMotion.matches);
    if (opacity === this.slowMoOpacity) return;
    this.slowMoOpacity = opacity;
    this.slowMo.style.opacity = String(opacity);
  }

  /** Trigger the cyan edge-glow pulse (near-miss). `intensity` (0..1) scales the
   *  peak brightness so the pulse escalates with the combo tier; defaults to full
   *  so any existing call is unchanged. */
  pulseNearMiss(intensity = 1): void {
    this.edgeTimer = JUICE.nearMissPulse;
    this.edgePeak = Math.max(0, Math.min(1, intensity));
  }

  /** Trigger the white crash flash. */
  flashCrash(): void {
    this.flashTimer = JUICE.freezeFrame * JUICE.crashFlashMultiplier;
  }

  /** Brief screen glow in a collected powerup's colour (CSS hex string). */
  pulsePickup(cssColor: string): void {
    this.pickup.style.setProperty('--pickup-color', cssColor);
    this.pickupTimer = JUICE.pickupFlash;
  }

  update(dt: number): void {
    const lessMotion = this.lessMotion.matches;
    if (this.pickupTimer > 0) {
      this.pickupTimer -= dt;
      this.pickup.style.opacity = String(fxOpacity(this.pickupTimer, JUICE.pickupFlash, 1, lessMotion));
    } else if (this.pickup.style.opacity !== '0') {
      this.pickup.style.opacity = '0';
    }

    if (this.edgeTimer > 0) {
      this.edgeTimer -= dt;
      this.edge.style.opacity = String(fxOpacity(this.edgeTimer, JUICE.nearMissPulse, this.edgePeak, lessMotion));
    } else if (this.edge.style.opacity !== '0') {
      this.edge.style.opacity = '0';
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.flash.style.opacity = String(
        fxOpacity(this.flashTimer, JUICE.freezeFrame * JUICE.crashFlashMultiplier, 1, lessMotion),
      );
    } else if (this.flash.style.opacity !== '0') {
      this.flash.style.opacity = '0';
    }
  }
}
