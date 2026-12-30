// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { MP_RACE, NET, RACE_START, VEHICLE } from '../../utils/constants';
import { MpRace, type MpPhase } from '../MpRace';
import { mountMpRaceUI } from '../MpRaceUI';
import type { PeerEvents } from '../PeerConnection';

type Message = Parameters<MpRace['onMessage']>[0];
type Side = 'host' | 'join';
type Packet = { from: Side; message: Message };
type Transport = { events: PeerEvents; send: (message: Message) => void };
const transports: Transport[] = [];
const cleanups: (() => void)[] = [];
const ticksPerSecond = 64;
const countTicks = Math.ceil(RACE_START.countFrom * RACE_START.stepMs / 1000 * ticksPerSecond);

vi.mock('../PeerConnection', () => ({
  PeerConnection: class {
    readonly events: PeerEvents;
    constructor(events: PeerEvents) {
      this.events = events;
      transports.push(this);
    }
    async host() { this.events.onCode?.('TEST'); }
    async join() {}
    send: Transport['send'] = () => {};
    close() {}
  },
}));

function connect() {
  const [host, join] = transports.slice(-2);
  const traffic: Packet[] = [];
  let queued: (() => void)[] = [];
  let clock = 0;
  let drop: (packet: Packet) => boolean = () => false;
  const link = (from: Side, source: Transport, destination: Transport) => {
    source.send = (message) => {
      const packet = { from, message };
      traffic.push(packet);
      if (!drop(packet)) queued.push(() => destination.events.onMessage?.(message));
    };
  };
  const deliver = () => {
    const batch = queued;
    queued = [];
    for (const receive of batch) receive();
  };
  link('host', host, join);
  link('join', join, host);
  join.events.onState?.('connected');
  host.events.onState?.('connected');
  deliver(); // hello
  deliver(); // ready
  return {
    traffic,
    host,
    join,
    setDrop(filter: typeof drop) { drop = filter; },
    advance(ticks: number, tick: (now: number) => void) {
      for (let i = 0; i < ticks; i++) {
        deliver();
        clock += 1000 / ticksPerSecond;
        tick(clock);
      }
    },
  };
}

function button(root: HTMLElement, label: string) {
  return Array.from(root.querySelectorAll('button')).find((el) => el.textContent === label)!;
}

function mountPhone(side: Side) {
  const root = document.createElement('div');
  document.body.append(root);
  const game = createGameState();
  const intent = createIntent();
  const counts: number[] = [];
  const displayed: (string | null | undefined)[] = [];
  const onResult = vi.fn();
  let race: MpRace;
  cleanups.push(mountMpRaceUI(root, {
    game,
    localCarId: side === 'host' ? 'pulse' : 'nova',
    onRacing: (attempt) => { race = attempt; },
    onStartCount: (left) => {
      counts.push(left);
      displayed.push(root.querySelector(left ? '.race-count' : '.race-toast')?.textContent);
    },
    onResult,
    onExit: vi.fn(),
  }));
  if (side === 'join') root.querySelector('input')!.value = 'TEST';
  button(root, side === 'host' ? 'HOST' : 'JOIN').click();
  return {
    root, game, intent, onResult, counts, displayed,
    get race() { return race; },
    get count() { return root.querySelector('.race-count')?.textContent; },
    toast: root.querySelector<HTMLElement>('.race-toast')!,
    strip: root.querySelector<HTMLElement>('.mp-race-strip')!,
    card: root.querySelector<HTMLElement>('.race-result')!,
  };
}

function mountedPair() {
  const host = mountPhone('host');
  const join = mountPhone('join');
  const wire = connect();
  const advance = (ticks: number, joinActive = true) => wire.advance(ticks, (now) => {
    host.race.tick(host.intent, now);
    if (joinActive) join.race.tick(join.intent, now);
  });
  advance(1);
  return { host, join, wire, advance };
}

function cars(phone: ReturnType<typeof mountPhone>) {
  return [phone.game, phone.race.remoteGame!];
}

