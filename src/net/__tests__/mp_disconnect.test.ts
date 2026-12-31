/**
 * MP disconnect handling. A brief transport drop can recover and the lockstep race
 * can resume. A lasting drop, hard failure, or channel closure gives the survivor
 * a win. Stub WebRTC and drive the events wired by the real PeerConnection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MpRace, type MpPhase, type MpRaceView } from '../MpRace';
import { PeerConnection } from '../PeerConnection';
import { createGameState, GameMode, startRun } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { handlingFor, MP_RACE, NET, scoringFor, slowMoFor, TIMESTEP } from '../../utils/constants';

interface FakeChannel {
  readyState: RTCDataChannelState;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
}

/** Minimal RTCPeerConnection stub: enough to construct PeerConnection + fire a drop. */
class FakePC {
  connectionState: RTCPeerConnectionState = 'new';
  iceGatheringState = 'complete';
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: unknown = null;
  localDescription = { type: 'offer', sdp: 'x' };
  createDataChannel(): FakeChannel {
    return { readyState: 'open', send() {}, close() {}, onopen: null, onclose: null, onmessage: null };
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.connectionState = 'closed';
    this.onconnectionstatechange?.();
  }
}

const startCar = (seed: number, carId: string) =>
  startRun(createGameState(seed), handlingFor(carId), 0, seed, scoringFor(carId), GameMode.Classic, slowMoFor(carId), true);

afterEach(() => vi.unstubAllGlobals());

describe('MP disconnect — survivor wins, race ends, no hang', () => {
  it('a mid-race connection drop finishes the race for the survivor', () => {
    vi.stubGlobal('RTCPeerConnection', FakePC);
    const views: MpRaceView[] = [];
    const onDisconnect = vi.fn();
    const race = new MpRace(true, 'pulse', { onDisconnect, onRaceState: (v) => views.push(v) });

    // Force the racing state (bypass the WebRTC handshake, which needs the network).
    const r = race as unknown as { racing: boolean; everRaced: boolean; localGame: unknown; remoteGame: unknown };
    race.bindLocalGame(startCar(123, 'pulse'));
    r.remoteGame = startCar(123, 'nova');
    r.racing = true;
    r.everRaced = true;

    // The opponent drops: fire the peer connection's 'failed' transition.
    const pc = (race.peer as unknown as { pc: FakePC }).pc;
    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.();

    expect(onDisconnect, 'disconnect was surfaced').toHaveBeenCalledOnce();

    // The survivor's tick must report a finished/disconnected race (a WIN) and NOT
    // stall waiting on the gone peer.
    const ticked = race.tick(createIntent());
    expect(ticked).toBe(true);
    const last = views.at(-1)!;
    expect(last.finished, 'race ended').toBe(true);
    expect(last.disconnected, 'flagged as a disconnect').toBe(true);
    expect(last.result, 'survivor wins by default').toBe('win');
  });

  it('the joiner is the survivor if it is the one left (perspective is correct)', () => {
    vi.stubGlobal('RTCPeerConnection', FakePC);
    const views: MpRaceView[] = [];
    const race = new MpRace(false, 'nova', { onRaceState: (v) => views.push(v) }); // isHost=false
    const r = race as unknown as { racing: boolean; everRaced: boolean; remoteGame: unknown };
    race.bindLocalGame(startCar(7, 'nova'));
    r.remoteGame = startCar(7, 'pulse');
    r.racing = true;
    r.everRaced = true;

    const pc = (race.peer as unknown as { pc: FakePC }).pc;
    pc.connectionState = 'failed';
    pc.onconnectionstatechange?.(); // the opponent drops

    race.tick(createIntent());
    expect(views.at(-1)!.result).toBe('win'); // the joiner-survivor wins
  });
});

