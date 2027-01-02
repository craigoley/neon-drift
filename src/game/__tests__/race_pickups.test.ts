import { expect, it } from 'vitest';
import { createGameState, type GameState, startRun, update } from '../GameState';
import { createIntent } from '../Input';
import type { Pickup } from '../Powerups';
import { roadCenterAt } from '../Road';
import { speedCap } from '../Vehicle';
import { hopProgress } from '../../rendering/carHop';
import { BASE_HANDLING, handlingFor, MP_CRASH, MP_RACE, PowerupKind, RAMP, TIMESTEP, VEHICLE } from '../../utils/constants';

const SEED = 12345;

function startRace(seed = SEED, handling = BASE_HANDLING): GameState {
  return startRun(createGameState(seed), handling, undefined, undefined, undefined, undefined, undefined, true);
}

function plantArrow(game: GameState): void {
  const pickup = game.powerups.pool[0];
  pickup.active = true;
  pickup.kind = PowerupKind.ScoreBoost;
  pickup.distance = game.distance + game.vehicle.speed * TIMESTEP;
  pickup.laneOffset = game.vehicle.lateral - roadCenterAt(game.seed, pickup.distance);
}

function runCourse(seed: number, handling = BASE_HANDLING) {
  const game = startRace(seed, handling);
  const intent = createIntent();
  const pickups = new Map<number, Pick<Pickup, 'kind' | 'distance' | 'lateral'>>();
  let steps = 0;
  for (; steps < 60_000 && game.distance < MP_RACE.finishDistance; steps++) {
    update(game, intent, TIMESTEP);
    for (const { active, kind, distance, lateral } of game.powerups.pool) {
      if (active && distance <= MP_RACE.finishDistance && !pickups.has(distance)) {
        pickups.set(distance, { kind, distance, lateral });
      }
    }
  }
  expect(game.distance).toBeGreaterThanOrEqual(MP_RACE.finishDistance);
  return { steps, pickups: [...pickups.values()].sort((a, b) => a.distance - b.distance) };
}

it('NEONDRIFT-T126 an arrow in a race throws the car forward', () => {
  const normal = startRace();
  const boosted = startRace();
  const intent = createIntent();
  boosted.vehicle.speed = normal.vehicle.speed = speedCap(0);
  plantArrow(boosted);

  update(normal, intent, TIMESTEP);
  update(boosted, intent, TIMESTEP);
  expect(boosted.lastEvents.collected).toBe(PowerupKind.ScoreBoost);
  expect(boosted.vehicle.speed - normal.vehicle.speed).toBeCloseTo(VEHICLE.boostBonus);
  expect(boosted.vehicle.boostTimer).toBe(1);
  expect(boosted.powerups.effects.scoreBoostTimer).toBe(0);
  expect(hopProgress(boosted.vehicle.boostTimer, false)).toBe(0);

  for (let step = 0; step < Math.ceil(1 / TIMESTEP) + 1; step++) {
    update(normal, intent, TIMESTEP);
    update(boosted, intent, TIMESTEP);
  }
  expect(boosted.vehicle.boostTimer).toBe(0);
  expect(boosted.distance).toBeGreaterThan(normal.distance);
  expect(boosted.vehicle.speed).toBeLessThanOrEqual(speedCap(boosted.distance) * boosted.handling.speedCap);

  const ramp = startRace();
  ramp.vehicle.boostTimer = RAMP.boostDuration;
  plantArrow(ramp);
  update(ramp, intent, TIMESTEP);
  expect(ramp.lastEvents.collected).toBe(PowerupKind.ScoreBoost);
  expect(ramp.vehicle.boostTimer).toBeCloseTo(RAMP.boostDuration - TIMESTEP);

  const recovering = startRace();
  recovering.vehicle.speed = MP_CRASH.crashSpeed;
  plantArrow(recovering);
  update(recovering, intent, TIMESTEP);
  expect(recovering.vehicle.speed).toBeCloseTo(MP_CRASH.crashSpeed + VEHICLE.acceleration * TIMESTEP + VEHICLE.boostBonus);
});

it('NEONDRIFT-T126 every pickup on the road of a race helps', () => {
  const kinds = new Set([SEED, 0x5eed1234, 99].flatMap((seed) => runCourse(seed).pickups.map(({ kind }) => kind)));
  expect(kinds).toEqual(new Set([PowerupKind.Shield, PowerupKind.SlowMo, PowerupKind.ScoreBoost]));
});

it('NEONDRIFT-T126 the shields and slow-mos of a race stay where they are', () => {
  const { pickups } = runCourse(SEED);
  expect(pickups.filter(({ kind }) => kind === PowerupKind.Shield || kind === PowerupKind.SlowMo)
    .map(({ kind, distance }) => [kind, distance])).toEqual([
    ['slowmo', 2387.6142304064706],
    ['shield', 2576.7083542514592],
    ['slowmo', 3449.6240164339542],
    ['shield', 4314.885002463125],
    ['slowmo', 4953.962812367827],
    ['shield', 5167.645533159375],
    ['slowmo', 5969.087772015482],
    ['shield', 6425.311514800414],
    ['slowmo', 6791.788309076801],
    ['slowmo', 8049.641831312329],
    ['slowmo', 8569.773173774593],
    ['slowmo', 9276.668124431744],
  ]);
});

it('NEONDRIFT-T126 two cars in one race meet the same pickups', () => {
  const fast = runCourse(SEED, handlingFor('ember'));
  const slow = runCourse(SEED, handlingFor('slipstream'));
  expect(fast.steps).toBeLessThan(slow.steps);
  expect(fast.pickups.length).toBeGreaterThan(0);
  expect(fast.pickups).toEqual(slow.pickups);
});
