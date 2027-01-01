import { InstancedMesh, LineSegments, Mesh, MeshBasicMaterial, Scene, type BufferGeometry, type LineBasicMaterial } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPowerupState } from '../../game/Powerups';
import { JUICE, POWERUP_VIS, POWERUPS, SLALOM_FX } from '../../utils/constants';
import { fxOpacity } from '../fxOpacity';
import { PowerupRenderer } from '../PowerupRenderer';
import { SpeedLines } from '../SpeedLines';

const crashDuration = JUICE.freezeFrame * JUICE.crashFlashMultiplier;
const edgePeaks = [...JUICE.nearMissEdge, SLALOM_FX.gatePulseMin, SLALOM_FX.gatePulseMax, SLALOM_FX.milestonePulse];

it('NEONDRIFT-T18 with less motion no screen effect is brighter than the cap', () => {
  const cap = JUICE.lessMotionFxPeak;
  expect(fxOpacity(crashDuration, crashDuration, 1, true)).toBe(cap);
  expect(fxOpacity(JUICE.pickupFlash, JUICE.pickupFlash, 1, true)).toBe(cap);
  for (const peak of edgePeaks) {
    expect(fxOpacity(JUICE.nearMissPulse, JUICE.nearMissPulse, peak, true)).toBe(Math.min(peak, cap));
  }
});

it('NEONDRIFT-T18 with less motion a crash flash still shows', () => {
  const start = fxOpacity(crashDuration, crashDuration, 1, true);
  expect(start).toBeGreaterThan(0);
  expect(fxOpacity(crashDuration / 2, crashDuration, 1, true)).toBe(start / 2);
  expect(fxOpacity(0, crashDuration, 1, true)).toBe(0);
});

it('NEONDRIFT-T18 without the setting every effect fades as before', () => {
  for (const fraction of [1, 0.73, 0.25, 0, -0.1]) {
    for (const duration of [crashDuration, JUICE.pickupFlash]) {
      const remaining = duration * fraction;
      expect(fxOpacity(remaining, duration, 1, false)).toBe(Math.max(0, remaining / duration));
    }
    const remaining = JUICE.nearMissPulse * fraction;
    for (const peak of edgePeaks) {
      expect(fxOpacity(remaining, JUICE.nearMissPulse, peak, false)).toBe(
        Math.max(0, (remaining / JUICE.nearMissPulse) * peak),
      );
    }
  }
});

function createShieldRing(lessMotion: boolean) {
  const preference = { matches: lessMotion };
  const matchMedia = vi.fn(() => preference);
  vi.stubGlobal('window', { matchMedia });
  const scene = new Scene();
  const renderer = new PowerupRenderer(scene);
  const ring = scene.children.find(
    (child): child is Mesh<BufferGeometry, MeshBasicMaterial> =>
      child instanceof Mesh && !(child instanceof InstancedMesh) && child.material instanceof MeshBasicMaterial,
  );
  if (!ring) throw new Error('Shield ring missing from the scene');
  return { preference, matchMedia, renderer, ring, powerups: createPowerupState(1) };
}