describe('MP race HUD state — position, gap, and the overtake alert', () => {
  it('computes the gap + leader and fires the overtake alert on a lead flip', () => {
    vi.stubGlobal('RTCPeerConnection', FakePC);
    const views: MpRaceView[] = [];
    const onLeadChange = vi.fn();
    const race = new MpRace(true, 'pulse', { onRaceState: (v) => views.push(v), onLeadChange });
    const r = race as unknown as {
      localGame: { distance: number };
      remoteGame: { distance: number };
      localLeads: boolean;
      emitRaceState: () => void;
    };
    race.bindLocalGame(startCar(1, 'pulse'));
    r.remoteGame = startCar(1, 'pulse');
    r.localLeads = true;

    // Local ahead by 50 → still leading, gap +50, no alert.
    r.localGame.distance = 200;
    r.remoteGame.distance = 150;
    r.emitRaceState();
    expect(views.at(-1)!.gap).toBe(50);
    expect(views.at(-1)!.localLeads).toBe(true);
    expect(onLeadChange).not.toHaveBeenCalled();

    // Rival passes (local now behind by more than the deadband) → leader flips → alert.
    r.localGame.distance = 150;
    r.remoteGame.distance = 250;
    r.emitRaceState();
    expect(views.at(-1)!.gap).toBe(-100);
    expect(views.at(-1)!.localLeads).toBe(false);
    expect(onLeadChange).toHaveBeenCalledWith(false); // "PASSED"
    expect(onLeadChange).toHaveBeenCalledTimes(1);
  });
});

