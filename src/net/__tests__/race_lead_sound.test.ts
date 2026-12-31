// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { AUDIO, MP_RACE, RACE_START, TIMESTEP } from '../../utils/constants';
import type { BotRace } from '../BotRace';
import { mountBotRaceUI } from '../BotRaceUI';
import type { MpRace } from '../MpRace';
import { mountMpRaceUI } from '../MpRaceUI';
import type { PeerEvents } from '../PeerConnection';

const SEED = 123;
const PASS_GAP = MP_RACE.leadChangeDeadband * 2;

function press(root: HTMLElement, label: string) {
  Array.from(root.querySelectorAll('button')).find((button) => button.textContent === label)!.click();
}

it('NEONDRIFT-T90 a race against the computer reports each change of the lead once', () => {
  const game = createGameState(SEED);
  const onLeadChange = vi.fn();
  let race!: BotRace;
  onTestFinished(mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => SEED,
    onRacing: (attempt) => { race = attempt; },
    onLeadChange,
    onExit: () => {},
  }));
  press(document.body, 'MEDIUM');
  const intent = createIntent();
  for (let left = RACE_START.countFrom; left > 0; left--) race.tick(intent, RACE_START.stepMs / 1000);
  const toast = document.querySelector('.race-toast');
  expect(toast?.textContent).toBe('GO!');
  expect(onLeadChange).not.toHaveBeenCalled();

  race.rivalGame!.distance = game.distance + PASS_GAP;
  race.tick(intent, TIMESTEP);
  expect(onLeadChange.mock.calls).toEqual([[false]]);
  expect(toast?.textContent).toBe('PASSED');
  race.tick(intent, TIMESTEP);
  expect(onLeadChange).toHaveBeenCalledTimes(1);

  game.distance = race.rivalGame!.distance + PASS_GAP;
  race.tick(intent, TIMESTEP);
  expect(onLeadChange.mock.calls).toEqual([[false], [true]]);
  expect(toast?.textContent).toBe('OVERTAKE!');
  race.tick(intent, TIMESTEP);
  expect(onLeadChange).toHaveBeenCalledTimes(2);
});

type Message = Parameters<MpRace['onMessage']>[0];
type Transport = { events: PeerEvents; send: (message: Message) => void };
const transports: Transport[] = [];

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

function mountPhone(isHost: boolean) {
  const root = document.createElement('div');
  document.body.append(root);
  const game = createGameState(SEED);
  const intent = createIntent();
  const onLeadChange = vi.fn();
  let race!: MpRace;
  const leave = mountMpRaceUI(root, {
    game,
    localCarId: isHost ? 'pulse' : 'nova',
    onRacing: (attempt) => { race = attempt; },
    onLeadChange,
    onExit: () => {},
  });
  onTestFinished(() => { leave(); root.remove(); });
  if (!isHost) root.querySelector('input')!.value = 'TEST';
  press(root, isHost ? 'HOST' : 'JOIN');
  return { root, game, onLeadChange, get race() { return race; }, tick: (now: number) => race.tick(intent, now) };
}

it('NEONDRIFT-T90 both phones of a 2P race report the lead from their own side', () => {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.25);
  onTestFinished(() => { random.mockRestore(); transports.length = 0; });
  const host = mountPhone(true);
  const join = mountPhone(false);
  const [hostWire, joinWire] = transports;
  let queued: (() => void)[] = [];
  hostWire.send = (message) => queued.push(() => joinWire.events.onMessage?.(message));
  joinWire.send = (message) => queued.push(() => hostWire.events.onMessage?.(message));
  const deliver = () => {
    const batch = queued;
    queued = [];
    for (const receive of batch) receive();
  };
  joinWire.events.onState?.('connected');
  hostWire.events.onState?.('connected');
  deliver(); // hello
  deliver(); // ready

  let now = 0;
  const tickMs = 1000 / 64;
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      deliver();
      now += tickMs;
      host.tick(now);
      join.tick(now);
    }
  };
  const countTicks = Math.ceil(RACE_START.countFrom * RACE_START.stepMs / tickMs);
  advance(countTicks + 12);
  for (const phone of [host, join]) {
    expect(phone.root.querySelector('.race-toast')?.textContent).toBe('GO!');
    expect(phone.onLeadChange).not.toHaveBeenCalled();
  }

  // Both phones initially count themselves ahead. Establish the host's lead on both simulations.
  host.game.distance = join.race.remoteGame!.distance = join.game.distance + PASS_GAP;
  advance(4);
  expect(host.onLeadChange).not.toHaveBeenCalled();
  expect(join.onLeadChange.mock.calls).toEqual([[false]]);

  join.game.distance = host.race.remoteGame!.distance = host.game.distance + PASS_GAP;
  advance(4);
  expect(host.onLeadChange.mock.calls).toEqual([[false]]);
  expect(join.onLeadChange.mock.calls).toEqual([[false], [true]]);
  expect(host.root.querySelector('.race-toast')?.textContent).toBe('PASSED');
  expect(join.root.querySelector('.race-toast')?.textContent).toBe('OVERTAKE!');
});

