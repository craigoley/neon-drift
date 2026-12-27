/** Nothing stands in the way of a landmark. */
import { describe, expect, it } from 'vitest';
import { SCENERY, ZEN, ZEN_LANDMARK } from '../../utils/constants';
import { clearProps, inTheWay } from '../ZenClearing';
import { landmarksInRadius, LANDMARK_ARCH, LANDMARK_TUNNEL, tunnelBendShape, type Landmark } from '../ZenLandmarkModel';
import { chunkProps, propSolidRadius, worldToChunk, type ZenProp } from '../ZenWorld';

const KINDS = SCENERY.layers.length;
const SEEDS = [3, 11, 77];

function propsAround(source: typeof chunkProps, seed: number, x: number, z: number): ZenProp[] {
  const cx = worldToChunk(x, ZEN.chunkSize);
  const cz = worldToChunk(z, ZEN.chunkSize);
  const found: ZenProp[] = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) found.push(...source(seed, cx + dx, cz + dz, KINDS));
  return found;
}

/** Points on the road through a landmark: up to it, through it and out again. */
function road(landmark: Landmark): Array<[number, number]> {
  const half = landmark.type === LANDMARK_TUNNEL ? (ZEN_LANDMARK.tunnelLength / 2) * landmark.scale : 0;
  const points: Array<[number, number]> = [];
  for (let along = -half - 300; along <= half + 300; along += 25) {
    const across = Math.abs(along) < half ? ZEN_LANDMARK.tunnelBendAmplitude * landmark.scale * tunnelBendShape(along / half) : 0;
    const sin = Math.sin(landmark.rotationY);
    const cos = Math.cos(landmark.rotationY);
    points.push([landmark.x + along * sin - across * cos, landmark.z + along * cos + across * sin]);
  }
  return points;
}

function blocked(source: typeof chunkProps): number {
  let hits = 0;
  for (const seed of SEEDS) {
    for (const landmark of landmarksInRadius(seed, 0, 0, 9000)) {
      for (const [x, z] of road(landmark)) {
        if (propsAround(source, seed, x, z).some((p) => Math.hypot(p.x - x, p.z - z) < propSolidRadius(p))) hits++;
      }
    }
  }
  return hits;
}

describe('the ground around Zen landmarks', () => {
  it('has no building on the road to, through or out of a landmark', () => {
    expect(blocked(chunkProps)).toBeGreaterThan(0); // chance does put buildings there
    expect(blocked(clearProps)).toBe(0);
  });

  it('keeps the rest of the world as it was', () => {
    let kept = 0;
    let all = 0;
    for (let cx = -20; cx < 20; cx++) {
      for (let cz = -20; cz < 20; cz++) {
        const before = chunkProps(11, cx, cz, KINDS);
        const after = clearProps(11, cx, cz, KINDS);
        expect(before).toEqual(expect.arrayContaining(after));
        all += before.length;
        kept += after.length;
      }
    }
    expect(kept / all).toBeGreaterThan(0.8);
  });

  it('clears the run up to an opening, not the ground beside it', () => {
    const arch: Landmark = { id: 1, type: LANDMARK_ARCH, x: 0, z: 0, rotationY: 0, scale: 1 };
    expect(inTheWay(arch, 0, 300)).toBe(true);
    expect(inTheWay(arch, 0, -300)).toBe(true);
    expect(inTheWay(arch, 200, 0)).toBe(false);
  });
});
