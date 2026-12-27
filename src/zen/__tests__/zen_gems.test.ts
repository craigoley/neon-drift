/** The diamonds: they fly with the car, light up the special places, and wait inside them. */
import { describe, expect, it } from 'vitest';
import { ZEN, ZEN_GEMS, ZEN_LANDMARK, ZEN_LIGHTS, ZEN_SLIDE, ZEN_TRAILS } from '../../utils/constants';
import { cavernLayout } from '../ZenCavernLayout';
import { landmarkSpot, spotNear, ZenGems, type GemSpot } from '../ZenGems';
import { landmarksInRadius, LANDMARK_ARCH, LANDMARK_TUNNEL, type Landmark } from '../ZenLandmarkModel';
import { drivableSurfaceY } from '../ZenLandmarkSurface';
import { ZenLights } from '../ZenLights';
import { arrivalPose, findReturnPortal } from '../ZenSecret';
import { ZenSlidePath } from '../ZenSlidePath';
import { circleTrail, slideTrail, tunnelTrail } from '../ZenTrails';
import { coveringTunnel, tunnelReturnPortal } from '../ZenTunnelPayoff';

const DT = 1 / 60;
const SEED = 11;
const spot: GemSpot = { id: 1, name: 'A place', x: 0, y: 0, z: 0, radius: 1 };
const nearest = (type: number): Landmark =>
  landmarksInRadius(SEED, 0, 0, 40000).filter((l) => l.type === type).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];

function carrying(count: number): ZenGems {
  const gems = new ZenGems();
  for (let i = 0; i < count; i++) gems.collect();
  return gems;
}

describe('Zen diamonds', () => {
  it('fly with the car, up to as many as it can carry', () => {
    expect(carrying(5).carried).toBe(5);
    expect(carrying(ZEN_GEMS.most + 4).carried).toBe(ZEN_GEMS.most);
  });

  it('light up a place, brighter with every diamond that arrives', () => {
    const gems = carrying(6);
    expect(gems.light(spot.id)).toBe(0);
    expect(gems.give(spot)).toBe(6);
    expect(gems.carried).toBe(0);
    let last = gems.light(spot.id);
    expect(last).toBeLessThan(0.1);
    for (let t = 0; t < 3; t += DT) {
      gems.update(DT);
      expect(gems.light(spot.id)).toBeGreaterThanOrEqual(last);
      last = gems.light(spot.id);
    }
    expect(last).toBe(6 / ZEN_GEMS.most);
  });

  it('stay with the car when a place is full, or when they are too few to light it', () => {
    const gems = carrying(ZEN_GEMS.least - 1);
    expect(gems.give(spot)).toBe(0);
    for (let i = 0; i < ZEN_GEMS.most; i++) gems.collect();
    expect(gems.give(spot)).toBe(ZEN_GEMS.most);
    for (let i = 0; i < 4; i++) gems.collect();
    expect(gems.give(spot)).toBe(0);
    expect(gems.carried).toBe(4);
    expect(gems.give({ ...spot, id: 2 })).toBe(4);
  });

  it('go to a landmark that is near, and to the mouth of a tunnel, not its middle', () => {
    const arch = nearest(LANDMARK_ARCH);
    expect(spotNear(SEED, arch.x + 100, arch.z, null)?.id).toBe(arch.id);
    expect(spotNear(SEED, arch.x + 100, arch.z, { ...spot, id: 'void' })).toBeNull(); // in a hidden place
    const tunnel = nearest(LANDMARK_TUNNEL);
    const half = (ZEN_LANDMARK.tunnelLength / 2) * tunnel.scale;
    for (const side of [-1, 1]) {
      const x = tunnel.x + Math.sin(tunnel.rotationY) * side * (half + 60);
      const z = tunnel.z + Math.cos(tunnel.rotationY) * side * (half + 60);
      const mouth = landmarkSpot(SEED, tunnel, x, z);
      expect(Math.hypot(mouth.x - x, mouth.z - z)).toBeCloseTo(60, 3);
    }
  });
});

/** The heading from the mouth where `along` is positive towards the deep point. */
const down = (tunnel: Landmark): number => Math.atan2(-Math.sin(tunnel.rotationY), Math.cos(tunnel.rotationY));

