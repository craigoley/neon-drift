import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { CARS, CAR_VIS, COSMETICS, JUICE, TIMESTEP } from '../../utils/constants';
import { Rng } from '../../utils/rng';
import { CrashShards } from '../CrashShards';

type ShardMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

function setup() {
  const scene = new THREE.Scene();
  const shards = new CrashShards(scene);
  expect(scene.children).toHaveLength(1);
  const mesh = scene.children[0] as ShardMesh;
  expect(mesh).toBeInstanceOf(THREE.InstancedMesh);
  return { shards, mesh };
}

function matrices(mesh: ShardMesh): THREE.Matrix4[] {
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    return matrix;
  });
}

function vertices(mesh: ShardMesh, matrix: THREE.Matrix4): THREE.Vector3[] {
  const positions = mesh.geometry.getAttribute('position');
  return Array.from({ length: positions.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(matrix),
  );
}

function expectInsideCar(mesh: ShardMesh, lateral: number): void {
  const bounds = new THREE.Box3();
  for (const matrix of matrices(mesh)) {
    for (const vertex of vertices(mesh, matrix)) {
      bounds.expandByPoint(vertex);
    }
  }
  expect(bounds.min.x).toBeGreaterThanOrEqual(lateral - CAR_VIS.width / 2);
  expect(bounds.max.x).toBeLessThanOrEqual(lateral + CAR_VIS.width / 2);
  expect(bounds.min.y).toBeGreaterThanOrEqual(0);
  expect(bounds.max.y).toBeLessThanOrEqual(CAR_VIS.height);
  expect(bounds.min.z).toBeGreaterThanOrEqual(-CAR_VIS.length / 2);
  expect(bounds.max.z).toBeLessThanOrEqual(CAR_VIS.length / 2);
}

function colorsIn(mesh: ShardMesh): number[] {
  const color = new THREE.Color();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getColorAt(i, color);
    return color.getHex();
  });
}

function span(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

const { body, glow, accent } = CARS[0].cosmetic;
const stockColors = [body, glow, accent];

afterEach(() => vi.restoreAllMocks());

it('NEONDRIFT-T123 the car breaks into pieces in its own colors', () => {
  const rng = new Rng(123);
  vi.spyOn(Math, 'random').mockImplementation(() => rng.next());
  const boughtGlow = COSMETICS.find((cosmetic) => cosmetic.slot === 'glow' && cosmetic.color !== glow)!;
  const palettes = [
    ...CARS.map(({ cosmetic }) => [cosmetic.body, cosmetic.glow, cosmetic.accent]),
    [body, boughtGlow.color, accent],
  ];
  const { shards, mesh } = setup();
  const colorBuffer = mesh.instanceColor;
  expect(colorBuffer?.count).toBe(JUICE.shardCount);
  expect(mesh.visible).toBe(false);
  expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
  expect(mesh.material).toMatchObject({ side: THREE.DoubleSide, transparent: true, fog: false, depthWrite: false });
  expect(mesh.count).toBe(JUICE.shardCount);
  const triangle = vertices(mesh, new THREE.Matrix4());
  expect(triangle).toHaveLength(3);
  for (let i = 0; i < triangle.length; i++) {
    expect(triangle[i].distanceTo(triangle[(i + 1) % triangle.length])).toBeCloseTo(JUICE.shardSize);
  }

  const lateral = -3;
  for (const colors of palettes) {
    shards.burst(lateral, colors, false);
    expect(mesh.visible).toBe(true);
    expect(mesh.instanceColor).toBe(colorBuffer);
    expect(colorsIn(mesh)).toEqual(Array.from({ length: mesh.count }, (_, i) => colors[i % colors.length]));
    expectInsideCar(mesh, lateral);
    for (let frame = 0; frame < 12; frame++) shards.update(TIMESTEP);
    const flying = matrices(mesh);
    expect(span(flying.map(({ elements }) => elements[12]))).toBeGreaterThan(CAR_VIS.width);
    expect(span(flying.map(({ elements }) => elements[14]))).toBeGreaterThan(CAR_VIS.length);
  }
});

it('NEONDRIFT-T123 the pieces land on the road and are gone when their time is over', () => {
  const rng = new Rng(123);
  vi.spyOn(Math, 'random').mockImplementation(() => rng.next());
  const { shards, mesh } = setup();
  shards.burst(2, stockColors, false);

  const landed = new Map<number, THREE.Matrix4>();
  const movedAfterLanding = new Set<number>();
  let lowestVertex = Infinity;
  const frames = Math.ceil(JUICE.shardLifetime / TIMESTEP);
  const tolerance = 1e-6; // instance matrices and geometry vertices use Float32
  for (let frame = 1; frame <= frames; frame++) {
    const before = mesh.material.opacity;
    shards.update(TIMESTEP);
    expect(mesh.material.opacity).toBeLessThan(before);
    expect(mesh.visible).toBe(frame < frames);
    matrices(mesh).forEach((matrix, i) => {
      const lowest = Math.min(...vertices(mesh, matrix).map(({ y }) => y));
      lowestVertex = Math.min(lowestVertex, lowest);
      const landing = landed.get(i);
      if (landing) {
        if (!matrix.equals(landing)) movedAfterLanding.add(i);
      } else if (lowest < tolerance && frame < frames - 1) {
        landed.set(i, matrix);
      }
    });
  }
  expect(lowestVertex).toBeGreaterThanOrEqual(-tolerance);
  expect(landed.size).toBeGreaterThan(0);
  expect(movedAfterLanding.size).toBe(0);
  expect(mesh.material.opacity).toBe(0);

  const nextLateral = -5;
  shards.burst(nextLateral, stockColors, false);
  expect(mesh.visible).toBe(true);
  expect(mesh.material.opacity).toBe(1);
  expectInsideCar(mesh, nextLateral);
  shards.clear();
  shards.update(TIMESTEP);
  expect(mesh.visible).toBe(false);
});

it('NEONDRIFT-T123 with less motion the pieces do not turn and stay close', () => {
  const random = vi.spyOn(Math, 'random');
  function fly(lessMotion: boolean) {
    const rng = new Rng(123);
    random.mockImplementation(() => rng.next());
    const { shards, mesh } = setup();
    shards.burst(0, stockColors, lessMotion);
    const start = matrices(mesh);
    for (let frame = 0; frame < 12; frame++) shards.update(TIMESTEP);
    const flying = matrices(mesh);
    const rotation = (matrix: THREE.Matrix4) => new THREE.Matrix4().extractRotation(matrix);
    return {
      start,
      turned: flying.map((matrix, i) => !rotation(matrix).equals(rotation(start[i]))),
      reach: Math.max(...flying.map(({ elements }) => Math.abs(elements[12]))),
      colors: colorsIn(mesh),
    };
  }

  const normal = fly(false);
  const reduced = fly(true);
  expect(reduced.start).toEqual(normal.start);
  expect(normal.turned).toContain(true);
  expect(reduced.turned).not.toContain(true);
  expect(reduced.reach).toBeLessThan(normal.reach / 2);
  expect(reduced.colors).toEqual(normal.colors);
});
