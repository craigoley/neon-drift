// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { MP_RACE, NET, RACE_START, TIMESTEP, UI } from '../../utils/constants';
import type { WorldSum } from '../Desync';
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

const cleanups: (() => void)[] = [];
const ticksPerSecond = 1 / TIMESTEP;
const countTicks = Math.ceil(RACE_START.countFrom * RACE_START.stepMs / 1000 * ticksPerSecond);
const stoppedSubtitle = 'Your two phones no longer showed the same race. Try REMATCH. If it stops again, reload the game on both.';

function button(root: Element, label: string) {
  return Array.from(root.querySelectorAll('button')).find((element) => element.textContent === label)!;
}

function phone(carId: string) {
  const root = document.createElement('div');
  document.body.append(root);
  const game = createGameState();
  const intent = createIntent();
  const rounds: MpRace[] = [];
  const onResult = vi.fn<NonNullable<MpRaceUIOptions['onResult']>>();
  cleanups.push(mountMpRaceUI(root, {
    game, localCarId: carId, onResult, onExit: vi.fn(),
    onRacing: (race) => { rounds.push(race); },
  }));
  const card = root.querySelector<HTMLElement>('.race-result')!;
  return {
    root, game, intent, rounds, card, onResult,
    rematch: button(card, 'REMATCH'),
    menu: button(card, 'MENU'),
    strip: root.querySelector<HTMLElement>('.mp-race-strip')!,
    get race() { return rounds[0]; },
    get result() { return onResult.mock.lastCall?.[0]; },
  };
}

type Packet = { from: 'host' | 'join'; data: string; t: string; r?: number };

function pair() {
  const host = phone('pulse');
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
      const { t, r } = JSON.parse(data);
      const packet = { from, data, t, r };
      traffic.push(packet);
      if (!drop(packet)) queued.push(() => destination.onmessage?.({ data }));
    };
  }
  link('host', hostPeer.channel, joinPeer.channel);
  link('join', joinPeer.channel, hostPeer.channel);
  joinPeer.channel.onopen?.();
  hostPeer.channel.onopen?.();

  function advance(ticks: number, until: () => boolean = () => false) {
    for (let i = 0; i < ticks && !until(); i++) {
      const deliveries = queued;
      queued = [];
      for (const deliver of deliveries) deliver();
      clock += TIMESTEP * 1000;
      host.race?.tick(host.intent, clock);
      join.race?.tick(join.intent, clock);
    }
  }

  function waitForStart() {
    advance(countTicks + ticksPerSecond, () => host.game.distance > 0 && join.game.distance > 0);
    expect(host.game.distance).toBeGreaterThan(0);
    expect(join.game.distance).toBeGreaterThan(0);
  }

  function finish() {
    host.game.distance = join.race.remoteGame!.distance = MP_RACE.finishDistance;
    advance(ticksPerSecond);
    expect(host.result?.result).toBe('win');
    expect(join.result?.result).toBe('lose');
  }

  waitForStart();
  advance(12);
  return {
    host, join, hostPeer, joinPeer, traffic, advance, finish, waitForStart,
    set dropPackets(filter: (packet: Packet) => boolean) { drop = filter; },
  };
}

