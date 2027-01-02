import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createBiomeState, updateBiome } from '../../game/Biome';
import { createGameState, Phase, startRun } from '../../game/GameState';
import { roadCenterAt } from '../../game/Road';
import { BIOMES, BIOME_CYCLE, CAMERA, OBSTACLE_COLORS, PALETTE, ROAD, VEHICLE, WORLD_ARCH } from '../../utils/constants';
import { WorldArch } from '../WorldArch';

const { span } = BIOME_CYCLE;
const { showFrom, behind, halfWidth, postHeight, thickness } = WORLD_ARCH;

function setupArch() {
  const scene = new THREE.Scene();
  const arch = new WorldArch(scene);
  expect(scene.children).toHaveLength(1);
  const mesh = scene.children[0] as THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshBasicMaterial>;
  return { scene, arch, mesh };
}

it('NEONDRIFT-T130 an arch stands where the next world begins', () => {
  const { arch, mesh } = setupArch();
  const biome = createBiomeState();
  const borders = [span, 2 * span];
  const step = 5;

  for (let startBiome = 0; startBiome < BIOMES.length; startBiome++) {
    const game = startRun(createGameState(123 + startBiome), undefined, startBiome);
    const entrances: number[] = [];
    let wasVisible = false;
    for (let distance = 0; distance <= borders[1] + behind + step; distance += step) {
      arch.sync({ phase: game.phase, distance }, game.seed, game.startBiome);
      const border = borders.find((value) => distance > value - showFrom && distance <= value + behind);
      expect(mesh.visible).toBe(border !== undefined);
      if (mesh.visible && !wasVisible) entrances.push(distance);
      wasVisible = mesh.visible;
      if (border === undefined) continue;

      expect(mesh.position.x).toBe(roadCenterAt(game.seed, border));
      expect(mesh.position.z).toBeCloseTo(distance - border);
      const entered = updateBiome(biome, border + game.startBiome * span).from;
      expect(mesh.material.color.getHex()).toBe(WORLD_ARCH.colors[entered]);
    }
    expect(entrances).toEqual(borders.map((border) => border - showFrom + step));
  }
});

it('NEONDRIFT-T130 the arch leaves the road and the view over it free', () => {
  const { scene, arch, mesh } = setupArch();
  arch.sync({ phase: Phase.Playing, distance: span - showFrom / 2 }, 123, 0);
  expect(mesh.visible).toBe(true);
  scene.updateMatrixWorld();
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const hitsAt = (x: number, y: number) => {
    ray.ray.origin.set(mesh.position.x + x, y, 0);
    return ray.intersectObject(mesh).length;
  };

  const edge = ROAD.halfWidth + VEHICLE.halfWidth;
  const viewHeight = CAMERA.offsetUp + 2;
  const divisions = 24;
  for (let column = 0; column <= divisions; column++) {
    for (let row = 0; row <= divisions; row++) {
      const x = -edge + (2 * edge * column) / divisions;
      expect(hitsAt(x, (viewHeight * row) / divisions)).toBe(0);
    }
  }
  const post = halfWidth + thickness / 2;
  expect(hitsAt(-post, postHeight / 2)).toBeGreaterThan(0);
  expect(hitsAt(post, postHeight / 2)).toBeGreaterThan(0);
  expect(hitsAt(0, postHeight + post)).toBeGreaterThan(0);
});

it('NEONDRIFT-T130 no arch has the color of danger or of the player', () => {
  const { arch, mesh } = setupArch();
  const hue = (color: THREE.Color) => color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).h;
  const reserved = [OBSTACLE_COLORS.static, OBSTACLE_COLORS.mover, PALETTE.cyan]
    .map((color) => hue(new THREE.Color(color)));
  const colors = new Set<number>();
  for (let startBiome = 0; startBiome < BIOMES.length; startBiome++) {
    arch.sync({ phase: Phase.Playing, distance: span }, 123, startBiome);
    colors.add(mesh.material.color.getHex());
    for (const other of reserved) {
      const delta = Math.abs(hue(mesh.material.color) - other);
      expect(360 * Math.min(delta, 1 - delta)).toBeGreaterThan(25);
    }
  }
  expect(colors.size).toBe(BIOMES.length);
});

it('NEONDRIFT-T130 the menu and the start of a run show no arch', () => {
  const { arch, mesh } = setupArch();
  const distance = span - 1;
  arch.sync({ phase: Phase.Playing, distance }, 123, 0);
  expect(mesh.visible).toBe(true);
  const position = mesh.position.clone();
  for (const phase of [Phase.Paused, Phase.Crashed]) {
    arch.sync({ phase, distance }, 123, 0);
    expect(mesh.visible).toBe(true);
    expect(mesh.position).toEqual(position);
  }
  arch.sync({ phase: Phase.Menu, distance }, 123, 0);
  expect(mesh.visible).toBe(false);
  arch.sync({ phase: Phase.Playing, distance: 0 }, 123, 0);
  expect(mesh.visible).toBe(false);
});
