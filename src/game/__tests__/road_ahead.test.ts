import { expect, it } from 'vitest';
import { gateAhead, rampAhead, roadAheadCue, stretchAt } from '../RoadAhead';
import { createTrafficState, seedOpeningObstacle, spawnInterval, updateTraffic, type TrafficState } from '../Traffic';
import { ObstacleKind, ROAD_CUE, TIMESTEP, TRAFFIC } from '../../utils/constants';
import { Rng } from '../../utils/rng';

const SEED = 42;
const STEP = 2;
const END_DISTANCE = 12_000;

function readCues() {
  const cues: { distance: number; cue: 'heavy' | 'clear' }[] = [];
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    const cue = roadAheadCue(SEED, distance - STEP, distance);
    if (cue) cues.push({ distance, cue });
  }
  return cues;
}

it('NEONDRIFT-T23 roadAheadCue warns of heavy traffic before the dense stretch reaches the car', () => {
  const heavy = readCues().find(({ cue }) => cue === 'heavy');
  expect(heavy).toBeDefined();
  const distance = heavy!.distance;
  expect(stretchAt(SEED, distance)).not.toBe('heavy');
  expect(stretchAt(SEED, distance + ROAD_CUE.lookahead)).toBe('heavy');
});

it('NEONDRIFT-T23 roadAheadCue names a clear stretch once the road thins mid-run', () => {
  const clearDistances = readCues().filter(({ cue }) => cue === 'clear').map(({ distance }) => distance);
  expect(clearDistances.length).toBeGreaterThan(0);
  for (const distance of clearDistances) {
    // Until the ramp shortens the base interval enough, the upper clamp rules out a clear stretch.
    expect(spawnInterval(distance + ROAD_CUE.lookahead) * ROAD_CUE.clearRatio)
      .toBeLessThanOrEqual(TRAFFIC.baseSpawnInterval);
  }
  expect(spawnInterval(clearDistances[0] + ROAD_CUE.lookahead)).toBeGreaterThan(TRAFFIC.minSpawnInterval);
});

it('NEONDRIFT-T23 roadAheadCue names each stretch once, not every frame', () => {
  const expected = { heavy: 0, clear: 0 };
  let previous = stretchAt(SEED, ROAD_CUE.lookahead);
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    const stretch = stretchAt(SEED, distance + ROAD_CUE.lookahead);
    if (distance >= ROAD_CUE.minDistance && stretch !== previous && stretch !== 'normal') expected[stretch]++;
    previous = stretch;
  }

  const actual = { heavy: 0, clear: 0 };
  let lastCueDistance = -Infinity;
  for (const { distance, cue } of readCues()) {
    actual[cue]++;
    expect(distance - lastCueDistance).toBeGreaterThan(STEP);
    lastCueDistance = distance;
  }
  expect(actual).toEqual(expected);
});

it('NEONDRIFT-T23 roadAheadCue stays quiet in the opening and after a restart', () => {
  for (let distance = STEP; distance < ROAD_CUE.minDistance; distance += STEP) {
    expect(roadAheadCue(SEED, distance - STEP, distance)).toBeNull();
  }
  expect(roadAheadCue(SEED, END_DISTANCE, 0)).toBeNull();
  expect(roadAheadCue(SEED, END_DISTANCE, ROAD_CUE.minDistance)).toBeNull();
  expect(roadAheadCue(SEED, END_DISTANCE, END_DISTANCE)).toBeNull();
});

function spawnedTraffic(readCue?: (traffic: TrafficState, distance: number) => void) {
  const traffic = createTrafficState();
  const rng = new Rng(SEED);
  seedOpeningObstacle(traffic, SEED);
  const sequence = [];
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    const spawned = traffic.spawned;
    updateTraffic(traffic, rng, SEED, distance, TIMESTEP);
    readCue?.(traffic, distance);
    if (traffic.spawned === spawned) continue;
    const obstacle = traffic.pool.find(({ id }) => id === traffic.nextId - 1)!;
    sequence.push({ kind: obstacle.kind, lane: obstacle.laneOffset, distance: obstacle.distance });
  }
  return sequence;
}

it('NEONDRIFT-T23 reading the road ahead leaves the traffic a seed spawns unchanged', () => {
  const baseline = spawnedTraffic();
  expect(baseline.length).toBeGreaterThan(20);
  expect(spawnedTraffic((_, distance) => roadAheadCue(SEED, distance - STEP, distance))).toEqual(baseline);
});