describe('shield ring opacity', () => {
  afterEach(() => vi.unstubAllGlobals());

  const frameTime = 1 / 60;
  const safeTime = POWERUPS.shieldInvuln;
  const safeFrames = Math.round(safeTime / frameTime);

  it('NEONDRIFT-T54 with less motion the ring after a hit has one steady brightness', () => {
    const { preference, matchMedia, renderer, ring, powerups } = createShieldRing(true);
    const peak = POWERUP_VIS.shieldRingInvulnOpacity;
    expect(peak).toBeGreaterThan(POWERUP_VIS.shieldRingOpacity);

    for (let frame = 0; frame < safeFrames; frame++) {
      powerups.effects.invulnTimer = safeTime - frame * frameTime;
      renderer.sync(powerups, 0, 0, frameTime);
      expect(ring.visible).toBe(true);
      expect(ring.material.opacity).toBe(peak);
    }

    // Change the preference halfway through another invulnerability window.
    for (let frame = 0; frame < safeFrames / 2; frame++) {
      powerups.effects.invulnTimer = safeTime - frame * frameTime;
      renderer.sync(powerups, 0, 0, frameTime);
    }
    expect(ring.material.opacity).toBe(peak);
    preference.matches = false;
    powerups.effects.invulnTimer = safeTime / 2;
    renderer.sync(powerups, 0, 0, frameTime);
    expect(ring.visible).toBe(true);
    expect(ring.material.opacity).toBeLessThan(peak);
    const pulseOpacity = ring.material.opacity;
    renderer.sync(powerups, 0, 0, frameTime);
    expect(ring.material.opacity).not.toBe(pulseOpacity);
    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)');
  });

  it('NEONDRIFT-T54 the ring still leaves when the safe time is over', () => {
    const { preference, renderer, ring, powerups } = createShieldRing(false);

    for (const lessMotion of [false, true]) {
      preference.matches = lessMotion;
      for (const shield of [false, true]) {
        powerups.effects.shield = shield;
        powerups.effects.invulnTimer = frameTime;
        renderer.sync(powerups, 0, 0, frameTime);
        expect(ring.visible).toBe(true);
        expect(ring.material.opacity).toBeGreaterThan(0);

        powerups.effects.invulnTimer = 0;
        renderer.sync(powerups, 0, 0, frameTime);
        expect(ring.visible).toBe(shield);
        expect(ring.material.opacity).toBe(shield ? POWERUP_VIS.shieldRingOpacity : 0);
      }
    }
  });

  it('NEONDRIFT-T54 without the setting the ring blinks as before', () => {
    const { renderer, ring, powerups } = createShieldRing(false);
    const { shieldRingInvulnOpacity: peak, shieldRingFlashRate: rate } = POWERUP_VIS;

    for (let frame = 0; frame < safeFrames; frame++) {
      powerups.effects.invulnTimer = safeTime - frame * frameTime;
      renderer.sync(powerups, 0, 0, frameTime);
      expect(ring.visible).toBe(true);
      const elapsed = (frame + 1) * frameTime;
      expect(ring.material.opacity).toBeCloseTo(peak * (0.5 + 0.5 * Math.abs(Math.sin(elapsed * rate))), 12);
    }
  });
});

describe('race speed lines', () => {
  afterEach(() => vi.unstubAllGlobals());

  const frameTime = 1 / 60;

  function createSpeedLines(lessMotion: boolean) {
    const preference = { matches: lessMotion };
    const matchMedia = vi.fn(() => preference);
    vi.stubGlobal('window', { matchMedia });
    const scene = new Scene();
    const speedLines = new SpeedLines(scene);
    const lines = scene.children.find(
      (child): child is LineSegments<BufferGeometry, LineBasicMaterial> => child instanceof LineSegments,
    );
    if (!lines) throw new Error('Speed lines missing from the scene');
    return { preference, matchMedia, speedLines, lines };
  }

  it('NEONDRIFT-T111 with less motion no streak rushes past the car', () => {
    const { preference, matchMedia, speedLines, lines } = createSpeedLines(true);
    speedLines.burst();
    for (let frame = 0; frame < 60; frame++) {
      speedLines.update(0, 0, 0, 1, frameTime);
      expect(lines.visible).toBe(false);
    }

    preference.matches = false;
    speedLines.update(0, 0, 0, 1, frameTime);
    expect(lines.visible).toBe(true);
    expect(lines.material.opacity).toBeCloseTo(JUICE.speedLineOpacityRate * frameTime);

    speedLines.burst();
    preference.matches = true;
    speedLines.update(0, 0, 0, 1, frameTime);
    expect(lines.visible).toBe(false);

    preference.matches = false;
    speedLines.update(0, 0, 0, 0, frameTime);
    expect(lines.material.opacity).toBe(0);
    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)');
  });

  it('NEONDRIFT-T111 without the setting the streaks are as before', () => {
    const { speedLines, lines } = createSpeedLines(false);
    const burstFadePerFrame = JUICE.speedLineBurstFade * frameTime;
    speedLines.burst();
    const fadeFrames = Math.ceil(JUICE.speedLineBurst / burstFadePerFrame);
    for (let frame = 1; frame <= fadeFrames; frame++) {
      speedLines.update(0, 0, 0, 0, frameTime);
      expect(lines.visible).toBe(true);
      expect(lines.material.opacity).toBeCloseTo(Math.max(0, JUICE.speedLineBurst - frame * burstFadePerFrame), 12);
    }
    expect(lines.material.opacity).toBe(0);

    speedLines.update(0, 0, 0, 1, frameTime);
    expect(lines.material.opacity).toBeCloseTo(JUICE.speedLineOpacityRate * frameTime);
    for (let frame = 1; frame < 60; frame++) {
      const previousOpacity = lines.material.opacity;
      speedLines.update(0, 0, 0, 1, frameTime);
      expect(lines.material.opacity).toBeGreaterThan(previousOpacity);
    }
    expect(lines.material.opacity).toBeCloseTo(1);
  });
});
