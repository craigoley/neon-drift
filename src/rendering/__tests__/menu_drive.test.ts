import { expect, it } from 'vitest';
import * as THREE from 'three';
import { createGameState, Phase, returnToMenu, startRun } from '../../game/GameState';
import { roadCenterAt } from '../../game/Road';
import { BIOME_CYCLE, SCENERY, VEHICLE } from '../../utils/constants';
import { DrawnGame } from '../DrawnGame';
import { MenuDrive } from '../MenuDrive';
import { ParallaxScenery } from '../ParallaxScenery';

const SEED = 123;
const DT = 1 / 60;

function propMeshes(scene: THREE.Scene) {
  const meshes = scene.children.filter((child) => child instanceof THREE.InstancedMesh);
  const near = meshes.filter((mesh) => mesh.instanceMatrix.count === SCENERY.layers[0].count * 2);
  return { meshes, near };
}

it('NEONDRIFT-T121 the road moves behind the menu and the car stays in its middle', () => {
  const game = createGameState(SEED);
  const before = structuredClone(game);
  const drawn = new DrawnGame();
  const drive = new MenuDrive();
  const step = VEHICLE.startSpeed * DT;

  for (let frame = 1; frame <= 120; frame++) {
    drawn.draw(game, 1);
    drive.apply(drawn, game, DT, false);
    expect(drawn.distance).toBeCloseTo(frame * step, 10);
    expect(drawn.vehicle.lateral).toBe(roadCenterAt(game.seed, drawn.distance));
  }
  expect(structuredClone(game)).toEqual(before);

  startRun(game);
  drawn.draw(game, 1);
  drive.apply(drawn, game, DT, false);
  expect(drawn.distance).toBe(0);

  returnToMenu(game);
  const idle = structuredClone(game);
  drawn.draw(game, 1);
  drive.apply(drawn, game, DT, false);
  expect(drawn.distance).toBe(step);
  expect(drawn.vehicle.lateral).toBe(roadCenterAt(game.seed, step));
  expect(structuredClone(game)).toEqual(idle);
});

it('NEONDRIFT-T121 the roadside of the menu stays in the world of its colors', () => {
  const scene = new THREE.Scene();
  const scenery = new ParallaxScenery(scene);
  const { meshes, near } = propMeshes(scene);
  const game = returnToMenu(startRun(createGameState(SEED), undefined, 1));

  for (let halfSpan = 0; halfSpan <= 10; halfSpan++) {
    const distance = halfSpan * BIOME_CYCLE.span / 2;
    scenery.update(distance, roadCenterAt(game.seed, distance), game.startBiome, game.biome.from);
    expect(near.filter((mesh) => mesh.visible)).toEqual([near[0]]);
    expect(meshes.reduce((count, mesh) => count + mesh.count, 0)).toBe(scenery.activeCount);
  }
  scenery.dispose();
});

it('NEONDRIFT-T121 with less motion the road behind the menu stands still', () => {
  const game = createGameState(SEED);
  const drawn = new DrawnGame();
  const drive = new MenuDrive();

  for (const lessMotion of [true, false, true, false]) {
    drawn.draw(game, 1);
    drive.apply(drawn, game, DT, lessMotion);
    const distance = lessMotion ? 0 : VEHICLE.startSpeed * DT;
    expect(drawn.distance).toBe(distance);
    expect(drawn.vehicle.lateral).toBe(lessMotion ? game.vehicle.lateral : roadCenterAt(game.seed, distance));
  }
});

it('NEONDRIFT-T121 a run, a pause and a wipeout are drawn as before', () => {
  const game = startRun(createGameState(SEED), undefined, 1);
  const drawn = new DrawnGame();
  const drive = new MenuDrive();
  game.distance = 900;
  const roadCenter = roadCenterAt(game.seed, game.distance);
  game.vehicle.lateral = roadCenter + 1;

  for (const phase of [Phase.Playing, Phase.Paused, Phase.Crashed]) {
    game.phase = phase;
    drawn.draw(game, 1);
    const before = structuredClone(drawn);
    drive.apply(drawn, game, DT, false);
    expect(structuredClone(drawn)).toEqual(before);
  }

  const scene = new THREE.Scene();
  const scenery = new ParallaxScenery(scene);
  const { near } = propMeshes(scene);
  scenery.update(drawn.distance, roadCenter, game.startBiome);
  expect(near.filter((mesh) => mesh.visible)).toEqual([near[game.startBiome]]);
  scenery.dispose();
});
