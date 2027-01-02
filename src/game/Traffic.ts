/**
 * Traffic / obstacle spawning as a RECYCLED POOL. PURE — no three.
 *
 * A fixed-size pool of obstacle objects is allocated once. Spawning activates an
 * inactive slot; culling (once an obstacle falls behind the player) deactivates
 * it back into the pool. The pool never grows and nothing is allocated per
 * frame. Spawn density rises with distance travelled.
 *
 * Each slot carries a `kind` (see ObstacleKind) so a SINGLE pool supports four
 * behaviours — static, lane-changing mover, gate (barrier + opening) and ramp
 * (beneficial boost-strip) — via per-type spawn config + update logic, never a
 * forked parallel pool. The spawn MIX ramps with distance (per-kind weights);
 * the spawn DENSITY (interval) ramps separately.
 *
 * Randomness comes from an injected seeded Rng so runs are reproducible.
 */

import { clamp } from '../utils/math';
import { detSin } from '../utils/detmath';
import {
  GATE,
  MP_SPAWN,
  OBSTACLE_DEFS,
  OBSTACLE_ORDER,
  ObstacleKind,
  OPENING_SEED,
  ROAD,
  SLALOM,
  TRAFFIC,
} from '../utils/constants';
import { roadCenterAt } from './Road';
import { placeGate } from './SlalomCourse';
import { hashNoise, type Rng } from '../utils/rng';

/** Fixed hash index used to derive the per-run pacing-wave phase from the seed
 *  (an arbitrary key, not a tuning value). */
const PACING_PHASE_KEY = 0x70616369; // 'paci'

export interface Obstacle {
  active: boolean;
  /** Unique id within a run (stable while active; for renderer pooling). */
  id: number;
  /** Behaviour type — drives spawn config, movement and collision. */
  kind: ObstacleKind;
  /** Absolute lateral position (the live value: road centre + lane offset +
   *  any sway, clamped to the road). 0 = world centre. For a GATE this is the
   *  centre of the passable opening. */
  lateral: number;
  /** Lane position as an offset from the road centre, so the obstacle tracks
   *  the road through bends instead of holding an absolute line. */
  laneOffset: number;
  /** Sway amplitude (world units); 0 = a static obstacle holding its lane.
   *  Only MOVERS sway. */
  sway: number;
  /** Current sway phase (radians); advanced each frame for movers. */
  swayPhase: number;
  /** GATE only: half-width of the passable opening (0 for other kinds). */
  openingHalfWidth: number;
  /** RAMP only: true once its boost has been applied (so it fires exactly once). */
  consumed: boolean;
  /** Forward distance from the run start (world units). */
  distance: number;
  /** Forward speed (world units / second) — slower than the player. Gates and
   *  ramps are stationary (0); static/mover obstacles roll forward. */
  speed: number;
  /** True once the player has drawn level with / passed this obstacle. */
  passed: boolean;
}

export interface TrafficState {
  /** Fixed-size pool (length never changes after init). */
  pool: Obstacle[];
  /** Seconds since the last spawn. */
  sinceSpawn: number;
  /** Next obstacle id to assign. */
  nextId: number;
  /** Telemetry: total obstacles ever spawned. */
  spawned: number;
  /** Telemetry: total obstacles ever culled. */
  culled: number;
  /** MP shared-course only: next distance band to consider materializing (monotonic).
   *  Unused by the single-player path. */
  nextBand: number;
}

export function createTrafficState(): TrafficState {
  const pool: Obstacle[] = [];
  for (let i = 0; i < TRAFFIC.poolSize; i++) {
    pool.push({
      active: false,
      id: -1,
      kind: ObstacleKind.Static,
      lateral: 0,
      laneOffset: 0,
      sway: 0,
      swayPhase: 0,
      openingHalfWidth: 0,
      consumed: false,
      distance: 0,
      speed: 0,
      passed: false,
    });
  }
  return { pool, sinceSpawn: 0, nextId: 0, spawned: 0, culled: 0, nextBand: 0 };
}

/**
 * Place ONE easy obstacle near the start of a fresh run (see OPENING_SEED) so the
 * opening has an immediate, low-stakes steer-around decision instead of empty
 * road. Claims pool slot 0 (always free in a freshly-created state) and activates
 * it as a dead-centre STATIC obstacle a short distance ahead. Sets fields
 * DIRECTLY (no rng draws) so the deterministic traffic sequence is unperturbed.
 * Call once from startRun, after createTrafficState. Pure.
 */
