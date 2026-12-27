/** The solid shapes of the landmarks: the way through is open, and the player drives on what they see. */
import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { ZEN_FORMS, ZEN_LANDMARK } from '../../utils/constants';
import { landmarkShapes, landmarkVeils, tunnelSkin } from '../ZenLandmarkForms';
import { LANDMARK_ARCH, LANDMARK_GATEWAY, LANDMARK_RING, LANDMARK_TUNNEL, LANDMARK_VISTA, tunnelDepthFactor } from '../ZenLandmarkModel';
import { smoothstep } from '../ZenNoise';

const shapes = landmarkShapes();

/** Every corner of a geometry. */
function corners(g: BufferGeometry): Array<[number, number, number]> {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]);
}

describe('Zen landmark shapes', () => {
  it('leave the way through open at the height of the car', () => {
    const clear = { [LANDMARK_RING]: 8, [LANDMARK_ARCH]: ZEN_LANDMARK.archHalfWidth - 4, [LANDMARK_GATEWAY]: 24, [LANDMARK_TUNNEL]: 30 };
    for (const [type, halfWidth] of Object.entries(clear)) {
      const inTheWay = corners(shapes[Number(type)]).filter(([x, y]) => Math.abs(x) < halfWidth && y > 0.5 && y < 5);
      expect(inTheWay, `type ${type}`).toEqual([]);
    }
  });

  it('have light on them, and solid parts that reach into the ground', () => {
    for (const type of [LANDMARK_ARCH, LANDMARK_GATEWAY, LANDMARK_TUNNEL]) {
      expect(Math.min(...corners(shapes[type]).map(([, y]) => y))).toBeLessThan(-ZEN_FORMS.bury / 2);
    }
    for (const shape of shapes) expect(Math.max(...(shape.getAttribute('glow').array as Float32Array))).toBeGreaterThan(0);
  });

  it('the hill never rises above the surface the car drives on, except for its thin rings', () => {
    const { vistaRadius: R, vistaTopRadius: top, vistaHeight: H } = ZEN_LANDMARK;
    for (const [x, y, z] of corners(shapes[LANDMARK_VISTA])) {
      const surface = H * (1 - smoothstep(top, R, Math.hypot(x, z)));
      expect(y).toBeLessThan(surface + ZEN_FORMS.strip);
    }
  });

  it('the road of the tunnel lies under the car all the way, and its roof stays under the ground', () => {
    const half = ZEN_LANDMARK.tunnelLength / 2;
    for (const [, y, z] of corners(tunnelSkin())) {
      const road = -ZEN_LANDMARK.tunnelDepth * tunnelDepthFactor(z / half);
      expect(y).toBeGreaterThan(road - 1);
      expect(y).toBeLessThan(1);
    }
  });

  it('the ring, the gateway and the deep point have a surface to drive into; the arch and the hill do not', () => {
    expect(landmarkVeils().map((veil) => veil !== null)).toEqual([true, false, true, false, true]);
  });
});
