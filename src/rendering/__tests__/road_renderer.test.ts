/**
 * The road ribbon is one continuous strip along the drivable centre. No GL context is
 * needed: these read the vertex buffer the renderer writes.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoadRenderer, ROAD_ROWS } from '../RoadRenderer';
import { roadCenterAt } from '../../game/Road';
import { ROAD, ROAD_VIS } from '../../utils/constants';

const SEED = 5;

function rows(road: RoadRenderer): { left: number; right: number; z: number }[] {
  const pos = road.mesh.geometry.getAttribute('position');
  return Array.from({ length: ROAD_ROWS }, (_, i) => ({
    left: pos.getX(i * 2),
    right: pos.getX(i * 2 + 1),
    z: pos.getZ(i * 2) + road.mesh.position.z,
  }));
}

describe('RoadRenderer', () => {
  it('draws each row centred on the corridor the car can drive', () => {
    const road = new RoadRenderer(new THREE.Scene());
    for (const distance of [0, 3.2, 517.4, 12345.6]) {
      road.sync(SEED, distance);
      for (const row of rows(road)) {
        expect((row.left + row.right) / 2).toBeCloseTo(roadCenterAt(SEED, distance - row.z), 3);
        expect((row.right - row.left) / 2).toBeCloseTo(ROAD.halfWidth + ROAD_VIS.glowOutside, 4);
      }
    }
  });

  it('covers the whole road window at any point between two rows', () => {
    const road = new RoadRenderer(new THREE.Scene());
    for (let d = 1000; d < 1000 + ROAD_VIS.rowSpacing; d += 0.7) {
      road.sync(SEED, d);
      const z = rows(road).map((r) => r.z);
      expect(Math.min(...z)).toBeLessThanOrEqual(-ROAD.segmentsAhead * ROAD.segmentLength);
      expect(Math.max(...z)).toBeGreaterThanOrEqual(ROAD.segmentsBehind * ROAD.segmentLength);
    }
  });

  it('rewrites the vertices only when the car passes a row or the run changes', () => {
    const road = new RoadRenderer(new THREE.Scene());
    const pos = road.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    road.sync(SEED, 100);
    const written = pos.version;
    road.sync(SEED, 100 + ROAD_VIS.rowSpacing * 0.9);
    expect(pos.version).toBe(written);
    road.sync(SEED, 100 + ROAD_VIS.rowSpacing);
    expect(pos.version).toBe(written + 1);
    road.sync(SEED + 1, 100 + ROAD_VIS.rowSpacing);
    expect(pos.version).toBe(written + 2);
  });

  it('keeps dashes and bands fixed to the road as rows are recycled', () => {
    const road = new RoadRenderer(new THREE.Scene());
    const { phase } = road.mesh.material.uniforms;
    for (const distance of [0, 9, 10, 25, 4321]) {
      road.sync(SEED, distance);
      // Where the car stands in the pattern: the row it is on, plus how far past that row.
      const here = (phase.value + road.mesh.position.z) % ROAD_VIS.stripePeriod;
      expect(here).toBeCloseTo(distance % ROAD_VIS.stripePeriod, 6);
    }
  });
});
