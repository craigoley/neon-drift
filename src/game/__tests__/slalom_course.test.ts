/**
 * NEONDRIFT-T139 — the Daily road has zigzags and smooth curves, and says so before each.
 * The gates are read from updateTraffic() in Daily mode, the way the game spawns them.
 */
import { describe, expect, it } from 'vitest';
import { createGameState, GameMode, Phase, startRun, update } from '../GameState';
import { createIntent } from '../Input';
import {
  buildRecording,
  createRecordingBuffer,
  recordFrame,
  replayToEnd,
  type CarProfiles,
} from '../Replay';
import { placeGate, slalomCue, slalomStretch } from '../SlalomCourse';
import { createTrafficState, updateTraffic, type Obstacle } from '../Traffic';
import { CARS, GATE, handlingFor, scoringFor, slowMoFor, ObstacleKind, ROAD, SLALOM, SLALOM_COURSE, TIMESTEP } from '../../utils/constants';
import { clamp } from '../../utils/math';
import { Rng } from '../../utils/rng';

const SPAN = ROAD.halfWidth - GATE.openingHalfWidthMax;
const STEP = SLALOM.constantSpeed * TIMESTEP;
const SEEDS = [1, 7, 42, 123, 4242];

interface SeenGate {
  id: number;
  laneOffset: number;
  openingHalfWidth: number;
  distance: number;
}

/** Drive the traffic of a Daily run at the fixed speed and note each gate as it spawns. */
function dailyGates(seed: number, count: number, onStep?: (t: ReturnType<typeof createTrafficState>, from: number, to: number) => void) {
  const traffic = createTrafficState();
  const rng = new Rng(seed);
  const seen = new Map<number, SeenGate>();
  let d = 0;
  for (let i = 0; i < 60 * 200 && seen.size < count; i++) {
    const from = d;
    d += STEP;
    updateTraffic(traffic, rng, seed, d, TIMESTEP, true);
    for (const o of traffic.pool) {
      if (o.active && !seen.has(o.id)) {
        seen.set(o.id, { id: o.id, laneOffset: o.laneOffset, openingHalfWidth: o.openingHalfWidth, distance: o.distance });
      }
    }
    onStep?.(traffic, from, d);
  }
  return [...seen.values()].sort((a, b) => a.id - b.id);
}

const stretchGates = (gates: SeenGate[], seed: number, n: number) =>
  gates.filter((g) => Math.floor(g.id / SLALOM_COURSE.stretchGates) === n && slalomStretch(seed, g.id) !== 'open');

