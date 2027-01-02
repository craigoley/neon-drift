import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { DrawnGame } from '../../rendering/DrawnGame';
import { NET, RACE_START, TIMESTEP } from '../../utils/constants';
import { MpRace, type MpRaceView } from '../MpRace';

// A whole number of clock ticks fits each picture at all four refresh rates.
const CLOCK_HZ = 720;
const STEP_TICKS = CLOCK_HZ * TIMESTEP;
const DELIVERY_TICKS = 3 * STEP_TICKS + 3;

beforeEach(() => {
  vi.stubGlobal('RTCPeerConnection', class {});
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function phone(isHost: boolean, countFrom: number) {
  const game = createGameState();
  const intent = createIntent();
  let view: MpRaceView | undefined;
  let count = 0;
  const race = new MpRace(isHost, isHost ? 'pulse' : 'nova', {
    onRaceState: (next) => { view = next; },
    onStartCount: (left) => { count = left; },
  }, countFrom);
  race.bindLocalGame(game);
  return {
    race, intent,
    get view() { return view; },
    get count() { return count; },
    get frame() { return race['ls'].frame; },
    get distances() { return [game.distance, race.remoteGame!.distance]; },
    game,
  };
}

function pair(hostHz: number, { countFrom = 0, late = false } = {}) {
  const host = phone(true, countFrom);
  const join = phone(false, countFrom);
  const hostPictureTicks = CLOCK_HZ / hostHz;
  const drawn = new DrawnGame();
  const drawnRival = new DrawnGame();
  const beforeStep = vi.fn(() => {
    drawn.before(host.game);
    drawnRival.before(host.race.remoteGame!);
    return host.distances;
  });
  const deliveries = new Map<number, (() => void)[]>();
  let clock = 0;
  let joinInputs = 0;
  let paused = false;

  function link(from: MpRace, to: MpRace) {
    from.peer.send = (raw) => {
      const message = raw as Parameters<MpRace['onMessage']>[0];
      const extra = late && from === join.race && message.t === 'mp-input' && joinInputs++ % 2 === 0
        ? STEP_TICKS : 0;
      const at = clock + DELIVERY_TICKS + extra;
      const queued = deliveries.get(at) ?? [];
      queued.push(() => { if (!paused) to['onMessage'](message); });
      deliveries.set(at, queued);
    };
  }
  link(host.race, join.race);
  link(join.race, host.race);
  host.race['onConnState']('connected');

  function advance(ticks = hostPictureTicks) {
    const until = clock + ticks;
    while (clock < until) {
      clock++;
      for (const deliver of deliveries.get(clock) ?? []) deliver();
      deliveries.delete(clock);
      const now = clock * 1000 / CLOCK_HZ;
      // The first picture after the handshake starts each clock off the steady
      // cadence, so tiny rounding errors don't tip exact timestep boundaries.
      if (clock === 2 * DELIVERY_TICKS || clock % hostPictureTicks === 0) {
        host.race.tick(host.intent, now, beforeStep);
      }
      if (clock === DELIVERY_TICKS || clock % STEP_TICKS === 0) join.race.tick(join.intent, now);
    }
  }

  function draw() {
    const share = host.race.stepShare();
    drawn.draw(host.game, share);
    drawnRival.draw(host.race.remoteGame!, share);
    return { share, position: host.frame + share, distances: [drawn.distance, drawnRival.distance] };
  }

  return { host, join, beforeStep, advance, draw, pauseMessages: (pause: boolean) => { paused = pause; } };
}

it('NEONDRIFT-T128 a 2P race is drawn evenly at 60, 90, 120 and 144 pictures a second', () => {
  for (const hz of [60, 90, 120, 144]) {
    const { host, beforeStep, advance, draw } = pair(hz);
    advance(CLOCK_HZ);
    let previous = draw();
    let drewBetweenSteps = false;

    for (let picture = 0; picture < hz; picture++) {
      advance();
      const next = draw();
      expect(next.position - previous.position, `${hz} Hz, picture ${picture}`).toBeCloseTo(1 / (hz * TIMESTEP), 10);
      const start = beforeStep.mock.results.at(-1)!.value;
      for (const [car, end] of host.distances.entries()) {
        expect(next.distances[car]).toBeCloseTo(start[car] + (end - start[car]) * next.share, 10);
        expect(next.distances[car]).toBeGreaterThan(previous.distances[car]);
        drewBetweenSteps ||= next.distances[car] > start[car] && next.distances[car] < end;
      }
      previous = next;
    }
    if (hz > 60) expect(drewBetweenSteps).toBe(true);
  }
});

it("NEONDRIFT-T128 messages that come up to one step late don't make the picture jump", () => {
  const { host, advance, draw } = pair(60, { late: true });
  advance(CLOCK_HZ);
  let previous = draw();
  let lastFrame = host.frame;
  let lastSteps: number | undefined;
  for (let picture = 0; picture < 60; picture++) {
    advance();
    const steps = host.frame - lastFrame;
    expect(lastSteps === undefined ? [0, 2] : [2 - lastSteps]).toContain(steps);
    const next = draw();
    expect(next.position - previous.position).toBeCloseTo(1, 10);
    for (const [car, distance] of next.distances.entries()) {
      expect(distance).toBeGreaterThan(previous.distances[car]);
    }
    previous = next;
    lastFrame = host.frame;
    lastSteps = steps;
  }
});

it('NEONDRIFT-T128 a 2P race calls back before each step', () => {
  const { host, beforeStep, advance } = pair(60, { countFrom: 1, late: true });
  advance(CLOCK_HZ / 2);
  expect(host.count).toBe(1);
  expect(beforeStep).not.toHaveBeenCalled();
  expect(host.distances).toEqual([0, 0]);

  let sawBatch = false;
  for (let picture = 0; picture < 60; picture++) {
    beforeStep.mockClear();
    const frame = host.frame;
    const start = host.distances;
    advance();
    const steps = host.frame - frame;
    expect(beforeStep).toHaveBeenCalledTimes(steps);
    if (steps === 0) continue;
    const sampled = beforeStep.mock.results.map(({ value }) => value);
    expect(sampled[0]).toEqual(start);
    sampled.push(host.distances);
    for (let step = 1; step < sampled.length; step++) {
      expect(sampled[step][0]).toBeGreaterThan(sampled[step - 1][0]);
      expect(sampled[step][1]).toBeGreaterThan(sampled[step - 1][1]);
    }
    sawBatch ||= steps > 1;
  }
  expect(sawBatch).toBe(true);
});

it('NEONDRIFT-T128 the cars stand still while a 2P race waits for the friend', () => {
  const { host, pauseMessages, advance, draw } = pair(120);
  advance(CLOCK_HZ);
  expect(draw().distances[0]).toBeGreaterThan(0);
  const frame = host.frame;
  pauseMessages(true);
  advance(STEP_TICKS);
  expect(host.frame).toBe(frame);
  const stopped = draw();
  expect(stopped.share).toBe(1);
  expect(stopped.distances).toEqual(host.distances);
  for (let picture = 2; picture < 120; picture++) {
    advance();
    expect(draw()).toEqual(stopped);
  }

  pauseMessages(false);
  let previous = stopped.distances;
  for (let picture = 0; picture < 120; picture++) {
    advance();
    const { distances } = draw();
    for (const [car, distance] of distances.entries()) {
      expect(distance).toBeGreaterThanOrEqual(previous[car]);
    }
    previous = distances;
  }
  expect(host.frame - frame).toBeGreaterThan(NET.maxInputLead);
  expect(previous[0]).toBeGreaterThan(stopped.distances[0]);
  expect(previous[1]).toBeGreaterThan(stopped.distances[1]);
});

it('NEONDRIFT-T128 the finish and the count of a rematch are drawn where the cars are', { timeout: 20_000 }, () => {
  const hz = 120;
  const { host, join, advance, draw, beforeStep } = pair(hz, { countFrom: RACE_START.countFrom });
  for (let picture = 0; picture < 240 * hz && !host.view?.finished; picture++) {
    advance();
  }
  expect(host.view?.finished).toBe(true);
  expect(draw().share).toBeLessThan(1);
  advance(STEP_TICKS);
  expect(draw()).toMatchObject({ share: 1, distances: host.distances });
  for (let step = 0; step < NET.maxInputLead && !join.view?.finished; step++) {
    advance(STEP_TICKS);
  }
  expect(join.view?.finished).toBe(true);

  host.race.askRematch();
  join.race.askRematch();
  for (let step = 0; step < NET.maxInputLead && host.count === 0; step++) {
    advance(STEP_TICKS);
  }
  expect(host.count).toBe(RACE_START.countFrom);
  expect(join.count).toBe(RACE_START.countFrom);
  const steps = beforeStep.mock.calls.length;
  // Allow the countdown and the exchange of starting inputs to finish.
  const countPictures = Math.ceil(RACE_START.countFrom * RACE_START.stepMs * hz / 1000);
  for (let picture = 0; picture < countPictures + hz && host.count > 0; picture++) {
    expect(draw()).toMatchObject({ share: 1, distances: [0, 0] });
    expect(beforeStep).toHaveBeenCalledTimes(steps);
    advance();
  }
  expect(host.count).toBe(0);
});
