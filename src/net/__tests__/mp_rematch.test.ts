// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { CREDITS, MAX_FRAME_DT, MP_RACE, RACE_START, TIMESTEP } from '../../utils/constants';
import type { MpRace } from '../MpRace';
import { mountMpRaceUI, type MpRaceUIOptions } from '../MpRaceUI';

class Channel {
  readyState: RTCDataChannelState = 'open';
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  send: (data: string) => void = () => {};

  close() {
    this.readyState = 'closed';
    this.onclose?.();
  }
}

class StubPeer {
  static instances: StubPeer[] = [];
  readonly channel = new Channel();
  readonly iceGatheringState = 'complete';
  connectionState: RTCPeerConnectionState = 'new';
  ondatachannel?: (event: { channel: Channel }) => void;
  onconnectionstatechange?: () => void;
  localDescription?: RTCSessionDescriptionInit;

  constructor() { StubPeer.instances.push(this); }
  createDataChannel() { return this.channel; }
  async createOffer() { return { type: 'offer', sdp: 'test offer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'test answer' }; }
  async setLocalDescription(description: RTCSessionDescriptionInit) { this.localDescription = description; }
  async setRemoteDescription() {}
  close() { this.connectionState = 'closed'; }
}

function button(root: Element, label: string) {
  return Array.from(root.querySelectorAll('button')).find((element) => element.textContent === label)!;
}

const cleanups: (() => void)[] = [];

function phone(carId: string) {
  const root = document.createElement('div');
  document.body.append(root);
  const game = createGameState();
  const intent = createIntent();
  const rounds: MpRace[] = [];
  const startDistances: (number | undefined)[][] = [];
  const onResult = vi.fn<NonNullable<MpRaceUIOptions['onResult']>>();
  const onLeaveRace = vi.fn();
  cleanups.push(mountMpRaceUI(root, {
    game, localCarId: carId, onResult, onLeaveRace, onExit: vi.fn(),
    onRacing: (race) => {
      rounds.push(race);
      startDistances.push([game.distance, race.remoteGame?.distance]);
    },
  }));
  const card = root.querySelector<HTMLElement>('.race-result')!;
  return {
    root, game, intent, rounds, startDistances, card, onResult, onLeaveRace,
    rematch: button(card, 'REMATCH'),
    status: card.querySelector<HTMLElement>('[role="status"]')!,
    strip: root.querySelector<HTMLElement>('.mp-race-strip')!,
    get race() { return rounds[0]; },
    get result() { return onResult.mock.lastCall?.[0]; },
  };
}

type Packet = { from: 'host' | 'join'; data: string; t: string; r?: number; seed?: number };
const ticksPerSecond = 1 / TIMESTEP;
const countTicks = Math.ceil(RACE_START.countFrom * RACE_START.stepMs / 1000 * ticksPerSecond);

function pair({ legacyRoundZero = false, hostSteer = 0 } = {}) {
  const host = phone('pulse');
  host.intent.steer = hostSteer;
  const join = phone('nova');
  const traffic: Packet[] = [];
  let queued: (() => void)[] = [];
  let clock = 0;
  let drop: (packet: Packet) => boolean = () => false;

  button(host.root, 'HOST').click();
  const code = host.root.querySelector('[role="status"]')!.previousElementSibling!.textContent!;
  join.root.querySelector('input')!.value = code;
  button(join.root, 'JOIN').click();
  const [hostPeer, joinPeer] = StubPeer.instances;
  joinPeer.ondatachannel?.({ channel: joinPeer.channel });

  function link(from: Packet['from'], source: Channel, destination: Channel) {
    source.send = (data) => {
      const msg = JSON.parse(data);
      const packet: Packet = { from, data, t: msg.t, r: msg.r, seed: msg.seed };
      traffic.push(packet);
      if (drop(packet)) return;
      if (legacyRoundZero && msg.r === 0) {
        delete msg.r;
        data = JSON.stringify(msg);
      }
      queued.push(() => destination.onmessage?.({ data }));
    };
  }
  link('host', hostPeer.channel, joinPeer.channel);
  link('join', joinPeer.channel, hostPeer.channel);
  joinPeer.channel.onopen?.();
  hostPeer.channel.onopen?.();

  function advance(ticks: number, until: () => boolean = () => false, stepMs = TIMESTEP * 1000) {
    for (let i = 0; i < ticks && !until(); i++) {
      const deliveries = queued;
      queued = [];
      for (const deliver of deliveries) deliver();
      clock += stepMs;
      host.race?.tick(host.intent, clock);
      join.race?.tick(join.intent, clock);
    }
  }

  function waitForStart() {
    advance(countTicks + ticksPerSecond, () => host.game.distance > 0 && join.game.distance > 0);
    expect(host.game.distance).toBeGreaterThan(0);
    expect(join.game.distance).toBeGreaterThan(0);
  }

  function finish(winner: Packet['from'] = 'host') {
    waitForStart();
    const driver = winner === 'host' ? host : join;
    const rival = driver === host ? join : host;
    driver.game.distance = rival.race.remoteGame!.distance = MP_RACE.finishDistance;
    advance(ticksPerSecond);
    expect(driver.result?.result).toBe('win');
    expect(rival.result?.result).toBe('lose');
  }

  advance(ticksPerSecond, () => host.rounds.length > 0 && join.rounds.length > 0);
  // Both cars are parked through the early counts. Resume normal ticks before GO.
  const parkedMs = (RACE_START.countFrom - 1) * RACE_START.stepMs;
  const cappedStepMs = MAX_FRAME_DT * 1000;
  advance(Math.floor(parkedMs / cappedStepMs), undefined, cappedStepMs);
  waitForStart();
  advance(12);
  return {
    host, join, hostPeer, joinPeer, traffic, advance, finish, waitForStart,
    set dropPackets(filter: (packet: Packet) => boolean) { drop = filter; },
  };
}

beforeEach(() => {
  StubPeer.instances.length = 0;
  vi.stubGlobal('RTCPeerConnection', StubPeer);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') return new Response();
    const type = String(url).endsWith('offer') ? 'offer' : 'answer';
    return Response.json({ type, sdp: `test ${type}` });
  }));
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
});

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('NEONDRIFT-T57 the card of a 2P race shows the credits too', () => {
  const { host, join, advance, finish } = pair();
  for (const [driver, initialBalance] of [[host, 290], [join, 200]] as const) {
    let balance: number = initialBalance;
    driver.onResult.mockImplementation((view, showCredits) => {
      const earned = view.result === 'win' ? CREDITS.raceWin : CREDITS.raceConsolation;
      balance += earned;
      showCredits(earned, balance);
    });
  }
  const hostCredits = host.card.querySelector<HTMLElement>('.race-credits')!;
  const joinCredits = join.card.querySelector<HTMLElement>('.race-credits')!;

  finish();
  expect(hostCredits.textContent).toBe('+50 credits · 340 total');
  expect(joinCredits.textContent).toBe('+10 credits · 210 total');
  for (const [driver, credits] of [[host, hostCredits], [join, joinCredits]] as const) {
    expect(driver.card.style.display).toBe('flex');
    expect(credits.hidden).toBe(false);
    driver.rematch.click();
  }

  advance(ticksPerSecond, () => host.rounds.length === 2 && join.rounds.length === 2);
  expect(host.card.style.display).toBe('none');
  expect(join.card.style.display).toBe('none');
  finish('join');
  expect(hostCredits.textContent).toBe('+10 credits · 350 total');
  expect(joinCredits.textContent).toBe('+50 credits · 260 total');
  for (const [driver, credits] of [[host, hostCredits], [join, joinCredits]] as const) {
    expect(driver.card.style.display).toBe('flex');
    expect(credits.hidden).toBe(false);
    expect(driver.onResult).toHaveBeenCalledTimes(2);
  }
});