describe('NEONDRIFT-T139 the Daily course', () => {
  it('NEONDRIFT-T139 a zigzag changes sides at every gate and later ones swing wider', () => {
    for (const seed of SEEDS) {
      const gates = dailyGates(seed, 130);
      const swings: number[] = [];
      for (let n = 1; n < 13; n += 2) {
        const stretch = stretchGates(gates, seed, n);
        if (stretch.length === 0 || slalomStretch(seed, stretch[0].id) !== 'zigzag') continue;
        expect(stretch).toHaveLength(SLALOM_COURSE.stretchGates);
        for (let i = 1; i < stretch.length; i++) {
          expect(Math.sign(stretch[i].laneOffset), `seed ${seed} gate ${stretch[i].id}`).toBe(-Math.sign(stretch[i - 1].laneOffset));
        }
        swings.push(stretch.reduce((sum, g) => sum + Math.abs(g.laneOffset), 0) / stretch.length / SPAN);
      }
      expect(swings.length).toBeGreaterThanOrEqual(3);
      expect(swings[1]).toBeGreaterThan(swings[0]);
      for (const swing of swings) expect(swing).toBeLessThanOrEqual(SLALOM_COURSE.zigzagMax + SLALOM_COURSE.jitter);
      expect(swings[0]).toBeCloseTo(SLALOM_COURSE.zigzagStart, 0);
      // Past the cap a zigzag stops growing.
      expect(Math.abs(swings[2] - swings.at(-1)!)).toBeLessThan(2 * SLALOM_COURSE.jitter);
    }
  });

  it('NEONDRIFT-T139 a smooth curve moves the gap only a little from gate to gate', () => {
    for (const seed of SEEDS) {
      const gates = dailyGates(seed, 90);
      let weaves = 0;
      for (let n = 1; n < 9; n += 2) {
        const stretch = stretchGates(gates, seed, n);
        if (stretch.length === 0 || slalomStretch(seed, stretch[0].id) !== 'weave') continue;
        weaves++;
        expect(stretch).toHaveLength(SLALOM_COURSE.stretchGates);
        let travelled = 0;
        for (let i = 1; i < stretch.length; i++) {
          const step = Math.abs(stretch[i].laneOffset - stretch[i - 1].laneOffset);
          expect(step, `seed ${seed} gate ${stretch[i].id}`).toBeLessThan(3);
          travelled += step;
        }
        const offsets = stretch.map((g) => g.laneOffset);
        expect(Math.max(...offsets) - Math.min(...offsets)).toBeGreaterThan(3);
        expect(travelled).toBeGreaterThan(3);
      }
      expect(weaves).toBe(2);
    }
  });

  it('NEONDRIFT-T139 each pair of special stretches has one zigzag and one curve', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const kinds: string[] = [];
      for (let n = 0; n < 12; n++) kinds.push(slalomStretch(seed, n * SLALOM_COURSE.stretchGates + 3));
      for (let n = 0; n < 12; n += 2) expect(kinds[n]).toBe('open');
      for (let pair = 0; pair < 3; pair++) {
        const two = [kinds[1 + 4 * pair], kinds[3 + 4 * pair]];
        expect([...two].sort()).toEqual(['weave', 'zigzag']);
        if (pair === 0) orders.add(two.join('>'));
      }
      // Every gate of a stretch is in the same stretch.
      for (let g = 10; g < 20; g++) expect(slalomStretch(seed, g)).toBe(kinds[1]);
    }
    expect([...orders].sort()).toEqual(['weave>zigzag', 'zigzag>weave']);
  });

  it('NEONDRIFT-T139 a stretch is announced once, before the car reaches it', () => {
    for (const seed of SEEDS) {
      const cues: { cue: string; from: number; to: number }[] = [];
      let gates: SeenGate[] = [];
      const run = dailyGates(seed, 85, (traffic, from, to) => {
        const cue = slalomCue(traffic, seed, from, to);
        if (cue !== null) cues.push({ cue, from, to });
        gates = traffic.pool.filter((o) => o.active);
      });
      expect(gates.length).toBeGreaterThan(0);
      const firsts = run.filter((g) => g.id % SLALOM_COURSE.stretchGates === 0 && slalomStretch(seed, g.id) !== 'open');
      expect(firsts.map((g) => g.id)).toEqual([10, 30, 50, 70]);
      expect(cues).toHaveLength(firsts.length);
      firsts.forEach((gate, i) => {
        expect(cues[i].cue).toBe(slalomStretch(seed, gate.id));
        // About cueLookahead before the first gate: the step that crosses the line.
        expect(gate.distance - cues[i].from).toBeGreaterThan(SLALOM_COURSE.cueLookahead);
        expect(gate.distance - cues[i].to).toBeLessThanOrEqual(SLALOM_COURSE.cueLookahead);
        expect(cues[i].to).toBeLessThan(gate.distance);
      });
    }
    // A restart (distance back to 0) and a standing car say nothing.
    const traffic = createTrafficState();
    for (let i = 0; i < 60 * 30; i++) updateTraffic(traffic, new Rng(7), 7, i * STEP, TIMESTEP, true);
    expect(slalomCue(traffic, 7, 900, 0)).toBeNull();
    expect(slalomCue(traffic, 7, 500, 500)).toBeNull();
  });

  it('NEONDRIFT-T139 the gates of the Daily keep their distance and their width', () => {
    for (const seed of SEEDS) {
      const gates = dailyGates(seed, 90);
      expect(gates.map((g) => g.id)).toEqual(gates.map((_, i) => i));
      for (let i = 1; i < gates.length; i++) {
        expect(Math.abs(gates[i].distance - gates[i - 1].distance - SLALOM.gateSpacing)).toBeLessThanOrEqual(STEP);
      }
      for (const g of gates) {
        expect(g.openingHalfWidth).toBeGreaterThanOrEqual(GATE.openingHalfWidthMin);
        expect(g.openingHalfWidth).toBeLessThanOrEqual(GATE.openingHalfWidthMax);
        expect(Math.abs(g.laneOffset) + g.openingHalfWidth).toBeLessThanOrEqual(ROAD.halfWidth);
      }
    }
    // placeGate alone moves the place of the gap and nothing else, and draws nothing.
    const slot = { id: 13, laneOffset: 2, openingHalfWidth: 3 };
    placeGate(slot, 7);
    expect(slot.openingHalfWidth).toBe(3);
    const open = { id: 3, laneOffset: 2, openingHalfWidth: 3 };
    placeGate(open, 7);
    expect(open.laneOffset).toBe(2);
  });

  it('NEONDRIFT-T139 a Classic run keeps its road', () => {
    // Noted from the code before the change: seed 7, at a steady 70 units/s.
    const seed = 7;
    const traffic = createTrafficState();
    const rng = new Rng(seed);
    const seen = new Map<number, Obstacle>();
    let d = 0;
    for (let i = 0; i < 60 * 240; i++) {
      d += 70 / 60;
      updateTraffic(traffic, rng, seed, d, TIMESTEP, false);
      for (const o of traffic.pool) {
        if (o.active && !seen.has(o.id)) seen.set(o.id, { ...o });
      }
      if ([...seen.values()].filter((o) => o.kind === ObstacleKind.Gate).length >= 3) break;
    }
    const first = [0, 1, 2].map((id) => seen.get(id)!);
    expect(first.map((o) => o.kind)).toEqual([ObstacleKind.Static, ObstacleKind.Static, ObstacleKind.Static]);
    expect(first[0].laneOffset).toBeCloseTo(-6.702038659108802, 9);
    expect(first[1].laneOffset).toBeCloseTo(0.3281126085435968, 9);
    expect(first[2].laneOffset).toBeCloseTo(-3.979144655470736, 9);
    const gates = [...seen.values()].filter((o) => o.kind === ObstacleKind.Gate);
    expect(gates.map((o) => o.id)).toEqual([23, 29, 32]);
    expect(gates.map((o) => o.laneOffset)).toEqual([1.6996773874123505, 3.8135011800685827, 1.7950060937701426]);
    expect(gates.map((o) => o.openingHalfWidth)).toEqual([3.0299941337667406, 3.224398913467303, 3.3359193000011147]);
  });
});

