// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest';
import { createPowerupEffects, deploySlowMo, grantPowerup, tickEffects } from '../../game/Powerups';
import { cssHex, JUICE, POWERUP_DEFS, PowerupKind, TIMESTEP } from '../../utils/constants';
import { slowMoGlow } from '../fxOpacity';
import { ScreenFx } from '../ScreenFx';

function startSlowMo() {
  const effects = createPowerupEffects();
  grantPowerup(effects, PowerupKind.SlowMo);
  expect(deploySlowMo(effects)).toBe(true);
  return effects;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('NEONDRIFT-T73 the glow holds through slow-mo and fades out as it ends', () => {
  const effects = startSlowMo();
  const { slowMoGlowPeak: peak, slowMoGlowFade: fade } = JUICE;
  expect(slowMoGlow(effects.slowMoTimer, false)).toBe(peak);

  tickEffects(effects, effects.slowMoTimer / 2);
  expect(slowMoGlow(effects.slowMoTimer, false)).toBe(peak);

  tickEffects(effects, effects.slowMoTimer - fade);
  for (const fraction of [0.75, 0.5, 0.25]) {
    tickEffects(effects, fade / 4);
    expect(slowMoGlow(effects.slowMoTimer, false)).toBeCloseTo(peak * fraction);
  }

  tickEffects(effects, effects.slowMoTimer);
  expect(effects.slowMoTimer).toBe(0);
  expect(slowMoGlow(effects.slowMoTimer, false)).toBe(0);
});

it('NEONDRIFT-T73 the glow never blinks and is as soft as less motion asks', () => {
  const effects = startSlowMo();
  const frames = Math.ceil(effects.slowMoTimer / TIMESTEP) + 1;
  let previous: number = JUICE.slowMoGlowPeak;
  for (let frame = 0; frame <= frames; frame++) {
    const opacity = slowMoGlow(effects.slowMoTimer, true);
    expect(opacity).toBe(slowMoGlow(effects.slowMoTimer, false));
    expect(opacity).toBeLessThanOrEqual(JUICE.lessMotionFxPeak);
    expect(opacity).toBeLessThanOrEqual(previous);
    previous = opacity;
    tickEffects(effects, TIMESTEP);
  }
  expect(previous).toBe(0);
});

it('NEONDRIFT-T73 the screen edge carries the glow and lets it go', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const parent = document.createElement('div');
  const screenFx = new ScreenFx(parent);
  const glow = parent.querySelector<HTMLElement>('.fx-slowmo')!;
  const pickup = parent.querySelector<HTMLElement>('.fx-pickup')!;
  const color = document.createElement('div').style;
  color.color = cssHex(POWERUP_DEFS.slowmo.color);
  expect(glow.style.color).toBe(color.color);
  expect(parent.firstElementChild).toBe(glow);

  const setOpacity = vi.spyOn(glow.style, 'opacity', 'set');
  screenFx.showSlowMo(POWERUP_DEFS.slowmo.duration);
  expect(glow.style.opacity).toBe(String(JUICE.slowMoGlowPeak));
  screenFx.showSlowMo(JUICE.slowMoGlowFade);
  expect(setOpacity).toHaveBeenCalledTimes(1);

  screenFx.pulsePickup(cssHex(POWERUP_DEFS.shield.color));
  screenFx.update(JUICE.pickupFlash / 2);
  expect(pickup.style.opacity).toBe('0.5');
  expect(glow.style.opacity).toBe(String(JUICE.slowMoGlowPeak));
  screenFx.update(JUICE.pickupFlash / 2);
  expect(pickup.style.opacity).toBe('0');
  expect(setOpacity).toHaveBeenCalledTimes(1);

  screenFx.showSlowMo(0);
  expect(glow.style.opacity).toBe('0');
});
