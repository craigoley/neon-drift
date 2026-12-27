/**
 * The ways the lights take: from the car to the next place, and inside the special places: down the middle of a tunnel, from wall to wall on
 * the sky slide, up to and around the heart of The Void and the spire of the Amber Cave.
 * PURE (no three.js, no DOM).
 */

import { ZEN_LANDMARK, ZEN_LIGHTS, ZEN_SLIDE, ZEN_TRAILS } from '../utils/constants';
import { LANDMARK_TUNNEL, tunnelBendShape, type Landmark } from './ZenLandmarkModel';
import type { ZenSlidePath } from './ZenSlidePath';

export interface TrailPoint {
  x: number;
  z: number;
  /** Height of the light itself; left out, it floats over the surface the car drives on. */
  y?: number;
}

/** The middle of a tunnel's road at `along` (0 at the deep point). */
export function tunnelMiddle(tunnel: Landmark, along: number): TrailPoint {
  const half = (ZEN_LANDMARK.tunnelLength / 2) * tunnel.scale;
  const across = Math.abs(along) < half ? ZEN_LANDMARK.tunnelBendAmplitude * tunnel.scale * tunnelBendShape(along / half) : 0;
  const sin = Math.sin(tunnel.rotationY);
  const cos = Math.cos(tunnel.rotationY);
  return { x: tunnel.x + along * sin - across * cos, z: tunnel.z + along * cos + across * sin };
}

/** From the car to a landmark: a smooth curve that leaves along the car's heading and arrives
 *  straight at the opening. A tunnel is entered at its mouth, and the trail goes on down to its deep
 *  point. */
export function leadTrail(from: { x: number; z: number }, heading: number, target: Landmark): TrailPoint[] {
  const { x, z } = from;
  const sin = Math.sin(target.rotationY);
  const cos = Math.cos(target.rotationY);
  const side = (x - target.x) * sin + (z - target.z) * cos < 0 ? -1 : 1;
  const mouth = target.type === LANDMARK_TUNNEL ? side * (ZEN_LANDMARK.tunnelLength / 2) * target.scale : 0;
  const endX = target.x + sin * mouth;
  const endZ = target.z + cos * mouth;
  const distance = Math.hypot(endX - x, endZ - z);
  const bend = Math.min(distance * ZEN_LIGHTS.bendShare, ZEN_LIGHTS.bendMax);
  const x1 = x + Math.sin(heading) * bend;
  const z1 = z - Math.cos(heading) * bend;
  const x2 = endX + side * sin * bend;
  const z2 = endZ + side * cos * bend;
  const steps = Math.ceil((distance + 2 * bend) / ZEN_LIGHTS.curveStep);
  const points: TrailPoint[] = [];
  let lastX = x;
  let lastZ = z;
  let sinceLight = ZEN_LIGHTS.spacing - ZEN_LIGHTS.firstAt;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const u = 1 - t;
    const px = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * endX;
    const pz = u * u * u * z + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * endZ;
    sinceLight += Math.hypot(px - lastX, pz - lastZ);
    lastX = px;
    lastZ = pz;
    if (sinceLight < ZEN_LIGHTS.spacing) continue;
    sinceLight = 0;
    points.push({ x: px, z: pz });
  }
  return mouth === 0 ? points : points.concat(tunnelTrail(target, mouth));
}

/** From `along` down to the deep point. */
export function tunnelTrail(tunnel: Landmark, along: number): TrailPoint[] {
  const points: TrailPoint[] = [];
  for (let left = Math.abs(along) - ZEN_LIGHTS.spacing; left > ZEN_LIGHTS.spacing / 2; left -= ZEN_LIGHTS.spacing) {
    points.push(tunnelMiddle(tunnel, Math.sign(along) * left));
  }
  return points;
}

/** From wall to wall down the slide, once the launch is over. */
export function slideTrail(path: ZenSlidePath): TrailPoint[] {
  const points: TrailPoint[] = [];
  const { slideFrom: from, slideTo: to, slideLights: count, slideSwings: swings } = ZEN_TRAILS;
  const reach = ZEN_TRAILS.slideReach * (ZEN_SLIDE.tubeHalfWidth - ZEN_SLIDE.tubeMargin);
  for (let i = 0; i < count; i++) {
    const k = i / (count - 1);
    const u = from + (to - from) * k;
    const { x, y, z } = path.pointAt(u);
    const t = path.tangentAt(u);
    const flat = Math.hypot(t.x, t.z) || 1;
    const across = reach * Math.sin(2 * Math.PI * swings * k);
    points.push({ x: x + (t.z / flat) * across, y: y + ZEN_LIGHTS.height, z: z - (t.x / flat) * across });
  }
  return points;
}

/** From `from` up to a place, then once around it. */
export function circleTrail(from: { x: number; z: number }, centre: { x: number; z: number }, radius: number): TrailPoint[] {
  const points: TrailPoint[] = [];
  const dx = from.x - centre.x;
  const dz = from.z - centre.z;
  const distance = Math.hypot(dx, dz);
  for (let d = distance - ZEN_LIGHTS.firstAt; d > radius + ZEN_LIGHTS.spacing / 2; d -= ZEN_LIGHTS.spacing) {
    points.push({ x: centre.x + (dx / distance) * d, z: centre.z + (dz / distance) * d });
  }
  const start = Math.atan2(dz, dx);
  const count = Math.round((2 * Math.PI * radius) / ZEN_TRAILS.circleSpacing);
  for (let i = 0; i < count; i++) {
    const a = start + (2 * Math.PI * i) / count;
    points.push({ x: centre.x + Math.cos(a) * radius, z: centre.z + Math.sin(a) * radius });
  }
  return points;
}
