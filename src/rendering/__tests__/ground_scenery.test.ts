/** The ground grid and the roadside palms. Construction only: no GL context needed. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GroundGrid } from '../GroundGrid';
import { fancyGeometry } from '../ParallaxScenery';
import { GRID, ROAD, SCENERY } from '../../utils/constants';

describe('GroundGrid', () => {
  /** Distance from a point of the world to the nearest line, across and along. */
  function toLines(grid: GroundGrid, worldX: number, runDistance: number, travelled: number): number[] {
    const offset = grid.mesh.material.uniforms.offset.value as THREE.Vector2;
    const x = worldX - grid.mesh.position.x + offset.x;
    const z = -(runDistance - travelled) + offset.y;
    return [x, z].map((at) => Math.abs(at - Math.round(at / GRID.cell) * GRID.cell));
  }

  it('keeps its lines fixed to the world while the camera moves both ways', () => {
    const grid = new GroundGrid();
    for (const [travelled, cameraX] of [[0, 0], [7.5, 3], [1003, -8.4], [98765.4, 6.1]]) {
      grid.update(travelled, cameraX);
      const [across, along] = toLines(grid, 3 * GRID.cell, 5000 * GRID.cell, travelled);
      expect(across).toBeCloseTo(0, 6);
      expect(along).toBeCloseTo(0, 6);
    }
  });
});

describe('roadside palms', () => {
  it('never hang over the drivable road, on either side', () => {
    const layer = SCENERY.layers.find((l) => l.kind === 'pylon')!;
    const palm = fancyGeometry(layer, new THREE.Color(layer.color));
    palm.computeBoundingBox();
    const { min, max } = palm.boundingBox!;
    expect(layer.offsetX + min.x).toBeGreaterThan(ROAD.halfWidth);
    expect(-layer.offsetX + max.x).toBeLessThan(-ROAD.halfWidth);
  });
});