export function seedOpeningObstacle(state: TrafficState, seed: number): void {
  const slot = state.pool[0];
  slot.active = true;
  slot.id = state.nextId++;
  slot.kind = ObstacleKind.Static; // easy + predictable (not gate/ramp/mover)
  slot.sway = 0;
  slot.swayPhase = 0;
  slot.openingHalfWidth = 0;
  slot.consumed = false;
  slot.laneOffset = OPENING_SEED.laneOffset;
  slot.speed = OPENING_SEED.speed;
  slot.distance = OPENING_SEED.distance; // run starts at distance 0 → absolute ahead
  slot.lateral = resolveLateral(slot, seed);
  slot.passed = false;
  state.spawned++;
}

/** Spawn interval (seconds) for a given distance — flat through the grace
 *  period, then shrinks toward a floor as difficulty ramps. This is the spawn
 *  DENSITY; the spawn MIX is a separate per-kind weighting (see kindWeightAt). */
export function spawnInterval(distance: number): number {
  const ramped = Math.max(0, distance - TRAFFIC.rampStartDistance);
  return clamp(
    TRAFFIC.baseSpawnInterval - ramped * TRAFFIC.spawnRampPerUnit,
    TRAFFIC.minSpawnInterval,
    TRAFFIC.baseSpawnInterval,
  );
}

/**
 * Pacing-wave multiplier on the spawn interval: a seeded sine over distance that
 * makes a run alternate dense GAUNTLETS (factor < 1) with BREATHERS (factor > 1)
 * instead of a uniform stream. The phase is derived from the run seed so runs
 * place their gauntlets differently. Pure, bounded to [1 - amplitude, 1 + amplitude].
 */
export function pacingFactor(seed: number, distance: number): number {
  const phase = hashNoise(seed, PACING_PHASE_KEY) * Math.PI * 2;
  return 1 + TRAFFIC.pacingAmplitude * detSin((distance / TRAFFIC.pacingWavelength) * Math.PI * 2 + phase);
}

/** Effective spawn interval: the density ramp modulated by the pacing wave, then
 *  clamped by the same [floor, base] bounds so the wave never beats the density
 *  cap (a gauntlet can't go below minSpawnInterval) nor stalls below base. Pure. */
export function pacedSpawnInterval(seed: number, distance: number): number {
  return clamp(
    spawnInterval(distance) * pacingFactor(seed, distance),
    TRAFFIC.minSpawnInterval,
    TRAFFIC.baseSpawnInterval,
  );
}

/**
 * Spawn MIX weight for a kind at a given distance. The kind is unavailable
 * before its `startDistance`; past it the weight ramps linearly from `weightBase`
 * toward `weightMax`. Drives which behaviours appear as the run escalates.
 */
export function kindWeightAt(kind: ObstacleKind, distance: number): number {
  const def = OBSTACLE_DEFS[kind];
  if (distance < def.startDistance) return 0;
  return clamp(def.weightBase + def.weightPerUnit * (distance - def.startDistance), 0, def.weightMax);
}

/** Weighted random pick of an obstacle kind for the given distance. */
export function pickKind(rng: Rng, distance: number): ObstacleKind {
  let total = 0;
  for (const k of OBSTACLE_ORDER) total += kindWeightAt(k, distance);
  if (total <= 0) return ObstacleKind.Static; // before any unlock (shouldn't happen: static is always on)
  let roll = rng.next() * total;
  for (const k of OBSTACLE_ORDER) {
    roll -= kindWeightAt(k, distance);
    if (roll < 0) return k;
  }
  return ObstacleKind.Static;
}

/** Count of currently-active obstacles (telemetry). */
export function activeObstacleCount(state: TrafficState): number {
  let n = 0;
  for (const o of state.pool) if (o.active) n++;
  return n;
}

/** Count of currently-active obstacles of a given kind (debug funnel). */
export function activeObstacleCountByKind(state: TrafficState, kind: ObstacleKind): number {
  let n = 0;
  for (const o of state.pool) if (o.active && o.kind === kind) n++;
  return n;
}

function firstInactive(state: TrafficState): Obstacle | null {
  for (const o of state.pool) if (!o.active) return o;
  return null;
}

/**
 * Absolute lateral for an obstacle: the road centre at its current distance,
 * plus its lane offset, plus any sway — clamped to the drivable corridor so it
 * always sits on the road through bends. Pure.
 */
