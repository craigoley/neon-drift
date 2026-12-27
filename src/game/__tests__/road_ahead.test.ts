import { expect, it } from 'vitest';
import { roadAheadCue, stretchAt } from '../RoadAhead';
import { createTrafficState, seedOpeningObstacle, spawnInterval, updateTraffic } from '../Traffic';
import { ROAD_CUE, TIMESTEP, TRAFFIC } from '../../utils/constants';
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

function spawnedTraffic(readRoad: boolean) {
  const traffic = createTrafficState();
  const rng = new Rng(SEED);
  seedOpeningObstacle(traffic, SEED);
  const sequence = [];
  for (let distance = STEP; distance <= END_DISTANCE; distance += STEP) {
    if (readRoad) roadAheadCue(SEED, distance - STEP, distance);
    const spawned = traffic.spawned;
    updateTraffic(traffic, rng, SEED, distance, TIMESTEP);
    if (traffic.spawned === spawned) continue;
    const obstacle = traffic.pool.find(({ id }) => id === traffic.nextId - 1)!;
    sequence.push({ kind: obstacle.kind, lane: obstacle.laneOffset, distance: obstacle.distance });
  }
  return sequence;
}

it('NEONDRIFT-T23 reading the road ahead leaves the traffic a seed spawns unchanged', () => {
  const baseline = spawnedTraffic(false);
  expect(baseline.length).toBeGreaterThan(20);
  expect(spawnedTraffic(true)).toEqual(baseline);
});