function expectStopped(...phones: ReturnType<typeof mountPhone>[]) {
  for (const car of phones.flatMap(cars)) {
    expect(car.distance).toBe(0);
    expect(car.vehicle.speed).toBe(0);
  }
}

beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.25));
afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  transports.length = 0;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('NEONDRIFT-T63 a 2P race counts 3, 2, 1 on both phones while the cars stand still', () => {
  const { host, join, wire, advance } = mountedPair();
  host.intent.deploySlowMo = true;
  for (let tick = 0; tick < countTicks; tick++) {
    expectStopped(host, join);
    advance(1);
  }
  expectStopped(host, join);
  expect(host.intent.deploySlowMo).toBe(false);
  expect(wire.traffic.some(({ message }) => message.t === 'mp-input')).toBe(false);
  advance(12);
  for (const phone of [host, join]) {
    expect(phone.counts).toEqual([3, 2, 1, 0]);
    expect(phone.displayed).toEqual(['3', '2', '1', 'GO!']);
    expect(phone.count).toBeUndefined();
    expect(phone.toast.style.opacity).toBe('1');
    for (const car of cars(phone)) expect(car.distance).toBeGreaterThan(0);
  }
});

it("NEONDRIFT-T63 the cars wait until the friend's phone has counted too", () => {
  const { host, join, wire, advance } = mountedPair();
  advance(10 * ticksPerSecond, false);
  expect(host.count).toBe('1');
  expect(host.strip.textContent).toBe('waiting for opponent…');
  expect(join.counts).toEqual([3]);
  expectStopped(host, join);

  advance(1);
  expect(join.count).toBe('3');
  expectStopped(host, join);
  for (let tick = 0; tick < countTicks + 12 && join.counts.at(-1) !== 0; tick++) {
    advance(1);
  }
  expect(join.displayed).toEqual(['3', '2', '1', 'GO!']);
  // The returning phone already has its peer's input, but must send its own before GO!.
  expect(wire.traffic.some(({ from, message }) => from === 'join' && message.t === 'mp-input')).toBe(true);
  advance(12);
  expect(host.displayed).toEqual(['3', '2', '1', 'GO!']);
  expect(host.strip.textContent).toBe('RACING · 2P');
  for (const car of [host, join].flatMap(cars)) expect(car.distance).toBeGreaterThan(0);
});

it('NEONDRIFT-T63 GO! leaves after its time', () => {
  vi.useFakeTimers();
  const { host, join, advance } = mountedPair();
  advance(countTicks + 12);
  vi.advanceTimersByTime(MP_RACE.toastDurationMs - 1);
  for (const { toast } of [host, join]) {
    expect(toast.textContent).toBe('GO!');
    expect(toast.style.opacity).toBe('1');
  }
  vi.advanceTimersByTime(1);
  for (const { toast } of [host, join]) expect(toast.style.opacity).toBe('0');
});

it('NEONDRIFT-T63 a rematch counts down again, and a late input of the last race does not start it', () => {
  const { host, join, wire, advance } = mountedPair();
  advance(countTicks + 12);
  const oldInput = wire.traffic.find(({ from, message }) => from === 'host' && message.t === 'mp-input')!.message;
  host.game.distance = join.race.remoteGame!.distance = MP_RACE.finishDistance;
  advance(12);
  wire.setDrop(({ from, message }) => from === 'host' && message.t === 'mp-input');
  button(host.root, 'REMATCH').click();
  button(join.root, 'REMATCH').click();
  advance(countTicks + 12);

  expect(join.displayed).toEqual(['3', '2', '1', 'GO!', '3', '2', '1']);
  wire.join.events.onMessage?.(oldInput);
  advance(12);
  expect(join.count).toBe('1');
  expectStopped(join);
  wire.setDrop(() => false);
  advance(12);
  for (const phone of [host, join]) {
    expect(phone.displayed).toEqual(['3', '2', '1', 'GO!', '3', '2', '1', 'GO!']);
    for (const car of cars(phone)) expect(car.distance).toBeGreaterThan(0);
  }
});