function resolveLateral(o: Obstacle, seed: number): number {
  const center = roadCenterAt(seed, o.distance);
  const sway = o.sway > 0 ? detSin(o.swayPhase) * o.sway : 0;
  return clamp(center + o.laneOffset + sway, center - ROAD.halfWidth, center + ROAD.halfWidth);
}

/** Configure a freshly-activated slot for its kind. Pure given the slot's
 *  distance + rng. */
function configureForKind(slot: Obstacle, kind: ObstacleKind, rng: Rng): void {
  // Reset all per-kind fields to a clean baseline, then set what the kind needs.
  slot.kind = kind;
  slot.sway = 0;
  slot.swayPhase = 0;
  slot.openingHalfWidth = 0;
  slot.consumed = false;

  const spread = ROAD.halfWidth * TRAFFIC.lateralSpread;
  switch (kind) {
    case ObstacleKind.Static:
      slot.laneOffset = rng.range(-spread, spread);
      slot.speed = rng.range(TRAFFIC.minSpeed, TRAFFIC.maxSpeed);
      break;
    case ObstacleKind.Mover:
      slot.laneOffset = rng.range(-spread, spread);
      slot.speed = rng.range(TRAFFIC.minSpeed, TRAFFIC.maxSpeed);
      slot.sway = rng.range(TRAFFIC.swayAmplitudeMin, TRAFFIC.swayAmplitudeMax);
      slot.swayPhase = rng.range(0, Math.PI * 2);
      break;
    case ObstacleKind.Gate: {
      // A stationary barrier; pick an opening half-width, then place the opening
      // centre so the whole opening fits on the road (no clamping needed).
      const ohw = rng.range(GATE.openingHalfWidthMin, GATE.openingHalfWidthMax);
      slot.openingHalfWidth = ohw;
      const room = Math.max(0, ROAD.halfWidth - ohw);
      slot.laneOffset = rng.range(-room, room);
      slot.speed = 0;
      break;
    }
    case ObstacleKind.Ramp:
      // A stationary beneficial strip somewhere on the road.
      slot.laneOffset = rng.range(-spread, spread);
      slot.speed = 0;
      break;
  }
}

/**
 * Advance traffic by `dt` seconds. Moves active obstacles forward, culls those
 * behind the player, and spawns new ones on the difficulty cadence. Mutates and
 * returns `state`; allocates nothing.
 */
// ---- MP shared-course (position-deterministic) spawning ---------------------------
// Pure function of (seed, band): both cars in a race compute the IDENTICAL field, so
// any car at distance D meets the same obstacle. Reuses kindWeightAt for the mix.

/** A field hash in [0, 1) for a band + field slot (8 independent slots per band). */
function bandHash01(seed: number, band: number, field: number): number {
  return (hashNoise(seed, band * 8 + field) + 1) * 0.5;
}

/** Linear map of t∈[0,1) onto [min, max] — basic ops, cross-engine safe. */
function lerpRange(t: number, min: number, max: number): number {
  return min + (max - min) * t;
}

/** Per-band traffic spawn probability — ramps with distance for difficulty. */
function bandSpawnProb(distance: number): number {
  const ramped = Math.max(0, distance - TRAFFIC.rampStartDistance);
  return clamp(MP_SPAWN.spawnProbBase + ramped * MP_SPAWN.spawnProbRamp, MP_SPAWN.spawnProbBase, MP_SPAWN.spawnProbMax);
}

/** Deterministic kind pick: same per-distance weight mix as classic, rolled by hash. */
function pickKindDet(seed: number, band: number, distance: number): ObstacleKind {
  let total = 0;
  for (const k of OBSTACLE_ORDER) total += kindWeightAt(k, distance);
  if (total <= 0) return ObstacleKind.Static;
  let roll = bandHash01(seed, band, 1) * total;
  for (const k of OBSTACLE_ORDER) {
    roll -= kindWeightAt(k, distance);
    if (roll < 0) return k;
  }
  return ObstacleKind.Static;
}

/** Materialize band `b`'s obstacle into a pool slot — STATIONARY (speed 0); kind/lane/
 *  gate-opening all derived from (seed, b) so both peers produce the identical entry. */