describe('the lights inside the special places', () => {
  it('lead down the middle of a tunnel, on its road, to the deep point', () => {
    const tunnel = nearest(LANDMARK_TUNNEL);
    const half = (ZEN_LANDMARK.tunnelLength / 2) * tunnel.scale;
    const points = tunnelTrail(tunnel, half);
    expect(points.length).toBeGreaterThan(15);
    for (const { x, z } of points) expect(coveringTunnel(SEED, x, z)?.tunnel.id).toBe(tunnel.id);
    const last = points[points.length - 1];
    expect(Math.hypot(last.x - tunnel.x, last.z - tunnel.z)).toBeLessThan(2 * ZEN_LIGHTS.spacing);
    // The trail lays them just over the road, under the ground.
    const lights = new ZenLights(SEED);
    lights.descend(tunnel, half, down(tunnel));
    for (let i = 0; i < lights.count; i++) expect(lights.y[i]).toBeCloseTo(drivableSurfaceY(SEED, lights.x[i], lights.z[i]) + ZEN_LIGHTS.height, 5);
  });

  it('do not start again when the trail already leads down this tunnel', () => {
    const tunnel = nearest(LANDMARK_TUNNEL);
    const lights = new ZenLights(SEED);
    lights.descend(tunnel, 900, down(tunnel));
    const { x, z } = { x: lights.x[0], z: lights.z[0] };
    lights.update(x, z, 0, DT);
    lights.descend(tunnel, 400, down(tunnel));
    expect(lights.since[0]).toBe(0);
  });

  it('do not lead back down when the car comes out of a tunnel', () => {
    const tunnel = nearest(LANDMARK_TUNNEL);
    const lights = new ZenLights(SEED);
    lights.descend(tunnel, 900, down(tunnel) + Math.PI);
    expect(lights.count).toBe(0);
    lights.descend(tunnel, -900, down(tunnel) + Math.PI);
    expect(lights.count).toBeGreaterThan(0);
    lights.clear();
    lights.descend(tunnel, 900, down(tunnel)); // it turned round at the mouth
    expect(lights.count).toBe(0);
  });

  it('swing from side to side down the slide, always where the car can reach them', () => {
    const path = new ZenSlidePath({ x: 0, y: 40, z: 0 }, 0.4);
    const points = slideTrail(path);
    const room = ZEN_SLIDE.tubeHalfWidth - ZEN_SLIDE.tubeMargin;
    let left = 0;
    let right = 0;
    points.forEach(({ x, y, z }, i) => {
      const u = ZEN_TRAILS.slideFrom + ((ZEN_TRAILS.slideTo - ZEN_TRAILS.slideFrom) * i) / (points.length - 1);
      const p = { ...path.pointAt(u) };
      const t = path.tangentAt(u);
      const across = ((x - p.x) * t.z - (z - p.z) * t.x) / Math.hypot(t.x, t.z);
      expect(Math.abs(across)).toBeLessThanOrEqual(room);
      expect(y! - p.y).toBeCloseTo(ZEN_LIGHTS.height, 5);
      if (across < -ZEN_TRAILS.slideCollectRadius) left++;
      if (across > ZEN_TRAILS.slideCollectRadius) right++;
    });
    expect(left).toBeGreaterThan(3); // some need steering, to both sides
    expect(right).toBeGreaterThan(3);
  });

  it('go around the spire of the cave clear of its crystals, then lead back to the portal', () => {
    const portal = tunnelReturnPortal(ZEN.worldSeed);
    const { center, monuments } = cavernLayout(ZEN.worldSeed, portal);
    const lights = new ZenLights(ZEN.worldSeed);
    const pose = arrivalPose(portal);
    lights.enter({ home: portal, solids: monuments }, circleTrail(pose, center, ZEN_TRAILS.caveRadius));
    expect(lights.count).toBeGreaterThan(ZEN_GEMS.most);
    const check = (): void => {
      for (let i = 0; i < lights.count; i++) {
        for (const m of monuments) expect(Math.hypot(lights.x[i] - m.x, lights.z[i] - m.z)).toBeGreaterThan(m.radius + ZEN.deflectCarRadius);
      }
    };
    check();
    lights.clear();
    for (let t = 0; t <= ZEN_LIGHTS.pauseSeconds + DT; t += DT) lights.update(center.x + ZEN_TRAILS.caveRadius, center.z, 0, DT);
    const last = lights.count - 1;
    expect(Math.hypot(lights.x[last] - portal.x, lights.z[last] - portal.z)).toBeLessThan(2 * ZEN_LIGHTS.spacing);
    check();
  });

  it('are enough in The Void to light its heart', () => {
    const portal = findReturnPortal(SEED);
    const pose = arrivalPose(portal);
    const heart = { x: pose.x + 540 * Math.sin(pose.heading), z: pose.z - 540 * Math.cos(pose.heading) };
    expect(circleTrail(pose, heart, ZEN_TRAILS.voidRadius).length).toBeGreaterThan(ZEN_GEMS.most);
  });
});
