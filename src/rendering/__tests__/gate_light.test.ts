import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createTrafficState } from '../../game/Traffic';
import { GATE, GATE_LIGHT, ObstacleKind, ROAD, TRAFFIC } from '../../utils/constants';
import { GateLight } from '../GateLight';

function setup() {
  const scene = new THREE.Scene();
  const light = new GateLight(scene);
  expect(scene.children).toHaveLength(1);
  const mesh = scene.children[0] as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
  expect(mesh.visible).toBe(false);
  return { light, mesh, traffic: createTrafficState() };
}

it('NEONDRIFT-T124 the light is as wide as the gap and leads into it', () => {
  const { light, mesh, traffic } = setup();
  const playerDistance = 100;
  const openingHalfWidth = GATE.openingHalfWidthMin;
  const edgeOffset = ROAD.halfWidth - openingHalfWidth;
  const gates = [
    { distance: 160, lateral: -1.5, laneOffset: -2, openingHalfWidth: GATE.openingHalfWidthMax },
    // The right edge of this opening meets the road edge, so there is no right wall.
    { distance: 246, lateral: edgeOffset, laneOffset: edgeOffset, openingHalfWidth },
  ];
  gates.forEach((gate, i) => Object.assign(traffic.pool[i], gate, { active: true, kind: ObstacleKind.Gate }));
  light.sync(traffic, playerDistance);

  expect(mesh.visible).toBe(true);
  expect(mesh.count).toBe(TRAFFIC.poolSize);
  const matrix = new THREE.Matrix4();
  const positions = mesh.geometry.getAttribute('position');
  gates.forEach((gate, i) => {
    mesh.getMatrixAt(i, matrix);
    const points = Array.from({ length: positions.count }, (_, j) =>
      new THREE.Vector3().fromBufferAttribute(positions, j).applyMatrix4(matrix));
    const bounds = new THREE.Box3().setFromPoints(points);
    const z = playerDistance - gate.distance;
    expect(bounds.min.x).toBeCloseTo(gate.lateral - gate.openingHalfWidth);
    expect(bounds.max.x).toBeCloseTo(gate.lateral + gate.openingHalfWidth);
    expect((bounds.max.x + bounds.min.x) / 2).toBeCloseTo(gate.lateral);
    expect(bounds.min.y).toBeCloseTo(GATE_LIGHT.y);
    expect(bounds.max.y).toBeCloseTo(GATE_LIGHT.y);
    expect(bounds.min.z).toBeCloseTo(z - GATE.halfLength);
    expect(bounds.max.z).toBeCloseTo(z + GATE.halfLength + GATE_LIGHT.length);
  });
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  mesh.getMatrixAt(gates.length, matrix);
  expect(matrix.equals(hidden)).toBe(true);

  light.sync(traffic, gates[1].distance + GATE.halfLength + 1);
  expect(mesh.visible).toBe(false);
  for (const gate of traffic.pool) gate.active = false;
  light.sync(traffic, playerDistance);
  expect(mesh.visible).toBe(false);
  mesh.getMatrixAt(0, matrix);
  expect(matrix.equals(hidden)).toBe(true);
});

it('NEONDRIFT-T124 the light is strongest in the middle of the gap and fades toward the car', () => {
  const { mesh } = setup();
  const positions = mesh.geometry.getAttribute('position');
  const colors = mesh.geometry.getAttribute('color');
  const rows = new Map<number, { x: number; shade: number }[]>();
  for (let i = 0; i < positions.count; i++) {
    const z = positions.getZ(i);
    const shade = colors.getX(i);
    expect(colors.getY(i)).toBe(shade);
    expect(colors.getZ(i)).toBe(shade);
    if (!rows.has(z)) rows.set(z, []);
    rows.get(z)!.push({ x: positions.getX(i), shade });
  }

  expect(rows.size).toBeGreaterThanOrEqual(3);
  let previous = 1;
  const ordered = [...rows].sort(([a], [b]) => a - b);
  for (const [z, columns] of ordered) {
    const left = columns.find(({ x }) => x === -0.5)!.shade;
    const middle = columns.find(({ x }) => x === 0)!.shade;
    const right = columns.find(({ x }) => x === 0.5)!.shade;
    expect(middle).toBeLessThanOrEqual(previous);
    expect(left).toBeCloseTo(middle * GATE_LIGHT.edgeShare);
    expect(right).toBeCloseTo(middle * GATE_LIGHT.edgeShare);
    if (z === ordered.at(-1)![0]) {
      expect([left, middle, right]).toEqual([0, 0, 0]);
    } else {
      expect(middle).toBeGreaterThan(Math.max(left, right));
    }
    if (z <= GATE.halfLength + Number.EPSILON) expect(middle).toBe(1);
    previous = middle;
  }
});

it('NEONDRIFT-T124 the light of a far gate comes up slowly', () => {
  const { light, mesh, traffic } = setup();
  const { showFrom, fullFrom, color, strength } = GATE_LIGHT;
  const firstDistance = showFrom + 50;
  Object.assign(traffic.pool[0], {
    active: true, kind: ObstacleKind.Gate, openingHalfWidth: GATE.openingHalfWidthMin, distance: firstDistance,
  });
  const full = new THREE.Color(color).multiplyScalar(strength);
  const tint = new THREE.Color();
  const step = 2;
  let previous = 0;
  for (let ahead = firstDistance; ahead >= 20; ahead -= step) {
    light.sync(traffic, firstDistance - ahead);
    mesh.getColorAt(0, tint);
    if (ahead >= showFrom) {
      expect(tint.toArray()).toEqual([0, 0, 0]);
      expect(mesh.visible).toBe(false);
    } else {
      expect(mesh.visible).toBe(true);
    }
    expect(tint.g).toBeGreaterThanOrEqual(previous);
    expect(tint.g - previous).toBeLessThanOrEqual(full.g * step / (showFrom - fullFrom) + 1e-6);
    if (ahead <= fullFrom) {
      expect(tint.r).toBeCloseTo(full.r);
      expect(tint.g).toBeCloseTo(full.g);
      expect(tint.b).toBeCloseTo(full.b);
    }
    previous = tint.g;
  }
});

it('NEONDRIFT-T124 only a gate lights the road', () => {
  const { light, mesh, traffic } = setup();
  const kinds = [ObstacleKind.Static, ObstacleKind.Mover, ObstacleKind.Ramp];
  kinds.forEach((kind, i) => Object.assign(traffic.pool[i], { active: true, kind, distance: 60 }));
  const before = structuredClone(traffic);
  light.sync(traffic, 0);

  expect(mesh.visible).toBe(false);
  const matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    expect(matrix.equals(hidden)).toBe(true);
  }
  expect(traffic).toEqual(before);
});