it('NEONDRIFT-T48 both players tap REMATCH and the same new race starts on both phones', { timeout: 20_000 }, () => {
  const { host, join, advance, finish, waitForStart } = pair({ legacyRoundZero: true });
  finish();

  for (const [first, second, roundCount] of [[host, join, 2], [join, host, 3]] as const) {
    const previousSeed = first.game.seed;
    first.rematch.click();
    advance(ticksPerSecond);
    expect(first.rounds).toHaveLength(roundCount - 1);
    expect(second.rounds).toHaveLength(roundCount - 1);

    second.rematch.click();
    advance(ticksPerSecond, () => host.rounds.length === roundCount && join.rounds.length === roundCount);
    for (const driver of [host, join]) {
      expect(driver.rounds).toEqual(Array<MpRace>(roundCount).fill(driver.race));
      expect(driver.game.seed).not.toBe(previousSeed);
      expect(driver.startDistances.at(-1)).toEqual([0, 0]);
    }
    expect(host.game.seed).toBe(join.game.seed);
    expect(host.race.remoteGame?.seed).toBe(join.game.seed);
    expect(join.race.remoteGame?.seed).toBe(host.game.seed);

    waitForStart();
    first.intent.steer = 1;
    advance(12);
    expect(first.game.vehicle.lateralVel).toBeGreaterThan(0);
    expect(second.race.remoteGame!.vehicle.lateralVel).toBeGreaterThan(0);
    finish(first === host ? 'join' : 'host');
    expect(host.strip.textContent).not.toContain('DESYNC');
    expect(join.strip.textContent).not.toContain('DESYNC');
    first.intent.steer = 0;
  }
});