it('NEONDRIFT-T63 a 2P race starts although the first messages are lost', () => {
  const { host, join, wire, advance } = mountedPair();
  const lost = { host: 0, join: 0 };
  wire.setDrop(({ from, message }) => message.t === 'mp-input' && ++lost[from] <= 3);
  advance(countTicks + 4);
  expect(lost).toEqual({ host: 3, join: 3 });
  expectStopped(host, join);
  advance(20);
  for (const phone of [host, join]) {
    expect(phone.counts).toEqual([3, 2, 1, 0]);
    expect(phone.strip.textContent).not.toContain('DESYNC');
    for (const car of cars(phone)) expect(car.distance).toBeGreaterThan(0);
  }
  expect(host.game.distance).toBe(join.race.remoteGame!.distance);
  expect(join.game.distance).toBe(host.race.remoteGame!.distance);
});

it('NEONDRIFT-T63 the race after the count is the same as one without it', () => {
  function drive(hostCount: number, joinCount: number) {
    const phone = (isHost: boolean, countFrom: number) => {
      const game = createGameState();
      const intent = createIntent();
      const phases: MpPhase[] = [];
      const counts: number[] = [];
      const race = new MpRace(isHost, isHost ? 'pulse' : 'nova', {
        onPhase: (phase) => phases.push(phase),
        onStartCount: (left) => {
          counts.push(left);
          for (const car of [game, race.remoteGame!]) {
            expect(car.distance).toBe(0);
            expect(car.vehicle.speed).toBe(left > 0 ? 0 : VEHICLE.startSpeed);
          }
        },
      }, countFrom);
      race.bindLocalGame(game);
      return { race, game, intent, phases, counts, countFrom };
    };
    const host = phone(true, hostCount);
    const join = phone(false, joinCount);
    const wire = connect();
    const nextInput: Record<Side, number> = { host: NET.lockstepDelay, join: NET.lockstepDelay };
    let seen = 0;
    const target = 600;
    for (let tick = 0; tick < countTicks + 2 * target; tick++) {
      if (host.race['ls'].frame >= target && join.race['ls'].frame >= target) break;
      wire.advance(1, (now) => {
        host.intent.steer = Math.sin(nextInput.host / 40) / 4;
        join.intent.steer = Math.cos(nextInput.join / 30) / 4;
        if (host.race['ls'].frame < target) host.race.tick(host.intent, now);
        if (join.race['ls'].frame < target) join.race.tick(join.intent, now);
      });
      for (const { from, message } of wire.traffic.slice(seen)) {
        if (message.t === 'mp-input') nextInput[from] = (message.w.at(-1)?.f ?? nextInput[from] - 1) + 1;
      }
      seen = wire.traffic.length;
    }
    return [host, join].map(({ race, phases, game, counts, countFrom }) => {
      expect(counts).toEqual(countFrom > 0 ? [3, 2, 1, 0] : []);
      expect(race['ls'].frame).toBe(target);
      expect(phases).not.toContain('desynced');
      return [game, race.remoteGame!].map(({ seed, distance, vehicle }) => [seed, distance, vehicle.lateral, vehicle.speed]);
    });
  }
  const baseline = drive(0, 0);
  expect(baseline[0]).toEqual([...baseline[1]].reverse());
  expect(drive(RACE_START.countFrom, RACE_START.countFrom)).toEqual(baseline);
  expect(drive(RACE_START.countFrom, 0)).toEqual(baseline);
});

it('NEONDRIFT-T63 a friend who drops out during the count ends the race as before', () => {
  const { host, join, wire, advance } = mountedPair();
  expect(host.count).toBe('3');
  expectStopped(host, join);
  wire.host.events.onState?.('closed');
  advance(countTicks + 12, false);
  expect(host.onResult).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ result: 'win', disconnected: true }),
    expect.any(Function),
  );
  expect(host.card.style.display).toBe('flex');
  expect(host.root.querySelector<HTMLElement>('.race-hud')?.style.display).toBe('none');
  expect(host.counts).toEqual([3]);
  button(host.card, 'MENU').click();
  expect(host.root.querySelector('.race-count')).toBeNull();
});