function audioParam() {
  return { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
}

function audioNode() {
  return {
    type: '',
    gain: audioParam(),
    frequency: audioParam(),
    delayTime: audioParam(),
    connect: <T>(node: T) => node,
    start: vi.fn(),
    stop: vi.fn(),
  };
}

class StubAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 2;
  readonly sampleRate = 48_000;
  readonly destination = {};
  createGain = audioNode;
  createBiquadFilter = vi.fn(audioNode);
  createOscillator = vi.fn(audioNode);
  createDelay = audioNode;
  createBufferSource = vi.fn(audioNode);

  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  async resume() { this.state = 'running'; }
}

it('NEONDRIFT-T90 taking the lead rises and losing it falls', async () => {
  const ctx = new StubAudioContext();
  vi.stubGlobal('AudioContext', class { constructor() { return ctx; } });
  const windowListeners = vi.spyOn(window, 'addEventListener');
  const documentListeners = vi.spyOn(document, 'addEventListener');
  onTestFinished(() => {
    for (const args of windowListeners.mock.calls) window.removeEventListener(...args);
    for (const args of documentListeners.mock.calls) document.removeEventListener(...args);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const audio = new AudioEngine();
  await audio.resume();
  const low = AUDIO.whooshHz;
  const high = low * AUDIO.whooshSweep;
  expect(AUDIO.overtakeHz[1]).toBeGreaterThan(AUDIO.overtakeHz[0]);
  expect(AUDIO.passedHz[1]).toBeLessThan(AUDIO.passedHz[0]);
  for (const [leads, notes, from, to] of [
    [true, AUDIO.overtakeHz, low, high],
    [false, AUDIO.passedHz, high, low],
  ] as const) {
    ctx.createOscillator.mockClear();
    ctx.createBiquadFilter.mockClear();
    ctx.createBufferSource.mockClear();
    audio.playLeadChange(leads);

    const { currentTime } = ctx;
    const tones = ctx.createOscillator.mock.results.map(({ value }) => value);
    expect(tones).toHaveLength(2);
    expect(tones.map((tone) => tone.frequency.value)).toEqual(notes);
    tones.forEach((tone, index) => {
      const start = currentTime + index * AUDIO.milestoneNoteGap;
      expect(tone.start).toHaveBeenCalledExactlyOnceWith(start);
      expect(tone.stop).toHaveBeenCalledExactlyOnceWith(start + AUDIO.milestoneStop);
    });

    expect(ctx.createBiquadFilter).toHaveBeenCalledOnce();
    const band = ctx.createBiquadFilter.mock.results[0].value;
    expect(band.type).toBe('bandpass');
    expect(band.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(from, currentTime);
    expect(band.frequency.exponentialRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(to, currentTime + AUDIO.whooshDecay);
    expect(ctx.createBufferSource).toHaveBeenCalledOnce();
    const rush = ctx.createBufferSource.mock.results[0].value;
    expect(rush.start).toHaveBeenCalledExactlyOnceWith(currentTime);
    expect(rush.stop).toHaveBeenCalledExactlyOnceWith(currentTime + AUDIO.whooshStop);
  }

  ctx.createOscillator.mockClear();
  ctx.createBiquadFilter.mockClear();
  ctx.createBufferSource.mockClear();
  ctx.state = 'suspended';
  audio.playLeadChange(true);
  audio.playLeadChange(false);
  expect(ctx.createOscillator).not.toHaveBeenCalled();
  expect(ctx.createBiquadFilter).not.toHaveBeenCalled();
  expect(ctx.createBufferSource).not.toHaveBeenCalled();
});

it('NEONDRIFT-T90 no other race sound starts like a change of the lead', () => {
  const fanfares = [AUDIO.milestoneHz, AUDIO.newBestHz, AUDIO.shieldSaveHz, AUDIO.rankUpHz, AUDIO.raceWinHz, AUDIO.raceLoseHz];
  for (const notes of [AUDIO.overtakeHz, AUDIO.passedHz]) {
    expect(fanfares.map(([first]) => first)).not.toContain(notes[0]);
    for (const note of notes) expect(note).toBeLessThan(AUDIO.pickupHzLow);
  }
});
