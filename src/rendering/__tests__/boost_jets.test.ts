import { Group, Mesh, MeshBasicMaterial, Scene } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createGameState, type GameState, returnToMenu, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { roadCenterAt } from '../../game/Road';
import { createVehicleState } from '../../game/Vehicle';
import {
  BASE_HANDLING, BOOST_JETS, CAR_VIS, CARS, carShape, ObstacleKind, PowerupKind, RAMP, RIVAL_FADE, TIMESTEP,
} from '../../utils/constants';
import { VehicleRenderer } from '../VehicleRenderer';

const boostFrames = Math.ceil(RAMP.boostDuration / TIMESTEP) + 1;

function plantRamp(game: GameState): void {
  Object.assign(game.traffic.pool[0], {
    active: true,
    kind: ObstacleKind.Ramp,
    consumed: false,
    passed: false,
    sway: 0,
    speed: 0,
    laneOffset: -roadCenterAt(game.seed, game.distance),
    distance: game.distance,
  });
}

function plantArrow(game: GameState): void {
  const pickup = game.powerups.pool[0];
  pickup.active = true;
  pickup.kind = PowerupKind.ScoreBoost;
  pickup.distance = game.distance + game.vehicle.speed * TIMESTEP;
  pickup.laneOffset = game.vehicle.lateral - roadCenterAt(game.seed, pickup.distance);
}

function startRace(): GameState {
  return startRun(createGameState(3), BASE_HANDLING, undefined, undefined, undefined, undefined, undefined, true);
}

function jetsOf(renderer: VehicleRenderer) {
  const group = renderer.group.children[renderer.group.children.length - 1];
  const mesh = group.children[0];
  if (!(group instanceof Group) || !(mesh instanceof Mesh)) throw new Error('Expected the jets last');
  return { group, mesh, material: mesh.material as MeshBasicMaterial };
}

function chassisOf(renderer: VehicleRenderer) {
  const chassis = renderer.group.children.find((child) => child instanceof Group);
  if (!chassis) throw new Error('Expected a chassis');
  return chassis;
}

/** Drive one boost from its first step to its end and check the jets in every picture. */
function driveBoost(game: GameState, renderer: VehicleRenderer, expectedTimer: number): void {
  const { group, mesh } = jetsOf(renderer);
  const chassis = chassisOf(renderer);
  const intent = createIntent();
  let sawFull = false;
  let sawEnd = false;
  for (let frame = 0; frame < boostFrames + 2; frame++) {
    update(game, intent, TIMESTEP);
    renderer.sync(game.vehicle);
    const timer = game.vehicle.boostTimer;
    if (frame === 0) {
      expect(timer).toBe(expectedTimer);
      expect(group.visible).toBe(true);
      expect(mesh.scale.z).toBe(1);
    }
    expect(group.visible).toBe(timer > 0);
    expect(mesh.scale.z).toBeLessThanOrEqual(1);
    if (timer >= BOOST_JETS.fadeSeconds) {
      expect(mesh.scale.z).toBe(1);
      sawFull = true;
    }
    if (timer > 0 && timer < BOOST_JETS.fadeSeconds) expect(mesh.scale.z).toBeLessThan(1);
    expect(group.position.toArray()).toEqual(chassis.position.toArray());
    expect(group.rotation.toArray()).toEqual(chassis.rotation.toArray());
    if (timer === 0) sawEnd = true;
  }
  expect(sawFull).toBe(true);
  expect(sawEnd).toBe(true);
  expect(group.visible).toBe(false);
}

afterEach(() => vi.unstubAllGlobals());

it('NEONDRIFT-T131 a boost lights two jets behind the car until it ends', () => {
  const run = startRun(createGameState(3));
  const renderer = new VehicleRenderer(new Scene(), CARS[0], 'hero');
  expect(jetsOf(renderer).group.visible).toBe(false);
  plantRamp(run);
  driveBoost(run, renderer, RAMP.boostDuration);
  // A second ramp makes them full again.
  plantRamp(run);
  driveBoost(run, renderer, RAMP.boostDuration);

  // In the hop the jets have the height and the pitch of the chassis.
  plantRamp(run);
  update(run, createIntent(), TIMESTEP);
  for (let frame = 0; frame < 10; frame++) {
    update(run, createIntent(), TIMESTEP);
    renderer.sync(run.vehicle);
  }
  const chassis = chassisOf(renderer);
  const { group } = jetsOf(renderer);
  expect(chassis.position.y).toBeGreaterThan(0);
  expect(chassis.rotation.x).not.toBe(0);
  expect(group.position.y).toBe(chassis.position.y);
  expect(group.rotation.x).toBe(chassis.rotation.x);

  // A race car lights up over an arrow.
  const race = startRace();
  const rival = new VehicleRenderer(new Scene(), CARS[1], 'simple');
  plantArrow(race);
  driveBoost(race, rival, 1);

  // With less motion the jets burn the same.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  const calm = new VehicleRenderer(new Scene(), CARS[0], 'hero');
  const calmRun = startRun(createGameState(3));
  plantRamp(calmRun);
  driveBoost(calmRun, calm, RAMP.boostDuration);
});