function materializeBand(slot: Obstacle, seed: number, b: number): void {
  const distance = bandStart(b) + bandHash01(seed, b, 2) * MP_SPAWN.bandWidth;
  const kind = pickKindDet(seed, b, distance);
  slot.active = true;
  slot.kind = kind;
  slot.distance = distance;
  slot.speed = 0; // stationary in MP (shared field — no per-car drift)
  slot.sway = 0;
  slot.swayPhase = 0;
  slot.openingHalfWidth = 0;
  slot.consumed = false;
  slot.passed = false;
  if (kind === ObstacleKind.Gate) {
    const ohw = lerpRange(bandHash01(seed, b, 3), GATE.openingHalfWidthMin, GATE.openingHalfWidthMax);
    slot.openingHalfWidth = ohw;
    const room = Math.max(0, ROAD.halfWidth - ohw);
    slot.laneOffset = lerpRange(bandHash01(seed, b, 4), -room, room);
  } else {
    const spread = ROAD.halfWidth * TRAFFIC.lateralSpread;
    slot.laneOffset = lerpRange(bandHash01(seed, b, 4), -spread, spread);
  }
  slot.lateral = resolveLateral(slot, seed);
}

function bandStart(b: number): number {
  return b * MP_SPAWN.bandWidth;
}

function updateTrafficShared(state: TrafficState, seed: number, playerDistance: number): TrafficState {
  const cullLine = playerDistance - TRAFFIC.cullBehind;
  // Obstacles are stationary; re-track the (shared, pure) road curve + cull behind.
  for (const o of state.pool) {
    if (!o.active) continue;
    o.lateral = resolveLateral(o, seed);
    if (o.distance < cullLine) {
      o.active = false;
      state.culled++;
    }
  }
  // Materialize every band entering the spawn-ahead window. The spawn DECISION is pure
  // (seed, band), so both cars materialize the identical set; the pool is just a cache.
  const aheadLimit = playerDistance + TRAFFIC.spawnAhead;
  while (bandStart(state.nextBand) <= aheadLimit) {
    const b = state.nextBand++;
    const d = bandStart(b);
    if (d >= MP_SPAWN.startGrace && d >= cullLine && bandHash01(seed, b, 0) < bandSpawnProb(d)) {
      const slot = firstInactive(state);
      if (slot) {
        slot.id = state.nextId++;
        materializeBand(slot, seed, b);
        state.spawned++;
      }
    }
  }
  return state;
}

export function updateTraffic(
  state: TrafficState,
  rng: Rng,
  seed: number,
  playerDistance: number,
  dt: number,
  slalom = false,
  mpRace = false,
): TrafficState {
  // MP RACE: position-deterministic shared course (a SEPARATE path). Single-player
  // (classic/slalom) falls through to the untouched path-dependent spawner below.
  if (mpRace) return updateTrafficShared(state, seed, playerDistance);

  // Move + resolve lateral against the curve + cull.
  const cullLine = playerDistance - TRAFFIC.cullBehind;
  for (const o of state.pool) {
    if (!o.active) continue;
    o.distance += o.speed * dt;
    // Movers advance their sway phase; everything else holds its lane offset.
    if (o.sway > 0) o.swayPhase += TRAFFIC.swayRate * dt;
    o.lateral = resolveLateral(o, seed);
    if (o.distance < cullLine) {
      o.active = false;
      state.culled++;
    }
  }

  // Spawn on cadence. CLASSIC: distance-ramped density modulated by the seeded
  // pacing wave, with a per-distance weighted kind mix. SLALOM: a CONSTANT cadence
  // (gateSpacing / constantSpeed → fixed spatial spacing) spawning ONLY gates —
  // bypassing the weighted mix and the gate startDistance gate. The gate config
  // (configureForKind) still randomises opening width + position per gate, so the
  // course varies; that's the slalom.
  state.sinceSpawn += dt;
  const interval = slalom ? SLALOM.gateSpacing / SLALOM.constantSpeed : pacedSpawnInterval(seed, playerDistance);
  if (state.sinceSpawn >= interval) {
    const slot = firstInactive(state);
    if (slot) {
      slot.active = true;
      slot.id = state.nextId++;
      const kind = slalom ? ObstacleKind.Gate : pickKind(rng, playerDistance);
      configureForKind(slot, kind, rng);
      // Daily: the course decides where the gap lies (draws nothing from the rng).
      if (slalom) placeGate(slot, seed);
      slot.distance = playerDistance + TRAFFIC.spawnAhead;
      slot.lateral = resolveLateral(slot, seed);
      slot.passed = false;
      state.spawned++;
    }
    // Whether or not a slot was free, defer one interval rather than busy-retrying.
    state.sinceSpawn = 0;
  }

  return state;
}
