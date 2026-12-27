/** The trail of lights: it leads to a landmark, sings as you follow it, and lets you leave. */
import { describe, expect, it } from 'vitest';
import { ZEN_LANDMARK, ZEN_LIGHTS } from '../../utils/constants';
import { LANDMARK_TUNNEL, landmarksInRadius } from '../ZenLandmarkModel';
import { ZenLights } from '../ZenLights';
import { coveringTunnel } from '../ZenTunnelPayoff';

const DT = 1 / 60;

/** Lights with their first trail laid from the origin, facing up (-z). */
function withTrail(seed = 5): ZenLights {
  const lights = new ZenLights(seed);
  for (let t = 0; t <= ZEN_LIGHTS.pauseSeconds + DT; t += DT) lights.update(0, 0, 0, DT);
  expect(lights.count).toBeGreaterThan(0);
  return lights;
}

/** Drive through every light of the trail in small steps; returns the notes played. */
function follow(lights: ZenLights): number[] {
  const notes: number[] = [];
  let x = 0;
  let z = 0;
  for (let i = 0; i < lights.count; i++) {
    const steps = 40;
    const fromX = x;
    const fromZ = z;
    for (let s = 1; s <= steps; s++) {
      x = fromX + ((lights.x[i] - fromX) * s) / steps;
      z = fromZ + ((lights.z[i] - fromZ) * s) / steps;
      const note = lights.update(x, z, 0, DT);
      if (note >= 0) notes.push(note);
    }
  }
  return notes;
}

describe('Zen lights', () => {
  it('leads to a landmark, starting ahead of the car', () => {
    for (const seed of [1, 2, 3, 5]) {
      const lights = withTrail(seed);
      expect(lights.z[0]).toBeLessThan(0);
      const last = lights.count - 1;
      const gap = Math.min(...landmarksInRadius(seed, lights.x[last], lights.z[last], 3000).map((l) => Math.hypot(l.x - lights.x[last], l.z - lights.z[last])));
      expect(gap).toBeLessThan(2 * ZEN_LIGHTS.spacing);
    }
  });

  it('plays a note for every light, climbing the scale and coming back down', () => {
    const lights = withTrail();
    const total = lights.count;
    const notes = follow(lights);
    expect(notes).toHaveLength(total);
    expect(notes.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(Math.max(...notes)).toBe(ZEN_LIGHTS.topNote);
    for (let i = 1; i < notes.length; i++) expect(Math.abs(notes[i] - notes[i - 1])).toBe(1);
  });

  it('starts a new trail to another place once this one ends', () => {
    const lights = withTrail();
    follow(lights);
    const last = lights.count - 1;
    const endX = lights.x[last];
    const endZ = lights.z[last];
    // A little beyond the last light, then wait.
    const x = 2 * endX - lights.x[last - 1];
    const z = 2 * endZ - lights.z[last - 1];
    for (let t = 0; t < ZEN_LIGHTS.pauseSeconds + 1; t += DT) lights.update(x, z, 0, DT);
    expect(lights.count).toBeGreaterThan(0);
    const end = lights.count - 1;
    expect(Math.hypot(lights.x[end] - endX, lights.z[end] - endZ)).toBeGreaterThan(ZEN_LIGHTS.minDistance / 2);
  });

  it('lets a player who drives off go, and leads on from there', () => {
    const lights = withTrail();
    const away = 3000;
    lights.update(away, away, 0, DT);
    expect(lights.count).toBe(0);
    for (let t = 0; t <= ZEN_LIGHTS.pauseSeconds + DT; t += DT) lights.update(away, away, 0, DT);
    expect(Math.hypot(lights.x[0] - away, lights.z[0] - away)).toBeLessThan(2 * ZEN_LIGHTS.firstAt);
  });

  it('does not lead through the deep point of a tunnel on the way to another place', () => {
    for (const seed of [3, 7, 11, 42]) {
      for (const tunnel of landmarksInRadius(seed, 0, 0, 12000).filter((l) => l.type === LANDMARK_TUNNEL)) {
        // Back from the cave: in the mouth, facing out.
        const out = (ZEN_LANDMARK.tunnelLength / 2) * tunnel.scale;
        const x = tunnel.x + Math.sin(tunnel.rotationY) * out;
        const z = tunnel.z + Math.cos(tunnel.rotationY) * out;
        const heading = Math.atan2(Math.sin(tunnel.rotationY), -Math.cos(tunnel.rotationY));
        const lights = new ZenLights(seed);
        lights.descend(tunnel, out, heading + Math.PI);
        lights.clear();
        for (let t = 0; t <= ZEN_LIGHTS.pauseSeconds + DT; t += DT) lights.update(x, z, heading, DT);
        expect(lights.count).toBeGreaterThan(0);
        for (let i = 0; i < lights.count; i++) {
          const cover = coveringTunnel(seed, lights.x[i], lights.z[i]);
          if (cover?.tunnel.id === tunnel.id) expect(Math.abs(cover.along)).toBeGreaterThan(cover.halfL / 2);
        }
      }
    }
  });
});