it('NEONDRIFT-T48 a rematch starts although messages are lost', { timeout: 20_000 }, () => {
  const network = pair();
  const { host, join, advance, finish, traffic, waitForStart } = network;
  finish();

  // Lose every host packet for a second and the joiner's first offer. The host
  // starts during the outage and still owes the joiner the seed when it ends.
  let joinOffers = 0;
  network.dropPackets = (packet) => packet.from === 'host' || (packet.t === 'mp-again' && ++joinOffers === 1);
  host.rematch.click();
  join.rematch.click();
  advance(ticksPerSecond);
  expect(host.rounds).toHaveLength(2);
  expect(join.rounds).toHaveLength(1);

  network.dropPackets = () => false;
  advance(ticksPerSecond);
  expect(join.rounds).toHaveLength(2);
  expect(join.game.seed).toBe(host.game.seed);
  waitForStart();
  const offers = traffic.filter((packet) => packet.t === 'mp-again' && packet.r === 1);
  expect(offers.filter((packet) => packet.from === 'join').every((packet) => packet.seed === undefined)).toBe(true);
  expect(new Set(offers.filter((packet) => packet.from === 'host').map((packet) => packet.seed))).toEqual(new Set([host.game.seed]));
  const offerCount = offers.length;
  advance(ticksPerSecond);
  expect(traffic.filter((packet) => packet.t === 'mp-again')).toHaveLength(offerCount);
  finish();

  // The host misses every join offer. A new-round input is enough to start it.
  let joinInputs = 0;
  network.dropPackets = (packet) => packet.from === 'join';
  host.rematch.click();
  join.rematch.click();
  advance(ticksPerSecond);
  expect(host.rounds).toHaveLength(2);
  expect(join.rounds).toHaveLength(3);
  join.intent.steer = 1;
  advance(countTicks);

  network.dropPackets = (packet) => packet.from === 'join' && (packet.t !== 'mp-input' || ++joinInputs > 1);
  advance(countTicks + 20);
  expect(host.rounds).toHaveLength(3);
  expect(host.game.seed).toBe(join.game.seed);
  expect(host.race.remoteGame!.vehicle.lateralVel).toBeGreaterThan(0);
  network.dropPackets = () => false;
  finish();
});

it('NEONDRIFT-T48 a late message of the last race does not reach the new one', () => {
  const network = pair({ hostSteer: -1 });
  const { host, join, joinPeer, advance, finish, traffic } = network;
  const oldInput = traffic.find((packet) => packet.from === 'host' && packet.t === 'mp-input')!;
  const oldSum = traffic.find((packet) => packet.from === 'host' && packet.t === 'mp-sum')!;
  finish();

  host.intent.steer = 1;
  network.dropPackets = (packet) => packet.r === 1 && packet.from === 'host' && (packet.t === 'mp-input' || packet.t === 'mp-sum');
  host.rematch.click();
  join.rematch.click();
  advance(ticksPerSecond, () => host.rounds.length === 2 && join.rounds.length === 2);
  advance(countTicks + 12);
  expect(join.race.remoteGame!.distance).toBe(0);
  expect(join.race.remoteGame!.vehicle.speed).toBe(0);
  const legacyInput = JSON.parse(oldInput.data);
  delete legacyInput.r;
  for (const data of [oldInput.data, JSON.stringify(legacyInput), oldSum.data]) {
    joinPeer.channel.onmessage?.({ data });
  }
  advance(3);
  expect(join.race.remoteGame!.distance).toBe(0);
  expect(join.race.remoteGame!.vehicle.speed).toBe(0);
  expect(join.strip.textContent).not.toContain('DESYNC');

  network.dropPackets = () => false;
  advance(24);
  expect(join.race.remoteGame!.vehicle.lateralVel).toBeGreaterThan(0);
  expect(join.strip.textContent).not.toContain('DESYNC');
  finish();
});