describe('MP transport drop grace period', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('RTCPeerConnection', FakePC);
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setConnectionState(pc: FakePC, state: RTCPeerConnectionState) {
    pc.connectionState = state;
    pc.onconnectionstatechange!();
  }

  function phone(isHost: boolean) {
    const game = createGameState();
    const intent = createIntent();
    const phases: MpPhase[] = [];
    const onDisconnect = vi.fn();
    const onRematch = vi.fn();
    const onRaceState = vi.fn<(view: MpRaceView) => void>();
    const race = new MpRace(isHost, isHost ? 'pulse' : 'nova', {
      onPhase: (phase) => phases.push(phase), onDisconnect, onRematch, onRaceState,
    });
    race.bindLocalGame(game);
    const pc = race.peer['pc'] as unknown as FakePC;
    const channel = pc.createDataChannel();
    race.peer['wireChannel'](channel as unknown as RTCDataChannel);
    setConnectionState(pc, 'connected');
    return {
      pc, channel, game, race, intent, phases, onDisconnect, onRematch,
      get frame() { return race['ls'].frame; },
      get view() { return onRaceState.mock.lastCall?.[0]; },
    };
  }

  function pair() {
    const host = phone(true);
    const join = phone(false);
    const deliveries: (() => void)[] = [];
    const frameMs = Math.ceil(TIMESTEP * 1000);
    let clock = 0;
    let dropping = false;

    function link(from: FakeChannel, to: FakeChannel) {
      from.send = (data) => {
        if (!dropping) deliveries.push(() => to.onmessage!({ data }));
      };
    }
    link(host.channel, join.channel);
    link(join.channel, host.channel);
    join.channel.onopen!();
    host.channel.onopen!();

    function advance(ms: number) {
      const until = clock + ms;
      while (clock < until) {
        const elapsed = Math.min(frameMs, until - clock);
        vi.advanceTimersByTime(elapsed);
        clock += elapsed;
        for (const deliver of deliveries.splice(0)) deliver();
        host.race.tick(host.intent, clock);
        join.race.tick(join.intent, clock);
      }
    }
    advance(1000);
    return {
      host, join, advance,
      set dropPackets(enabled: boolean) {
        dropping = enabled;
        if (enabled) deliveries.length = 0;
      },
    };
  }

  it('NEONDRIFT-T78 a race goes on when the connection comes back in time', () => {
    const linked = pair();
    const { host, join, advance } = linked;
    const phones = [host, join];
    linked.dropPackets = true;
    for (const { pc } of phones) setConnectionState(pc, 'disconnected');
    const outageMs = NET.dropGraceMs / 2;
    advance(outageMs);
    const stalledFrames = phones.map(({ frame, phases, view }) => {
      expect(phases.at(-1)).toBe('stalled');
      expect(view?.finished).toBe(false);
      return frame;
    });

    for (const { pc } of phones) setConnectionState(pc, 'connected');
    linked.dropPackets = false;
    advance(1000);
    const resumedFrames = phones.map(({ frame, phases }, index) => {
      expect(frame - stalledFrames[index]).toBeGreaterThan(NET.maxInputLead);
      expect(phases.at(-1)).toBe('racing');
      return frame;
    });

    advance(NET.dropGraceMs - outageMs);
    phones.forEach(({ frame, phases, view, onDisconnect }, index) => {
      expect(frame).toBeGreaterThan(resumedFrames[index]);
      expect(phases.at(-1)).toBe('racing');
      expect(phases).not.toContain('desynced');
      expect(view).toMatchObject({ finished: false, disconnected: false });
      expect(onDisconnect).not.toHaveBeenCalled();
    });
  });

  it('NEONDRIFT-T78 a friend who stays away still gives the win after the wait', () => {
    const { host } = pair();
    setConnectionState(host.pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs - 1);
    expect(host.view?.finished).toBe(false);
    expect(host.onDisconnect).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(host.view).toMatchObject({ finished: true, disconnected: true, result: 'win' });
    expect(host.onDisconnect).toHaveBeenCalledOnce();
  });

  it('NEONDRIFT-T78 a second short drop gets the whole wait again', () => {
    const { host } = pair();
    setConnectionState(host.pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs / 2);
    setConnectionState(host.pc, 'connected');
    setConnectionState(host.pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs - 1);
    expect(host.view?.finished).toBe(false);
    expect(host.onDisconnect).not.toHaveBeenCalled();

    // A repeated notification during the same drop must not extend its deadline.
    host.pc.onconnectionstatechange!();
    vi.advanceTimersByTime(1);
    expect(host.view).toMatchObject({ finished: true, disconnected: true, result: 'win' });
    expect(host.onDisconnect).toHaveBeenCalledOnce();
  });

  it('NEONDRIFT-T78 REMATCH stays through a short drop after the finish', () => {
    const { host, join, advance } = pair();
    host.game.distance = join.race.remoteGame!.distance = MP_RACE.finishDistance;
    advance(100);
    expect(host.view).toMatchObject({ finished: true, disconnected: false, result: 'win' });

    setConnectionState(host.pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs - 1);
    setConnectionState(host.pc, 'connected');
    vi.advanceTimersByTime(NET.dropGraceMs);
    expect(host.onRematch).not.toHaveBeenCalled();

    setConnectionState(host.pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs - 1);
    expect(host.onRematch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(host.onRematch).toHaveBeenCalledExactlyOnceWith('gone');
    expect(host.view).toMatchObject({ finished: true, disconnected: false, result: 'win' });
  });

  it('NEONDRIFT-T78 a friend who leaves still ends the race at once', () => {
    for (const duringDrop of [false, true]) {
      const { host, join } = pair();
      const onState = vi.spyOn(join.race.peer['events'], 'onState');
      host.channel.close = () => {
        join.channel.readyState = 'closed';
        join.channel.onclose!();
      };
      if (duringDrop) {
        setConnectionState(join.pc, 'disconnected');
        vi.advanceTimersByTime(NET.dropGraceMs / 2);
        expect(join.view?.finished).toBe(false);
      }

      host.race.close();
      expect(join.view).toMatchObject({ finished: true, disconnected: true, result: 'win' });
      if (!duringDrop) setConnectionState(join.pc, 'disconnected');
      vi.advanceTimersByTime(NET.dropGraceMs);
      expect(join.onDisconnect).toHaveBeenCalledOnce();
      expect(onState).toHaveBeenCalledExactlyOnceWith('closed', undefined);
      join.race.close();
    }
  });

  it('NEONDRIFT-T78 a closed connection reports nothing later', () => {
    const onState = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const peer = new PeerConnection({ onState });
    const pc = peer['pc'] as unknown as FakePC;
    setConnectionState(pc, 'disconnected');
    vi.advanceTimersByTime(NET.dropGraceMs / 2);
    expect(onState).not.toHaveBeenCalled();

    peer.close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(NET.dropGraceMs);
    expect(onState).toHaveBeenCalledExactlyOnceWith('closed', undefined);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