/** A driver that aims for the next gap and eases off as it comes near. */
function drive(game: ReturnType<typeof startRun>) {
  let target: Obstacle | null = null;
  for (const o of game.traffic.pool) {
    if (!o.active || o.kind !== ObstacleKind.Gate || o.passed) continue;
    if (target === null || o.distance < target.distance) target = o;
  }
  const intent = createIntent();
  if (target !== null) {
    intent.steer = clamp(0.42 * (target.lateral - game.vehicle.lateral) - 0.06 * game.vehicle.lateralVel, -1, 1);
  }
  return { intent, target };
}

describe('NEONDRIFT-T139 driving the Daily course', () => {
  it('NEONDRIFT-T139 every car can steer through a zigzag and a curve', () => {
    for (const car of CARS) {
      for (const seed of [7, 42, 4242]) {
        const game = startRun(createGameState(seed), handlingFor(car.id), 0, seed, scoringFor(car.id), GameMode.DailySlalom, slowMoFor(car.id));
        const missed: number[] = [];
        for (let f = 0; f < 60 * 85 && game.phase === Phase.Playing; f++) {
          const { intent, target } = drive(game);
          update(game, intent, TIMESTEP);
          if (game.lives < SLALOM.lives && target !== null) missed.push(target.id);
          game.lives = SLALOM.lives;
          game.powerups.effects.invulnTimer = 0;
        }
        expect(game.phase).toBe(Phase.Playing);
        expect(game.distance).toBeGreaterThan(SLALOM.gateSpacing * 80);
        const bad = missed.filter((id) => slalomStretch(seed, id) !== 'open' && id % SLALOM_COURSE.stretchGates !== 0);
        expect(bad, `${car.id} seed ${seed}`).toEqual([]);
      }
    }
  }, 60_000);

  it('NEONDRIFT-T139 a Daily run through both stretches replays exactly', () => {
    const car = CARS[0];
    const profiles: CarProfiles = { handling: handlingFor(car.id), scoring: scoringFor(car.id), slowMo: slowMoFor(car.id) };
    const seed = 42;
    const live = startRun(createGameState(seed), profiles.handling, 0, seed, profiles.scoring, GameMode.DailySlalom, profiles.slowMo);
    const buf = createRecordingBuffer();
    for (let f = 0; f < 60 * 60 && live.phase === Phase.Playing && live.distance < SLALOM.gateSpacing * 44; f++) {
      const { intent } = drive(live);
      recordFrame(buf, intent);
      update(live, intent, TIMESTEP);
    }
    // Past gate 40, so both a zigzag and a curve lie behind the car.
    expect(live.distance).toBeGreaterThan(SLALOM.gateSpacing * 40);
    expect(live.phase).toBe(Phase.Playing);
    expect(live.lives).toBe(SLALOM.lives);
    const rec = buildRecording(buf, { seed, mode: GameMode.DailySlalom, carId: car.id, score: live.slalomScore.score, distance: live.distance, date: 0 });
    const replay = replayToEnd(rec, profiles);
    expect(replay.rng.getState()).toBe(live.rng.getState());
    expect(replay.phase).toBe(live.phase);
    expect(replay.distance).toBeCloseTo(live.distance, 6);
    expect(replay.slalomScore.score).toBeCloseTo(live.slalomScore.score, 6);
    expect(replay.vehicle.lateral).toBeCloseTo(live.vehicle.lateral, 6);
    expect(replay.traffic.nextId).toBe(live.traffic.nextId);
  });
});