function distances(driver: ReturnType<typeof phone>) {
  return [driver.game.distance, driver.race.remoteGame!.distance];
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
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('NEONDRIFT-T80 a race that splits stops on both phones and says what to do', () => {
  const { host, join, advance, traffic } = pair();
  host.race.remoteGame!.vehicle.lateral += 1;
  advance(ticksPerSecond, () => !!host.result && !!join.result);

  const stoppedDistances = [distances(host), distances(join)];
  // Flush any inputs already in flight, then check that race traffic has stopped.
  advance(2);
  const stoppedTraffic = traffic.length;
  advance(ticksPerSecond);
  expect([distances(host), distances(join)]).toEqual(stoppedDistances);
  expect(traffic.slice(stoppedTraffic).filter(({ t }) => t === 'mp-input' || t === 'mp-void')).toEqual([]);

  for (const driver of [host, join]) {
    expect(driver.card.style.display).toBe('flex');
    expect(driver.card.style.getPropertyValue('--crash-reveal')).toBe('0ms');
    const title = driver.card.querySelector('h1')!;
    expect(title.textContent).toBe('RACE STOPPED');
    expect(title.style.color).toBe('rgb(0, 255, 255)');
    expect(driver.card.querySelector('p')?.textContent).toBe(stoppedSubtitle);
    expect(driver.rematch.hidden).toBe(false);
    expect(driver.menu.hidden).toBe(false);
    expect(driver.onResult).toHaveBeenCalledOnce();
    expect(driver.result).toMatchObject({ finished: true, result: null, disconnected: false, voided: true });
    expect(driver.strip.textContent).not.toContain('DESYNC');
  }
});

it('NEONDRIFT-T80 both phones stop although messages are lost', () => {
  const network = pair();
  const { host, join, advance, traffic } = network;
  let voidReplies = 0;
  network.dropPackets = ({ from, t }) =>
    (from === 'host' && t === 'mp-sum') || (t === 'mp-void' && ++voidReplies <= 3);

  host.race.remoteGame!.vehicle.lateral += 1;
  advance(ticksPerSecond, () => voidReplies >= 3);
  expect(voidReplies).toBeGreaterThanOrEqual(3);
  expect(host.result?.voided).toBe(true);
  expect(join.onResult).not.toHaveBeenCalled();
  advance(ticksPerSecond, () => !!join.result);
  expect(join.result?.voided).toBe(true);
  const replies = traffic.filter(({ t }) => t === 'mp-void');
  expect(replies.length).toBeGreaterThan(3);
  expect(new Set(replies.map(({ from }) => from))).toEqual(new Set(['host']));
  expect(console.error).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T80 REMATCH after a stopped race starts the same new race on both phones', { timeout: 20_000 }, () => {
  const network = pair();
  const { host, join, joinPeer, advance, finish, waitForStart, traffic } = network;
  const previousSeed = host.game.seed;
  let holdVoid = true;
  network.dropPackets = ({ from, t }) =>
    from === 'host' && (t === 'mp-sum' || (holdVoid && t === 'mp-void'));

  host.race.remoteGame!.vehicle.lateral += 1;
  advance(ticksPerSecond, () => !!host.result);
  expect(host.result?.voided).toBe(true);
  expect(join.onResult).not.toHaveBeenCalled();
  host.rematch.click();
  advance(ticksPerSecond);
  expect(join.card.style.display).toBe('none');
  expect(traffic.some(({ from, t, r }) => from === 'host' && t === 'mp-again' && r === 1)).toBe(true);

  holdVoid = false;
  advance(ticksPerSecond, () => !!join.result);
  expect(join.result?.voided).toBe(true);
  expect(join.card.querySelector('[role="status"]')?.textContent).toBe('Your friend wants a rematch.');
  join.rematch.click();
  advance(ticksPerSecond, () => host.rounds.length === 2 && join.rounds.length === 2);
  expect(host.rounds).toHaveLength(2);
  expect(join.rounds).toHaveLength(2);
  expect(host.game.seed).not.toBe(previousSeed);
  for (const driver of [host, join]) {
    expect(driver.game.seed).toBe(host.game.seed);
    expect(driver.race.remoteGame!.seed).toBe(host.game.seed);
    expect(driver.card.style.display).toBe('none');
  }
  waitForStart();
  const stale = traffic.find(({ t, r }) => t === 'mp-void' && r === 0)!;
  joinPeer.channel.onmessage?.({ data: stale.data });
  advance(12);
  for (const driver of [host, join]) {
    expect(driver.race.remoteGame!.distance).toBeGreaterThan(0);
    expect(driver.onResult).toHaveBeenCalledOnce();
  }

  network.dropPackets = () => false;
  finish();
  expect(host.onResult.mock.calls.map(([view]) => view.result)).toEqual([null, 'win']);
  expect(join.onResult.mock.calls.map(([view]) => view.result)).toEqual([null, 'lose']);
});

it('NEONDRIFT-T80 a difference too small to see leaves the race and its strip alone', { timeout: 20_000 }, () => {
  const network = pair();
  const { host, join, hostPeer, advance } = network;
  network.dropPackets = ({ from, t }) => from === 'host' && t === 'mp-sum';
  const stripStyle = host.strip.style.cssText;
  host.race.remoteGame!.vehicle.lateral += 1e-9;
  const before = [host.game.distance, join.game.distance];
  advance(3 * ticksPerSecond);
  expect(console.error).toHaveBeenCalledTimes(2);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('join.lat'));

  for (const [driver, distance] of [[host, before[0]], [join, before[1]]] as const) {
    expect(driver.game.distance).toBeGreaterThan(distance);
    expect(driver.onResult).not.toHaveBeenCalled();
    expect(driver.card.style.display).toBe('none');
    expect(driver.strip.textContent).not.toContain('DESYNC');
  }
  hostPeer.channel.send(JSON.stringify({ t: '__ping', sentAt: performance.now() - 100 }));
  advance(2);
  expect(host.strip.textContent).toMatch(/^2P · [1-9]\d{2,} ms$/);
  expect(host.strip.style.cssText).toBe(stripStyle);

  // A later visible split still stops the round without repeating the diagnostic.
  host.race.remoteGame!.vehicle.lateral += 1;
  advance(ticksPerSecond);
  expect(host.result?.voided).toBe(true);
  expect(join.result?.voided).toBe(true);
  expect(console.error).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T80 a race that has its result keeps it', () => {
  const network = pair();
  const { host, join, hostPeer, joinPeer, advance, finish, traffic } = network;
  network.dropPackets = ({ t }) => t === 'mp-sum';
  const firstWithheld = traffic.length;
  advance(NET.desyncCheckFrames + 2);
  const withheld = traffic.slice(firstWithheld).filter(({ t }) => t === 'mp-sum');
  finish();
  const cards = [host.card.textContent, join.card.textContent];
  expect(host.card.querySelector('h1')?.textContent).toBe('YOU WIN');
  expect(join.card.querySelector('h1')?.textContent).toBe('YOU LOSE');

  for (const [from, receiver] of [['join', hostPeer], ['host', joinPeer]] as const) {
    const packet = withheld.find((message) => message.from === from)!;
    const checksum = JSON.parse(packet.data) as { t: 'mp-sum'; r: number; sum: WorldSum };
    checksum.sum.join.lat += 1;
    receiver.channel.onmessage?.({ data: JSON.stringify(checksum) });
    receiver.channel.onmessage?.({ data: JSON.stringify({ t: 'mp-void', r: checksum.r }) });
  }
  advance(ticksPerSecond);
  expect([host.card.textContent, join.card.textContent]).toEqual(cards);
  for (const driver of [host, join]) {
    expect(driver.card.style.getPropertyValue('--crash-reveal')).toBe(`${UI.crashRevealMs}ms`);
    expect(driver.onResult).toHaveBeenCalledOnce();
    expect(driver.result?.voided).toBe(false);
  }
  expect(console.error).not.toHaveBeenCalled();
});
