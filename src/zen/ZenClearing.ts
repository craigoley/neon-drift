/**
 * Keeps the way to the landmarks clear. Buildings and posts are placed by chance, so one could stand
 * right in front of an arch, on a hill, or on the ground above a tunnel, where it would push the car
 * around inside the tunnel. PURE (no three.js, no DOM).
 */

import { ZEN_CLEARING, ZEN_LANDMARK } from '../utils/constants';
import { landmarksInRadius, LANDMARK_TUNNEL, tunnelBendShape, type Landmark } from './ZenLandmarkModel';
import { chunkProps, type ZenProp } from './ZenWorld';

/** The props of a chunk without the ones that stand in the way of a landmark. */
export function clearProps(seed: number, cx: number, cz: number, kinds: number): ZenProp[] {
  const props = chunkProps(seed, cx, cz, kinds);
  if (props.length === 0) return props;
  const near = landmarksInRadius(seed, props[0].x, props[0].z, ZEN_CLEARING.queryRadius);
  return near.length === 0 ? props : props.filter((p) => !near.some((landmark) => inTheWay(landmark, p.x, p.z)));
}

/** Whether (x, z) lies on a landmark, or on the straight run up to its opening. */
export function inTheWay(landmark: Landmark, x: number, z: number): boolean {
  const { type, scale } = landmark;
  const dx = x - landmark.x;
  const dz = z - landmark.z;
  const sin = Math.sin(landmark.rotationY);
  const cos = Math.cos(landmark.rotationY);
  const along = dx * sin + dz * cos;
  let across = dz * sin - dx * cos;
  let halfWidth: number = ZEN_CLEARING.halfWidth;
  let reach: number = ZEN_CLEARING.approach;
  if (type === LANDMARK_TUNNEL) {
    const half = (ZEN_LANDMARK.tunnelLength / 2) * scale;
    if (Math.abs(along) < half) across -= ZEN_LANDMARK.tunnelBendAmplitude * scale * tunnelBendShape(along / half);
    halfWidth = ZEN_LANDMARK.tunnelHalfWidth * scale + ZEN_CLEARING.margin;
    reach += half;
  }
  return Math.abs(along) < reach && Math.abs(across) < halfWidth;
}
