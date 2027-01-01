import { expect, it } from 'vitest';
import { createGameState, GameMode, pause, Phase, resume, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { grantPowerup, powerupSpawnInterval, updatePickups } from '../../game/Powerups';
import { updateTraffic } from '../../game/Traffic';
import { JUICE, PowerupKind, SLALOM, TIMESTEP, TRAFFIC } from '../../utils/constants';
import { DrawnGame } from '../DrawnGame';

const SEED = 123;

it('NEONDRIFT-T117 the drawn road advances by the same amount in every picture', () => {
  const schedules = [
    { frameTimes: [1 / 90], scale: 1 },
    { frameTimes: [1 / 144], scale: 1 },
    { frameTimes: [0.016, 0.0173], scale: 1 },
    { frameTimes: [1 / 60], scale: JUICE.slowmoScale },
  ];
  for (const { frameTimes, scale } of schedules) {
    const game = startRun(createGameState(SEED), undefined, 0, SEED, undefined, GameMode.DailySlalom);
    const drawn = new DrawnGame();
    const intent = createIntent();
    let elapsed = 0;
    let accumulator = 0;
    let previousDistance: number | undefined;
    for (let frame = 0; elapsed < 1; frame++) {
      const dt = frameTimes[frame % frameTimes.length];
      elapsed += dt;
      accumulator += dt * scale;
      while (accumulator >= TIMESTEP) {
        drawn.before(game);
        update(game, intent, TIMESTEP);
        accumulator -= TIMESTEP;
      }
      drawn.draw(game, accumulator / TIMESTEP);
      if (previousDistance !== undefined) {
        expect(drawn.distance - previousDistance).toBeCloseTo(SLALOM.constantSpeed * dt * scale, 10);
      }
      if (game.distance > 0) previousDistance = drawn.distance;
    }
    expect(game.phase).toBe(Phase.Playing);
    expect(drawn.distance).toBeCloseTo(SLALOM.constantSpeed * (elapsed * scale - TIMESTEP), 10);
  }
});

it('NEONDRIFT-T117 the car, the traffic and the pickups are drawn between two steps', () => {
  const game = startRun(createGameState(SEED));
  updateTraffic(game.traffic, game.rng, SEED, 0, TRAFFIC.baseSpawnInterval);
  const obstacle = game.traffic.pool[1]; // The first spawned car rolls forward.
  // Spawn a pickup and drive into magnet range to exercise both moving coordinates.
  updatePickups(game.powerups, SEED, 0, 0, powerupSpawnInterval(0));
  const pickup = game.powerups.pool[0];
  game.distance = pickup.distance - 10;
  grantPowerup(game.powerups.effects, PowerupKind.Magnet);
  const drawn = new DrawnGame();
  const beforeDistance = game.distance;
  const beforeVehicle = { ...game.vehicle };
  const beforeObstacle = { ...obstacle };
  const beforePickup = { ...pickup };
  drawn.before(game);
  update(game, { ...createIntent(), steer: 1 }, TIMESTEP);

  const positions = [
    [beforeDistance, game.distance, () => drawn.distance],
    [beforeVehicle.lateral, game.vehicle.lateral, () => drawn.vehicle.lateral],
    [beforeVehicle.lateralVel, game.vehicle.lateralVel, () => drawn.vehicle.lateralVel],
    [beforeObstacle.distance, obstacle.distance, () => drawn.traffic.pool[1].distance],
    [beforeObstacle.lateral, obstacle.lateral, () => drawn.traffic.pool[1].lateral],
    [beforePickup.distance, pickup.distance, () => drawn.powerups.pool[0].distance],
    [beforePickup.lateral, pickup.lateral, () => drawn.powerups.pool[0].lateral],
  ] as const;
  for (const share of [0, 0.5, 1]) {
    drawn.draw(game, share);
    for (const [before, now, read] of positions) {
      expect(before).not.toBe(now);
      expect(read()).toBeCloseTo(before * (1 - share) + now * share, 10);
    }
    expect(drawn.vehicle.speed).toBe(game.vehicle.speed);
    expect(drawn.traffic.pool[1].kind).toBe(obstacle.kind);
    expect(drawn.powerups.pool[0].laneOffset).toBe(pickup.laneOffset);
    expect(drawn.powerups.effects).toEqual(game.powerups.effects);
  }
});

it('NEONDRIFT-T117 a new run and a new obstacle are drawn where they are', () => {
  const game = startRun(createGameState(SEED));
  const drawn = new DrawnGame();
  game.phase = Phase.Crashed;
  game.distance = 5000;
  game.vehicle.lateral = 5;
  game.traffic.pool[0].distance += game.distance;
  drawn.before(game);

  startRun(game);
  drawn.draw(game, 0.3);
  expect(drawn.distance).toBe(game.distance);
  expect(drawn.vehicle).toEqual(game.vehicle);
  expect(drawn.traffic.pool[0]).toEqual(game.traffic.pool[0]);

  const slot = game.traffic.pool[0];
  const oldId = slot.id;
  game.distance = slot.distance + TRAFFIC.cullBehind;
  game.traffic.sinceSpawn = TRAFFIC.baseSpawnInterval;
  drawn.before(game);
  update(game, createIntent(), TIMESTEP);
  expect(slot.active).toBe(true);
  expect(slot.id).not.toBe(oldId);
  drawn.draw(game, 0.3);
  expect(drawn.traffic.pool[0]).toEqual(slot);
});

it('NEONDRIFT-T117 nothing moves back after a pause', () => {
  const game = startRun(createGameState(SEED));
  const drawn = new DrawnGame();
  drawn.before(game);
  update(game, { ...createIntent(), steer: 1 }, TIMESTEP);
  pause(game);
  drawn.draw(game, 1);
  const pausedDistance = drawn.distance;
  const pausedVehicle = { ...drawn.vehicle };
  const pausedObstacle = { ...drawn.traffic.pool[0] };

  resume(game);
  drawn.draw(game, 0.3);
  expect(drawn.distance).toBe(pausedDistance);
  expect(drawn.vehicle).toEqual(pausedVehicle);
  expect(drawn.traffic.pool[0]).toEqual(pausedObstacle);
});

it('NEONDRIFT-T117 drawing never changes the game', () => {
  const game = startRun(createGameState(SEED));
  const drawn = new DrawnGame();
  drawn.before(game);
  update(game, { ...createIntent(), steer: 1 }, TIMESTEP);
  const before = structuredClone(game);
  drawn.draw(game, 0.5);
  expect(structuredClone(game)).toEqual(before);
  drawn.draw(game, 1);
  expect(structuredClone(game)).toEqual(before);
});
