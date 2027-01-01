import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createTrafficState } from '../../game/Traffic';
import { GATE, OBSTACLE_DEFS, ObstacleKind, RAMP, ROAD, TRAFFIC, TRAFFIC_VIS as S } from '../../utils/constants';
import { TrafficRenderer } from '../TrafficRenderer';

function setup() {
  const scene = new THREE.Scene();
  const renderer = new TrafficRenderer(scene);
  const meshes = scene.children.filter(child => child instanceof THREE.InstancedMesh);
  const [barrier, van, car, gate, ramp] = meshes;
  const traffic = createTrafficState();
  return { renderer, meshes, barrier, van, car, gate, ramp, traffic };
}

function instances(mesh: THREE.InstancedMesh) {
  const matrix = new THREE.Matrix4();
  const active = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    const size = new THREE.Vector3().setFromMatrixScale(matrix);
    if (size.lengthSq() === 0) continue;
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    const color = new THREE.Color();
    mesh.getColorAt(i, color);
    active.push({ position, size, color });
  }
  return active;
}

function triangles(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const color = geometry.getAttribute('color');
  const faces = [];
  for (let i = 0; i < position.count; i += 3) {
    const vertices = [i, i + 1, i + 2].map(index => new THREE.Vector3().fromBufferAttribute(position, index));
    const triangle = new THREE.Triangle(...vertices);
    faces.push({ triangle, vertices, shade: color.getX(i) });
  }
  return faces;
}

function bounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  geometry.computeBoundingBox();
  return geometry.boundingBox!;
}

it('NEONDRIFT-T122 rolling traffic is a van or a car and a standing obstacle is a barrier', () => {
  const { renderer, barrier, van, car, traffic } = setup();
  expect(van.visible).toBe(false);
  expect(barrier.visible).toBe(false);

  const slots = [
    { kind: ObstacleKind.Static, speed: 30, lateral: -3, distance: 150 },
    { kind: ObstacleKind.Static, speed: 0, lateral: -1, distance: 160 },
    { kind: ObstacleKind.Mover, speed: 30, lateral: 1, distance: 170 },
    { kind: ObstacleKind.Mover, speed: 0, lateral: 3, distance: 180 },
  ];
  slots.forEach((slot, i) => Object.assign(traffic.pool[i], slot, { active: true }));
  const playerDistance = 100;
  renderer.sync(traffic, playerDistance);

  expect(van.count).toBe(TRAFFIC.poolSize);
  for (const [mesh, expectedSlots] of [[van, [slots[0]]], [barrier, [slots[1]]], [car, slots.slice(2)]] as const) {
    expect(mesh.visible).toBe(true);
    const active = instances(mesh);
    expect(active).toHaveLength(expectedSlots.length);
    expectedSlots.forEach((slot, i) => {
      const { position, color } = active[i];
      expect(position.x).toBe(slot.lateral);
      expect(position.y).toBeCloseTo(S.meshY);
      expect(position.z).toBe(playerDistance - slot.distance);
      expect(color.getHex()).toBe(OBSTACLE_DEFS[slot.kind].color);
    });
  }

  traffic.pool[0].active = false;
  traffic.pool[1].active = false;
  renderer.sync(traffic, playerDistance);
  for (const mesh of [van, barrier]) {
    expect(mesh.visible).toBe(false);
    expect(instances(mesh)).toHaveLength(0);
  }
  expect(instances(car)).toHaveLength(2);
});

it('NEONDRIFT-T122 a van and a car have wheels, windows and two tail lights', () => {
  const { van, car } = setup();
  for (const { geometry } of [van, car]) {
    const faces = triangles(geometry);
    expect(faces.every(({ shade }) => shade >= 0 && shade <= 1)).toBe(true);
    const contact = faces.filter(({ shade }) => shade < 0.5).flatMap(({ vertices }) => vertices)
      .filter(vertex => vertex.y === -0.5);
    for (const x of [-0.5, 0.5]) {
      for (const side of [-1, 1]) {
        expect(contact.some(vertex => vertex.x === x && vertex.z * side > 0)).toBe(true);
      }
    }

    const upperGlass = faces.filter(({ vertices, shade }) => shade < 0.5 && vertices.every(vertex => vertex.y > 0));
    const normals = upperGlass.map(({ triangle }) => triangle.getNormal(new THREE.Vector3()));
    expect(normals.some(normal => normal.z === 1)).toBe(true);
    if (geometry === car.geometry) {
      expect(normals.some(normal => normal.z === -1)).toBe(true);
      expect(normals.some(normal => normal.x === 1)).toBe(true);
      expect(normals.some(normal => normal.x === -1)).toBe(true);
    }

    const lamps = faces.filter(({ vertices, shade }) => shade === 1 && vertices.every(vertex => vertex.z === 0.5));
    expect(lamps).toHaveLength(4); // Two triangles per lamp.
    for (const side of [-1, 1]) {
      expect(lamps.filter(({ vertices }) => vertices.every(vertex => vertex.x * side > 0 && vertex.y < 0))).toHaveLength(2);
    }
  }
  expect(bounds(van.geometry).max.y).toBeGreaterThan(bounds(car.geometry).max.y);
  expect(van.geometry.getAttribute('position').array).not.toEqual(car.geometry.getAttribute('position').array);
});

