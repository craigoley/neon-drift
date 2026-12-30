import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState, GameMode, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { roadCenterAt } from '../../game/Road';
import { handlingFor, NET, POWERUP_DEFS, scoringFor, slowMoFor, TIMESTEP } from '../../utils/constants';
import { toInputIntent, type NetIntent } from '../Lockstep';
import { MpRace, type MpPhase, type MpRaceView } from '../MpRace';
import type { RaceMoments } from '../raceMoments';

const CLOCK_HZ = 120;
const DELIVERY_TICKS = 3 * TIMESTEP * CLOCK_HZ;
const MOMENTS_SEED = 18;
const MOMENTS_HOST_HZ = 30;
const MOMENTS_TICK = CLOCK_HZ / MOMENTS_HOST_HZ;
const EMPTY_MOMENTS: RaceMoments = {
  nearMisses: 0,
  nearMissClosest: Infinity,
  collected: null,
  shieldBlocked: false,
  rampBoosts: 0,
};

beforeEach(() => {
  vi.stubGlobal('RTCPeerConnection', class {});
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function phone(isHost: boolean, hz: number) {
  const game = createGameState();
  const intent = createIntent();
  const phases: MpPhase[] = [];
  const onRtt = vi.fn();
  let view: MpRaceView | undefined;
  const race = new MpRace(isHost, isHost ? 'pulse' : 'nova', {
    onPhase: (phase) => phases.push(phase),
    onRaceState: (next) => { view = next; },
    onRtt,
  });
  race.bindLocalGame(game);
  return {
    race, hz, game, intent, phases, onRtt,
    get view() { return view; },
    get frame() { return race['ls'].frame; },
  };
}

function pair(hostHz: number, joinHz: number) {
  const host = phone(true, hostHz);
  const join = phone(false, joinHz);
  const deliveries = new Map<number, (() => void)[]>();
  let clock = 0;
  let drop: (sender: MpRace) => boolean = () => false;
  let maxLead = 0;

  function link(from: MpRace, to: MpRace) {
    from.peer.send = (raw) => {
      const message = raw as Parameters<MpRace['onMessage']>[0];
      // Inspect the lead at send time, before this tick has a chance to drain.
      if (message.t === 'mp-input') maxLead = Math.max(maxLead, from['ls'].lead);
      if (drop(from)) return;
      const at = clock + DELIVERY_TICKS;
      const queued = deliveries.get(at) ?? [];
      queued.push(() => to['onMessage'](message));
      deliveries.set(at, queued);
    };
  }
  link(host.race, join.race);
  link(join.race, host.race);
  host.race['onConnState']('connected');

  function advance(ticks: number, joinActive = true) {
    const until = clock + ticks;
    while (clock < until) {
      clock++;
      for (const deliver of deliveries.get(clock) ?? []) deliver();
      deliveries.delete(clock);
      const now = clock * 1000 / CLOCK_HZ;
      if (clock % (CLOCK_HZ / host.hz) === 0) host.race.tick(host.intent, now);
      if (joinActive && clock % (CLOCK_HZ / join.hz) === 0) join.race.tick(join.intent, now);
    }
  }

  return {
    host, join, advance,
    set dropPackets(dropPackets: (sender: MpRace) => boolean) { drop = dropPackets; },
    get maxLead() { return maxLead; },
  };
}

it('NEONDRIFT-T38 a 2P race covers the same distance at 60 and at 120 pictures a second', () => {
  const regular = pair(60, 60);
  const fast = pair(120, 120);
  const seconds = 10;
  regular.advance(seconds * CLOCK_HZ);
  fast.advance(seconds * CLOCK_HZ);

  const expected = seconds / TIMESTEP;
  for (const { host, join } of [regular, fast]) {
    expect(Math.abs(host.frame - expected)).toBeLessThanOrEqual(15);
    expect(Math.abs(join.frame - expected)).toBeLessThanOrEqual(15);
  }
  expect(Math.abs(regular.host.frame - fast.host.frame)).toBeLessThanOrEqual(15);
  expect(Math.abs(regular.join.frame - fast.join.frame)).toBeLessThanOrEqual(15);
});

it('NEONDRIFT-T38 steering still answers at once after the other phone was slow or away', () => {
  const race = pair(120, 30);
  race.advance(20 * CLOCK_HZ);
  const beforePause = race.host.frame;
  race.advance(10 * CLOCK_HZ, false);
  const { host } = race;
  const beforeTurn = host.frame;
  expect(beforeTurn - beforePause).toBeLessThanOrEqual(NET.maxInputLead);

  const { vehicle, seed, distance } = host.game;
  const steer = vehicle.lateral > roadCenterAt(seed, distance) ? -1 : 1;
  host.intent.steer = steer;
  for (let tick = 0; tick < CLOCK_HZ && vehicle.lateralVel * steer <= 0; tick++) {
    race.advance(1);
  }
  expect(vehicle.lateralVel * steer).toBeGreaterThan(0);
  expect(host.frame - 1 - beforeTurn).toBeLessThanOrEqual(NET.maxInputLead);
  expect(race.maxLead).toBeLessThanOrEqual(NET.maxInputLead);
});

it('NEONDRIFT-T38 one SLOW-MO press spends one charge in a 2P race', () => {
  const { host, join, advance } = pair(120, 120);
  // The first host tick coincides with mp-ready. It cannot produce a step yet.
  advance(2 * DELIVERY_TICKS);
  const effects = host.game.powerups.effects;
  effects.slowMoCharges = 2;
  join.race.remoteGame!.powerups.effects.slowMoCharges = 2;
  host.intent.deploySlowMo = true;
  advance(1);
  expect(host.intent.deploySlowMo).toBe(false);
  expect(effects.slowMoCharges).toBe(2);

  advance(CLOCK_HZ);
  expect(effects.slowMoTimer).toBeGreaterThan(0);
  expect(effects.slowMoCharges).toBe(1);
  advance(Math.ceil((POWERUP_DEFS.slowmo.duration + 1) * CLOCK_HZ));
  expect(effects.slowMoTimer).toBe(0);
  expect(effects.slowMoCharges).toBe(1);
  expect(host.game.runStats.slowMosDeployed).toBe(1);
  expect(join.race.remoteGame!.powerups.effects.slowMoCharges).toBe(1);

  host.intent.deploySlowMo = true;
  advance(CLOCK_HZ);
  expect(effects.slowMoCharges).toBe(0);
  expect(host.game.runStats.slowMosDeployed).toBe(2);
});

it('NEONDRIFT-T38 the strip says waiting only while the race stands still', () => {
  const { host, advance } = pair(60, 60);
  advance(5 * CLOCK_HZ);
  expect(host.phases).toEqual(['handshaking', 'racing']);

  advance(CLOCK_HZ / 4, false);
  expect(host.phases).toEqual(['handshaking', 'racing']);
  advance(Math.ceil(NET.waitingNoticeMs * CLOCK_HZ / 1000), false);
  expect(host.phases.at(-1)).toBe('stalled');
  const pong = JSON.stringify({ t: '__pong', sentAt: performance.now() });
  host.race.peer['onChannelMessage'](pong);
  expect(host.onRtt).not.toHaveBeenCalled();

  const stalledFrame = host.frame;
  advance(CLOCK_HZ);
  expect(host.frame).toBeGreaterThan(stalledFrame);
  expect(host.phases.at(-1)).toBe('racing');
  expect(host.phases.filter((phase) => phase === 'racing')).toHaveLength(2);
  host.race.peer['onChannelMessage'](pong);
  expect(host.onRtt).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T38 a 2P race goes on after a burst of lost messages', () => {
  for (const bothWays of [true, false]) {
    const race = pair(60, 60);
    race.advance(5 * CLOCK_HZ);
    race.dropPackets = (sender) => bothWays || sender === race.host.race;
    race.advance(CLOCK_HZ);
    expect(race.host.phases.at(-1)).toBe('stalled');
    expect(race.join.phases.at(-1)).toBe('stalled');
    const hostFrame = race.host.frame;
    const joinFrame = race.join.frame;
    // In the one-way outage the host has simulated inputs the joiner still needs.
    if (!bothWays) expect(hostFrame).toBeGreaterThan(joinFrame);

    race.dropPackets = () => false;
    race.advance(CLOCK_HZ);
    expect(race.host.frame - hostFrame).toBeGreaterThan(NET.maxInputLead);
    expect(race.join.frame - joinFrame).toBeGreaterThan(NET.maxInputLead);
  }
});

// The full course steps four real GameStates, so allow more wall time on shared CI workers.
it('NEONDRIFT-T38 two phones with different screens finish the same race', { timeout: 20_000 }, () => {
  const { host, join, advance } = pair(120, 60);
  // A steady refresh-rate mismatch used to queue seconds of stale steering on the host.
  advance(10 * CLOCK_HZ);
  const { vehicle, seed, distance } = host.game;
  const steer = vehicle.lateral > roadCenterAt(seed, distance) ? -1 : 1;
  host.intent.steer = steer;
  advance(CLOCK_HZ / 5); // Allow 200 ms for both copies of the host's car to turn.
  expect(vehicle.lateralVel * steer, 'the 120 Hz driver sees the turn').toBeGreaterThan(0);
  expect(join.race.remoteGame!.vehicle.lateralVel * steer, 'the 60 Hz opponent sees the same turn').toBeGreaterThan(0);
  host.intent.steer = 0;

  for (let second = 0; second < 240 && !(host.view?.finished && join.view?.finished); second++) {
    advance(CLOCK_HZ);
  }

  expect(host.view?.finished, `host frame ${host.frame}, distance ${host.game.distance}`).toBe(true);
  expect(join.view?.finished, `join frame ${join.frame}, distance ${join.game.distance}`).toBe(true);
  expect([host.view?.result, join.view?.result].sort()).toEqual(['lose', 'win']);
  expect(host.view?.localDistance).toBe(join.view?.rivalDistance);
  expect(join.view?.localDistance).toBe(host.view?.rivalDistance);
  expect(host.phases).not.toContain('desynced');
  expect(join.phases).not.toContain('desynced');
});

it("NEONDRIFT-T43 a 2P tick reports the close passes, pickups, ramps and shield saves of this phone's car", () => {
  vi.mocked(Math.random).mockReturnValue(MOMENTS_SEED / 0x1_0000_0000);
  const { host, join, advance } = pair(MOMENTS_HOST_HZ, 60);
  const reference = startRun(
    createGameState(MOMENTS_SEED), handlingFor('pulse'), 0, MOMENTS_SEED, scoringFor('pulse'),
    GameMode.Classic, slowMoFor('pulse'), true,
  );
  const sent = new Map<number, NetIntent>();
  const send = host.race.peer.send;
  vi.spyOn(host.race.peer, 'send').mockImplementation((raw) => {
    const message = raw as Parameters<MpRace['onMessage']>[0];
    if (message.t === 'mp-input') {
      for (const { f, i } of message.w) sent.set(f, i);
    }
    send(raw);
  });

  const reused = host.race.moments;
  const seen = { closePass: false, pickup: false, ramp: false, shieldSave: false, earlierStep: false, rivalOnly: false };
  for (let tick = 0; tick < 600; tick++) {
    const firstFrame = host.frame;
    const rivalPasses = host.race.remoteGame?.score.nearMisses ?? 0;
    host.intent.steer = Math.sin(tick * 0.08);
    join.intent.steer = -host.intent.steer;
    advance(MOMENTS_TICK);

    const expected = { ...EMPTY_MOMENTS };
    for (let frame = firstFrame; frame < host.frame; frame++) {
      const intent = frame < NET.lockstepDelay ? createIntent() : toInputIntent(sent.get(frame)!);
      update(reference, intent, TIMESTEP);
      const events = reference.lastEvents;
      expected.nearMisses += events.nearMisses;
      expected.nearMissClosest = Math.min(expected.nearMissClosest, events.nearMissClosest ?? Infinity);
      expected.collected = events.collected ?? expected.collected;
      expected.shieldBlocked ||= events.shieldBlocked === true;
      expected.rampBoosts += events.rampBoosts ?? 0;
      if (frame < host.frame - 1) {
        seen.earlierStep ||= events.nearMisses > 0 || !!events.collected ||
          events.shieldBlocked === true || (events.rampBoosts ?? 0) > 0;
      }
    }

    const moments = host.race.moments;
    expect(moments, `host tick ${tick}`).toEqual(expected);
    expect(moments).toBe(reused);
    seen.closePass ||= moments.nearMisses > 0;
    seen.pickup ||= moments.collected !== null;
    seen.ramp ||= moments.rampBoosts > 0;
    seen.shieldSave ||= moments.shieldBlocked;
    seen.rivalOnly ||= moments.nearMisses === 0 && (host.race.remoteGame?.score.nearMisses ?? 0) > rivalPasses;
    if (Object.values(seen).every(Boolean)) break;
  }
  expect(seen).toEqual({ closePass: true, pickup: true, ramp: true, shieldSave: true, earlierStep: true, rivalOnly: true });
});

it('NEONDRIFT-T43 a waiting or finished 2P race reports no moments', () => {
  vi.mocked(Math.random).mockReturnValue(MOMENTS_SEED / 0x1_0000_0000);
  const { host, advance } = pair(MOMENTS_HOST_HZ, 60);
  let tick = 0;
  function driveToClosePass() {
    for (let i = 0; i < 600; i++) {
      host.intent.steer = Math.sin(tick * 0.08);
      advance(MOMENTS_TICK);
      tick++;
      if (host.race.moments.nearMisses > 0) break;
    }
    expect(host.race.moments.nearMisses).toBeGreaterThan(0);
  }

  driveToClosePass();
  // Wait for the next packet without advancing the clock or either simulation.
  const beforeWait = host.frame;
  host.race.tick(host.intent, tick * 1000 / MOMENTS_HOST_HZ);
  expect(host.frame).toBe(beforeWait);
  expect(host.race.moments).toEqual(EMPTY_MOMENTS);

  advance(CLOCK_HZ, false);
  tick += MOMENTS_HOST_HZ;
  expect(host.phases.at(-1)).toBe('stalled');
  expect(host.race.moments).toEqual(EMPTY_MOMENTS);

  driveToClosePass();
  expect(host.view?.finished).toBe(false);
  host.race['onConnState']('closed');
  expect(host.view?.finished).toBe(true);
  const finishFrame = host.frame;
  advance(MOMENTS_TICK);
  expect(host.frame).toBe(finishFrame);
  expect(host.race.moments).toEqual(EMPTY_MOMENTS);
});