it('NEONDRIFT-T24 gateAhead finds a gate coming up within the lookahead', () => {
  const traffic = createTrafficState();
  const rng = new Rng(SEED);
  seedOpeningObstacle(traffic, SEED);
  let gate;
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    updateTraffic(traffic, rng, SEED, distance, TIMESTEP);
    gate = traffic.pool.find((obstacle) => obstacle.active && obstacle.kind === ObstacleKind.Gate);
    if (gate) break;
  }
  expect(gate).toBeDefined();
  const cueDistance = gate!.distance - ROAD_CUE.gateLookahead;
  expect(gateAhead(traffic, cueDistance - STEP)).toBe(false);
  expect(gateAhead(traffic, cueDistance)).toBe(true);
});

it('NEONDRIFT-T24 gateAhead ignores a passed gate, a gate behind the car and other obstacles', () => {
  const traffic = createTrafficState();
  const playerDistance = 1500;
  const ahead = playerDistance + STEP;
  for (const [index, kind] of [ObstacleKind.Static, ObstacleKind.Mover, ObstacleKind.Ramp].entries()) {
    Object.assign(traffic.pool[index], { active: true, kind, distance: ahead });
  }
  expect(gateAhead(traffic, playerDistance)).toBe(false);

  const gate = traffic.pool[3];
  Object.assign(gate, { active: true, kind: ObstacleKind.Gate, passed: true, distance: ahead });
  expect(gateAhead(traffic, playerDistance)).toBe(false);
  gate.passed = false;
  gate.distance = playerDistance;
  expect(gateAhead(traffic, playerDistance)).toBe(false);
  gate.distance = playerDistance - STEP;
  expect(gateAhead(traffic, playerDistance)).toBe(false);
  gate.distance = ahead;
  gate.active = false;
  expect(gateAhead(traffic, playerDistance)).toBe(false);
});

it('NEONDRIFT-T24 reading the gates ahead leaves the traffic a seed spawns unchanged', () => {
  const baseline = spawnedTraffic();
  let sawGate = false;
  const withGateReads = spawnedTraffic((traffic, distance) => {
    if (gateAhead(traffic, distance)) sawGate = true;
  });
  expect(sawGate).toBe(true);
  expect(withGateReads).toEqual(baseline);
});

it('NEONDRIFT-T75 rampAhead finds a ramp within its warning distance', () => {
  const traffic = createTrafficState();
  const rng = new Rng(SEED);
  seedOpeningObstacle(traffic, SEED);
  let ramp;
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    updateTraffic(traffic, rng, SEED, distance, TIMESTEP);
    ramp = traffic.pool.find((obstacle) => obstacle.active && obstacle.kind === ObstacleKind.Ramp);
    if (ramp) break;
  }
  expect(ramp).toBeDefined();
  const cueDistance = ramp!.distance - ROAD_CUE.rampLookahead;
  expect(rampAhead(traffic, cueDistance - STEP)).toBe(false);
  expect(rampAhead(traffic, cueDistance)).toBe(true);
  expect(rampAhead(traffic, ramp!.distance - ROAD_CUE.rampTooClose)).toBe(true);
});

it('NEONDRIFT-T75 rampAhead ignores a ramp too near or behind and other obstacles', () => {
  const traffic = createTrafficState();
  const playerDistance = 1500;
  const ahead = playerDistance + ROAD_CUE.rampLookahead;
  for (const [index, kind] of [ObstacleKind.Static, ObstacleKind.Mover, ObstacleKind.Gate].entries()) {
    Object.assign(traffic.pool[index], { active: true, kind, distance: ahead });
  }
  expect(rampAhead(traffic, playerDistance)).toBe(false);

  const ramp = traffic.pool[3];
  Object.assign(ramp, { active: true, kind: ObstacleKind.Ramp, distance: playerDistance + ROAD_CUE.rampTooClose - STEP });
  expect(rampAhead(traffic, playerDistance)).toBe(false);
  ramp.distance = playerDistance - STEP;
  expect(rampAhead(traffic, playerDistance)).toBe(false);
  ramp.distance = ahead;
  ramp.active = false;
  expect(rampAhead(traffic, playerDistance)).toBe(false);
});

it('NEONDRIFT-T75 reading the ramps ahead leaves the traffic a seed spawns unchanged', () => {
  const baseline = spawnedTraffic();
  let sawRamp = false;
  const withRampReads = spawnedTraffic((traffic, distance) => {
    if (rampAhead(traffic, distance)) sawRamp = true;
  });
  expect(sawRamp).toBe(true);
  expect(withRampReads).toEqual(baseline);
});
