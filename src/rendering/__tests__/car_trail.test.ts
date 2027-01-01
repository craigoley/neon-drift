import * as THREE from 'three';
import { expect, it } from 'vitest';
import { normalizedSpeed } from '../../game/Vehicle';
import { CAR_VIS, COSMETICS, JUICE, SLALOM, TIMESTEP, UI, VEHICLE } from '../../utils/constants';
import { CarTrail } from '../CarTrail';

const FRAMES_PER_SECOND = Math.round(1 / TIMESTEP);

function setup(isTouch = false) {
  const scene = new THREE.Scene();
  const trail = new CarTrail(scene, isTouch);
  expect(scene.children).toHaveLength(1);
  const band = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  expect(band).toBeInstanceOf(THREE.Mesh);
  return {
    trail,
    band,
    positions: band.geometry.getAttribute('position'),
    colors: band.geometry.getAttribute('color'),
    advance(lateral: number, speed: number, frames: number) {
      const norm = normalizedSpeed(speed);
      for (let frame = 0; frame < frames; frame++) trail.update(lateral, speed, norm, TIMESTEP);
    },
  };
}

function drawnVertices(geometry: THREE.BufferGeometry): Set<number> {
  const index = geometry.getIndex()!;
  const { start, count } = geometry.drawRange;
  expect(start).toBe(0);
  expect(count).toBeLessThanOrEqual(index.count);
  const vertices = new Set<number>();
  for (let i = start; i < start + count; i++) vertices.add(index.getX(i));
  return vertices;
}

it('NEONDRIFT-T120 the trail is a band as wide as the STORE shows it', () => {
  const speed = SLALOM.constantSpeed;
  const width = CAR_VIS.width * UI.storeTrailWidthMul;
  for (const isTouch of [false, true]) {
    const { trail, band, positions, colors, advance } = setup(isTouch);
    const capacity = isTouch ? JUICE.trailPointsTouch : JUICE.trailPoints;
    expect(trail.capacity()).toBe(capacity);
    expect(band.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(band.material).toMatchObject({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    const index = band.geometry.getIndex();
    let elapsed = 0;
    for (const frames of [20, capacity + 5]) {
      for (; elapsed < frames; elapsed++) advance(elapsed / 8, speed, 1);
      const rows = Math.min(frames, capacity);
      expect(band.geometry.getIndex()).toBe(index);
      expect(trail.activeCount()).toBe(rows);
      expect(band.geometry.drawRange.count).toBe((rows - 1) * 12);
      const drawn = drawnVertices(band.geometry);
      expect(drawn.size).toBe(rows * 3);
      for (let row = 0; row < rows; row++) {
        const left = row * 3;
        const middle = left + 1;
        const right = left + 2;
        const lateral = (frames - 1 - row) / 8;
        for (const vertex of [left, middle, right]) {
          expect(drawn.has(vertex)).toBe(true);
          expect(positions.getY(vertex)).toBeCloseTo(JUICE.trailY);
          expect(positions.getZ(vertex)).toBeCloseTo(row * speed * TIMESTEP);
        }
        expect(positions.getX(left)).toBeCloseTo(lateral - width / 2);
        expect(positions.getX(middle)).toBeCloseTo(lateral);
        expect(positions.getX(right)).toBeCloseTo(lateral + width / 2);
        for (const edge of [left, right]) {
          expect([colors.getX(edge), colors.getY(edge), colors.getZ(edge)]).toEqual([0, 0, 0]);
        }
        expect(colors.getZ(middle)).toBeGreaterThan(0);
        if (row > 0) expect(colors.getZ(middle)).toBeLessThan(colors.getZ(middle - 3));
      }
    }
  }
});

it('NEONDRIFT-T120 the trail shows at every speed, also in the Daily', () => {
  for (const speed of [VEHICLE.startSpeed, SLALOM.constantSpeed]) {
    const { band, colors, advance } = setup();
    advance(0, speed, 2);
    expect(band.visible).toBe(true);
    expect(band.geometry.drawRange.count).toBe(12);
    advance(0, speed, FRAMES_PER_SECOND - 2);
    const cruise = colors.getZ(1);
    expect(cruise).toBeGreaterThanOrEqual(0.2);
    expect(cruise).toBeCloseTo(JUICE.trailCruiseOpacity);
    advance(0, VEHICLE.maxSpeedCap, FRAMES_PER_SECOND);
    expect(colors.getZ(1)).toBeGreaterThan(cruise);
    expect(colors.getZ(1)).toBeCloseTo(JUICE.trailMaxOpacity);
  }
});

it('NEONDRIFT-T120 a new run starts without the trail of the last one', () => {
  for (const stoppedFrames of [1, FRAMES_PER_SECOND]) {
    const { band, positions, advance } = setup();
    advance(8, VEHICLE.startSpeed, FRAMES_PER_SECOND);
    advance(8, 0, stoppedFrames);
    advance(-3, VEHICLE.startSpeed, 1);
    expect(band.geometry.drawRange.count).toBe(0);
    advance(-3, VEHICLE.startSpeed, 4);
    expect(band.visible).toBe(true);
    expect(band.geometry.drawRange.count).toBe(4 * 12);
    for (const vertex of drawnVertices(band.geometry)) {
      if (vertex % 3 === 1) expect(positions.getX(vertex)).toBe(-3);
    }
  }
});

it('NEONDRIFT-T120 the trail is gone when the car stands still', () => {
  const { trail, band, colors, advance } = setup();
  advance(0, VEHICLE.maxSpeedCap, FRAMES_PER_SECOND);
  const movingBrightness = colors.getZ(1);
  advance(0, 0, 1);
  expect(band.visible).toBe(true);
  expect(colors.getZ(1)).toBeLessThan(movingBrightness);
  advance(0, 0, FRAMES_PER_SECOND - 1);
  expect(band.visible).toBe(false);
  expect(band.geometry.drawRange.count).toBe(0);
  expect(trail.activeCount()).toBe(0);
});

it('NEONDRIFT-T120 the trail has the color the player chose', () => {
  const { trail, colors, advance } = setup();
  const equipped = COSMETICS.filter((item) => item.slot === 'trail').map((item) => item.color);
  for (const hex of [...equipped, null]) {
    trail.setColor(hex);
    advance(0, SLALOM.constantSpeed, FRAMES_PER_SECOND);
    const expected = new THREE.Color(hex ?? JUICE.trailColor).multiplyScalar(JUICE.trailCruiseOpacity);
    expect(colors.getX(1)).toBeCloseTo(expected.r);
    expect(colors.getY(1)).toBeCloseTo(expected.g);
    expect(colors.getZ(1)).toBeCloseTo(expected.b);
  }
});