it('NEONDRIFT-T122 traffic stays loud against the road', () => {
  const { renderer, meshes, traffic } = setup();
  for (const [kind, vehicle] of [[ObstacleKind.Static, 'van'], [ObstacleKind.Mover, 'car']] as const) {
    Object.assign(traffic.pool[0], { active: true, kind, speed: 30, distance: 150 });
    renderer.sync(traffic, 100);
    const drawn = meshes.filter(mesh => mesh.visible).flatMap(mesh =>
      instances(mesh).map(({ size, color }) => ({ geometry: mesh.geometry, size, color })),
    );
    expect(drawn).toHaveLength(1);
    const [{ geometry, size, color }] = drawn;
    expect(color.getHex(), `${vehicle} danger color`).toBe(OBSTACLE_DEFS[kind].color);

    let visibleArea = 0;
    let darkArea = 0;
    for (const { triangle, vertices, shade } of triangles(geometry)) {
      vertices.forEach(vertex => vertex.multiply(size));
      const normal = triangle.getNormal(new THREE.Vector3());
      if (normal.y <= 0 && normal.z <= 0) continue;
      const area = triangle.getArea();
      visibleArea += area;
      if (shade < 0.5) darkArea += area;
    }
    const darkShare = darkArea / visibleArea;
    // A shape with no dark details would pass the upper bound alone.
    expect.soft(darkShare, `${vehicle} dark area share`).toBeGreaterThan(0);
    expect.soft(darkShare, `${vehicle} dark area share`).toBeLessThan(1 / 3);
  }
});

it('NEONDRIFT-T122 traffic is as wide and as long as the box it collides with', () => {
  const { renderer, van, car, traffic } = setup();
  Object.assign(traffic.pool[0], { active: true, kind: ObstacleKind.Static, speed: 30, lateral: 2, distance: 150 });
  Object.assign(traffic.pool[1], { active: true, kind: ObstacleKind.Mover, speed: 30, lateral: -2, distance: 175 });
  renderer.sync(traffic, 100);

  for (const mesh of [van, car]) {
    const box = bounds(mesh.geometry);
    expect([box.min.x, box.max.x, box.min.z, box.max.z]).toEqual([-0.5, 0.5, -0.5, 0.5]);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.max.y).toBeLessThanOrEqual(0.5);

    const transform = new THREE.Matrix4();
    mesh.getMatrixAt(0, transform);
    const size = box.clone().applyMatrix4(transform).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(TRAFFIC.halfWidth * 2);
    expect(size.z).toBeCloseTo(TRAFFIC.halfLength * 2);
  }
});

it('NEONDRIFT-T122 gates, ramps and plain boxes are drawn as before', () => {
  const { renderer, meshes, gate, ramp, traffic } = setup();
  const opening = 2;
  const gateX = 1;
  const roadCenter = 2;
  Object.assign(traffic.pool[0], {
    active: true, kind: ObstacleKind.Gate, lateral: gateX, laneOffset: gateX - roadCenter, openingHalfWidth: opening, distance: 140,
  });
  Object.assign(traffic.pool[1], { active: true, kind: ObstacleKind.Ramp, lateral: 4, distance: 160 });
  renderer.sync(traffic, 100);

  const bars = instances(gate);
  expect(bars).toHaveLength(2);
  const edges = [[roadCenter - ROAD.halfWidth, gateX - opening], [gateX + opening, roadCenter + ROAD.halfWidth]];
  bars.forEach(({ position, size }, i) => {
    const [left, right] = edges[i];
    expect(position.x).toBeCloseTo((left + right) / 2);
    expect(position.y).toBeCloseTo(S.gateY);
    expect(position.z).toBe(-40);
    expect(size.x).toBeCloseTo(right - left);
    expect(size.y).toBeCloseTo(S.gateHeight);
    expect(size.z).toBeCloseTo(GATE.halfLength * 2);
  });
  const tops = triangles(gate.geometry).flatMap(({ vertices }) => vertices).filter(vertex => vertex.y === 0.5);
  expect(tops.length).toBeGreaterThan(0);
  expect(Math.max(...tops.map(vertex => Math.abs(vertex.x)))).toBeCloseTo(S.postCapHalf);

  const wedges = instances(ramp);
  expect(wedges).toHaveLength(1);
  const [{ position, size }] = wedges;
  expect(position.toArray()).toEqual([4, S.rampY, -60]);
  expect(size.x).toBeCloseTo(RAMP.halfWidth * 2);
  expect(size.y).toBeCloseTo(S.rampHeight);
  expect(size.z).toBeCloseTo(RAMP.halfLength * 2);
  const wedge = triangles(ramp.geometry).flatMap(({ vertices }) => vertices);
  expect(Math.max(...wedge.filter(vertex => vertex.z === 0.5).map(vertex => vertex.y))).toBeCloseTo(S.rampLipY);
  expect(Math.max(...wedge.filter(vertex => vertex.z === -0.5).map(vertex => vertex.y))).toBe(0.5);

  const detailed = meshes.map(mesh => mesh.geometry);
  expect(new Set(detailed).size).toBe(5);
  renderer.setDetail(false);
  const box = meshes[0].geometry;
  expect(meshes.every(mesh => mesh.geometry === box)).toBe(true);
  expect(bounds(box).min.toArray()).toEqual([-0.5, -0.5, -0.5]);
  expect(bounds(box).max.toArray()).toEqual([0.5, 0.5, 0.5]);
  expect(triangles(box)).toHaveLength(12);
  renderer.setDetail(true);
  meshes.forEach((mesh, i) => expect(mesh.geometry).toBe(detailed[i]));

  const tint = new THREE.Color(0xffdcf5);
  renderer.setTint(tint);
  for (const mesh of meshes) {
    expect(mesh.material).toBe(meshes[0].material);
    expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect((mesh.material as THREE.MeshBasicMaterial).color.equals(tint)).toBe(true);
  }
});
