import { Group, Mesh, Scene } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createGameState, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { roadCenterAt } from '../../game/Road';
import { createVehicleState } from '../../game/Vehicle';
import { CAR_GEO, CAR_HOP, CAR_VIS, CARS, carShape, ObstacleKind, RAMP, TIMESTEP, TRAFFIC_VIS } from '../../utils/constants';
import { DrawnGame } from '../DrawnGame';
import { VehicleRenderer } from '../VehicleRenderer';
import { hopHeight, hopPitch } from '../carHop';

const hopFrames = Math.round(CAR_HOP.seconds / TIMESTEP);
const boostFrames = Math.ceil(RAMP.boostDuration / TIMESTEP) + 1;

function runWithRamp() {
  const game = startRun(createGameState(3));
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
  return game;
}

function makeRenderer(detail: 'hero' | 'simple' = 'hero') {
  const renderer = new VehicleRenderer(new Scene(), CARS[0], detail);
  const chassis = renderer.group.children.find((child) => child instanceof Group);
  const glow = renderer.group.children.find((child) => child instanceof Mesh);
  if (!chassis || !glow) throw new Error('Expected a chassis and ground glow');
  return { renderer, chassis, glow };
}

afterEach(() => vi.unstubAllGlobals());

it('NEONDRIFT-T118 a ramp lifts the car and sets it down again', () => {
  for (const offset of [0, -12]) {
    const { renderer, chassis, glow } = makeRenderer(offset === 0 ? 'hero' : 'simple');
    const game = runWithRamp();
    const intent = createIntent();
    const drawn = new DrawnGame();
    const draw = () => {
      drawn.draw(game, 0.5);
      renderer.sync(drawn.vehicle, offset);
      expect(renderer.group.position.z).toBe(offset);
      expect(renderer.group.position.y).toBe(0);
      expect(glow.position.y).toBe(CAR_GEO.groundGlow.y);
      expect(glow.rotation.x).toBe(-Math.PI / 2);
    };

    draw();
    expect(chassis.position.y).toBe(0);
    update(game, intent, TIMESTEP);
    expect(game.lastEvents.rampBoosts).toBe(1);
    expect(game.vehicle.boostTimer).toBe(RAMP.boostDuration);
    draw();
    expect(chassis.position.y).toBe(0);
    expect(chassis.rotation.x).toBe(0);

    for (let frame = 1; frame <= boostFrames; frame++) {
      drawn.before(game);
      update(game, intent, TIMESTEP);
      draw();
      if (frame === Math.round(hopFrames / 4)) expect(chassis.rotation.x).toBeGreaterThan(0);
      if (frame === hopFrames / 2) {
        expect(chassis.position.y).toBeCloseTo(CAR_HOP.height, 1);
        expect(chassis.rotation.x).toBeCloseTo(0);
      }
      if (frame === Math.round(3 * hopFrames / 4)) expect(chassis.rotation.x).toBeLessThan(0);
      if (frame >= hopFrames) {
        // Summing fixed steps can leave a roundoff-sized remainder at touchdown.
        expect(chassis.position.y).toBeCloseTo(0, 12);
        expect(chassis.rotation.x).toBeCloseTo(0, 12);
      }
    }
    expect(game.vehicle.boostTimer).toBe(0);
  }
});

it('NEONDRIFT-T118 a hopping car neither sinks into the road nor rises over the traffic', () => {
  const samples = 100;
  for (const car of CARS) {
    const halfLength = CAR_VIS.length * carShape(car).lengthMul / 2;
    for (let sample = 0; sample <= samples; sample++) {
      const progress = sample / samples;
      const height = hopHeight(progress);
      const endDrop = halfLength * Math.abs(Math.sin(hopPitch(progress)));
      expect(height, car.id).toBeGreaterThanOrEqual(endDrop);
      expect(height, car.id).toBeLessThan(TRAFFIC_VIS.meshHeight);
    }
  }
});

it('NEONDRIFT-T118 with less motion the car stays on the road', () => {
  const preference = { matches: true };
  const matchMedia = vi.fn(() => preference);
  vi.stubGlobal('window', { matchMedia });
  const { renderer, chassis } = makeRenderer();
  const game = runWithRamp();
  const intent = createIntent();

  for (let frame = 0; frame <= boostFrames; frame++) {
    update(game, intent, TIMESTEP);
    renderer.sync(game.vehicle);
    expect(chassis.position.y).toBe(0);
    expect(chassis.rotation.x).toBe(0);
    if (frame === hopFrames / 2) {
      preference.matches = false;
      renderer.sync(game.vehicle);
      expect(chassis.position.y).toBeCloseTo(CAR_HOP.height, 1);
      preference.matches = true;
      renderer.sync(game.vehicle);
      expect(chassis.position.y).toBe(0);
    }
  }
  expect(game.vehicle.boostTimer).toBe(0);
  expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)');
});

it('NEONDRIFT-T118 a car that takes no ramp is drawn as before', () => {
  const { renderer, chassis } = makeRenderer();
  const state = createVehicleState();
  state.lateral = 2;
  state.lateralVel = CAR_VIS.rollReference / 2;
  const offset = -12;
  for (const timer of [0, RAMP.boostDuration - CAR_HOP.seconds]) {
    state.boostTimer = timer;
    renderer.sync(state, offset);
    expect(renderer.group.position.toArray()).toEqual([state.lateral, 0, offset]);
    expect(chassis.position.y).toBe(0);
    expect(chassis.rotation.x).toBe(0);
    expect(chassis.rotation.z).toBe(-CAR_VIS.maxRoll / 2);
  }
});