it('NEONDRIFT-T48 the card says who is waiting, and the next race reports its own result', () => {
  const { host, join, advance, finish } = pair();
  finish();
  expect(host.status.textContent).toBe('');
  expect(Array.from(host.card.querySelectorAll('button'), (element) => element.textContent)).toEqual(['REMATCH', 'MENU']);

  const ask = vi.spyOn(host.race, 'askRematch');
  host.rematch.focus();
  host.rematch.click();
  host.rematch.click();
  expect(host.onLeaveRace).not.toHaveBeenCalled();
  expect(ask).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(host.rematch);
  expect(host.rematch.getAttribute('aria-disabled')).toBe('true');
  expect(host.rematch.style.opacity).toBe('0.5');
  expect(host.status.textContent).toBe('Waiting for your friend to tap REMATCH.');
  advance(ticksPerSecond);
  expect(join.status.textContent).toBe('Your friend wants a rematch.');

  join.rematch.click();
  advance(ticksPerSecond);
  for (const phone of [host, join]) {
    expect(phone.card.style.display).toBe('none');
    expect(phone.status.textContent).toBe('');
    expect(phone.onResult).toHaveBeenCalledOnce();
    expect(phone.rounds).toHaveLength(2);
  }
  finish('join');
  expect(host.card.style.display).toBe('flex');
  expect(host.rematch.hasAttribute('aria-disabled')).toBe(false);
  expect(host.onResult.mock.calls.map(([view]) => view.result)).toEqual(['win', 'lose']);
  expect(join.onResult.mock.calls.map(([view]) => view.result)).toEqual(['lose', 'win']);

  // Only one phone listens for keys at a time outside of this shared test window.
  button(join.card, 'MENU').click();
  host.rematch.focus();
  host.rematch.click();
  host.rematch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(host.onLeaveRace).not.toHaveBeenCalled();
});

it("NEONDRIFT-T48 a friend who left can't be asked for a rematch", () => {
  const race = pair();
  race.finish();
  const { host, join, hostPeer, advance } = race;
  join.rematch.click();
  advance(ticksPerSecond);
  hostPeer.connectionState = 'failed';
  hostPeer.onconnectionstatechange?.();
  expect(host.status.textContent).toBe('Your friend left.');
  expect(host.rematch.hidden).toBe(true);
  expect(host.card.querySelector('h1')?.textContent).toBe('YOU WIN');
  host.race.askRematch();
  advance(ticksPerSecond);
  expect(host.rounds).toHaveLength(1);
  expect(host.onResult).toHaveBeenCalledOnce();
  expect(host.result?.disconnected).toBe(false);

  StubPeer.instances.length = 0;
  const drop = pair();
  drop.joinPeer.channel.close();
  expect(drop.join.card.style.display).toBe('flex');
  expect(drop.join.rematch.hidden).toBe(true);
  expect(drop.join.status.hidden).toBe(true);
  expect(drop.join.result).toMatchObject({ result: 'win', disconnected: true });
});

it('NEONDRIFT-T129 both phones show the same count from their own side', { timeout: 20_000 }, () => {
  const { host, join, advance, finish } = pair();
  const subtitle = (driver: typeof host) => driver.card.querySelector('p')!.textContent;
  const rematch = (round: number) => {
    for (const driver of [host, join]) driver.rematch.click();
    advance(ticksPerSecond, () => host.rounds.length === round && join.rounds.length === round);
    expect(host.rounds).toHaveLength(round);
    expect(join.rounds).toHaveLength(round);
  };

  finish();
  expect(subtitle(host)).not.toContain('Friend');
  expect(subtitle(join)).not.toContain('Friend');

  rematch(2);
  finish('join');
  expect(subtitle(host)).toMatch(/ · You 1 : 1 Friend$/);
  expect(subtitle(join)).toMatch(/ · You 1 : 1 Friend$/);

  rematch(3);
  finish('host');
  expect(subtitle(host)).toMatch(/ · You 2 : 1 Friend$/);
  expect(subtitle(join)).toMatch(/ · You 1 : 2 Friend$/);
  expect(host.card.querySelectorAll('.race-tally')).toHaveLength(1);
  expect(join.card.querySelectorAll('.race-tally')).toHaveLength(1);
});