it('NEONDRIFT-T131 the jets of every car start at its tail and point back', () => {
  for (const detail of ['hero', 'simple'] as const) {
    for (const car of CARS) {
      const renderer = new VehicleRenderer(new Scene(), CARS[0], detail);
      // Fit each car twice: as built, and after applyCar() from another car.
      for (const fitted of [car, CARS[(CARS.indexOf(car) + 1) % CARS.length], car]) {
        renderer.applyCar(fitted);
        const shape = carShape(fitted);
        const { mesh } = jetsOf(renderer);
        const tail = CAR_VIS.length * shape.lengthMul / 2;
        const halfWidth = CAR_VIS.width * shape.widthMul / 2;
        const positions = mesh.geometry.getAttribute('position');
        const colors = mesh.geometry.getAttribute('color');
        const sides = { left: 0, right: 0 };
        let tipLight = 0;
        let startLight = 0;
        let start = Infinity;
        let end = -Infinity;
        for (let vertex = 0; vertex < positions.count; vertex++) {
          const x = positions.getX(vertex);
          const y = positions.getY(vertex) + mesh.position.y;
          const z = positions.getZ(vertex) + mesh.position.z;
          expect(z, `${car.id} ${detail} ahead of the tail`).toBeGreaterThanOrEqual(tail - 1e-9);
          expect(Math.abs(x)).toBeLessThan(halfWidth);
          expect(y).toBeGreaterThan(0);
          if (x < 0) sides.left++;
          else sides.right++;
          start = Math.min(start, z);
          end = Math.max(end, z);
          const light = colors.getX(vertex);
          if (positions.getZ(vertex) === 0) startLight = Math.max(startLight, light);
          else tipLight = Math.max(tipLight, light);
        }
        expect(sides.left).toBe(sides.right);
        expect(sides.left).toBeGreaterThan(0);
        expect(start).toBeCloseTo(tail);
        expect(end).toBeCloseTo(tail + BOOST_JETS.length);
        expect(startLight).toBe(1);
        expect(tipLight).toBe(0);
      }
    }
  }
});

it('NEONDRIFT-T131 the jets of a see-through rival fade with it', () => {
  const renderer = new VehicleRenderer(new Scene(), CARS[0], 'simple');
  const { material } = jetsOf(renderer);
  expect(material.opacity).toBe(BOOST_JETS.opacity);
  renderer.setOpacity(RIVAL_FADE.minOpacity);
  expect(material.opacity).toBe(BOOST_JETS.opacity * RIVAL_FADE.minOpacity);
  renderer.setOpacity(1);
  expect(material.opacity).toBe(BOOST_JETS.opacity);
});

it('NEONDRIFT-T131 without a boost, and on the rival ghost, no jets show', () => {
  const renderer = new VehicleRenderer(new Scene(), CARS[0], 'hero');
  const { group } = jetsOf(renderer);
  const fresh = startRun(createGameState(3));
  renderer.sync(fresh.vehicle);
  expect(group.visible).toBe(false);

  plantRamp(fresh);
  update(fresh, createIntent(), TIMESTEP);
  renderer.sync(fresh.vehicle);
  expect(group.visible).toBe(true);
  const menu = returnToMenu(fresh);
  expect(menu.vehicle.boostTimer).toBe(0);
  renderer.sync(menu.vehicle);
  expect(group.visible).toBe(false);

  const ghost = new VehicleRenderer(new Scene(), CARS[0], 'simple');
  const ghostJets = jetsOf(ghost).group;
  ghost.makeGhost();
  expect(ghostJets.parent).toBeNull();
  const boosted = createVehicleState();
  boosted.boostTimer = RAMP.boostDuration;
  ghost.sync(boosted);
  expect(ghost.group.children).not.toContain(ghostJets);
  let jetMeshes = 0;
  ghost.group.traverse((object) => {
    if (object === ghostJets || object.parent === ghostJets) jetMeshes++;
  });
  expect(jetMeshes).toBe(0);
});
