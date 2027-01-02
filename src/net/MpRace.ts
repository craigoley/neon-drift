/**
 * LIVE 2-PLAYER RACE orchestration (MP-1 PR2). Wraps a PeerConnection and drives
 * input-delay lockstep: both peers run the SAME seed and simulate BOTH cars (local +
 * remote) from the networked intent streams, so the deterministic sims stay in sync
 * with no state transfer. Reuses the existing seam — the remote car is just a second
 * GameState stepped with `update(state, intent, dt)`, exactly like the ghost (#80)
 * but intents arrive over the wire, not from a recording.
 *
 * SCOPE (PR2): synced live racing + the desync detector. NOT here: finish line,
 * win/lose, disconnect/forfeit, polished UI (PR3). The two cars are PHANTOM to each
 * other (no P2P collision — a desync/grief magnet); they share the course's traffic.
 *
 * Handshake (over the DataChannel, before racing):
 *   host → 'mp-hello' { seed, carId }     (host picks the shared seed)
 *   join → 'mp-ready' { carId }
 *   both → start, then stream 'mp-input' windows + periodic 'mp-sum' checksums.
 */

import { PeerConnection, type ConnState } from './PeerConnection';
import { Lockstep, toNetIntent, type FrameInput } from './Lockstep';
import { compareWorld, worldSum, type WorldSum } from './Desync';
import { decideWinner, leadWithDeadband, resultFor, type RaceResult, type RaceWinner } from './raceLogic';
import { addMoments, EMPTY_MOMENTS, type RaceMoments } from './raceMoments';
import { createGameState, type GameState, GameMode, startRun, update } from '../game/GameState';
import type { InputIntent } from '../game/Input';
import { handlingFor, MAX_FRAME_DT, MP_RACE, NET, RACE_START, scoringFor, slowMoFor, TIMESTEP, VEHICLE } from '../utils/constants';
import { clamp } from '../utils/math';

type RematchOffer = { t: 'mp-again'; r: number; seed?: number };

type MpMsg =
  | { t: 'mp-hello'; seed: number; carId: string }
  | { t: 'mp-ready'; carId: string }
  | { t: 'mp-input'; r?: number; w: FrameInput[] }
  | { t: 'mp-sum'; r?: number; sum: WorldSum }
  | { t: 'mp-void'; r: number }
  | RematchOffer;

const randomSeed = (): number => (Math.random() * 0x1_0000_0000) >>> 0;

export type MpPhase = 'connecting' | 'handshaking' | 'racing' | 'stalled' | 'desynced' | 'failed';

/** Per-tick race state the HUD renders from (position / gap / finish / result). */
export interface MpRaceView {
  /** This peer's car distance. */
  localDistance: number;
  /** The rival car distance. */
  rivalDistance: number;
  /** Finish line distance. */
  finishDistance: number;
  /** localDistance − rivalDistance (positive = local ahead). */
  gap: number;
  /** True if the local car currently leads (with deadband). */
  localLeads: boolean;
  /** Race over. */
  finished: boolean;
  /** This peer's result, or null while racing or after a void. */
  result: RaceResult | null;
  /** True if the race ended because the opponent disconnected. */
  disconnected: boolean;
  /** True if the race stopped because the two simulations diverged. */
  voided?: boolean;
}

export interface MpRaceEvents {
  onPhase?: (phase: MpPhase, info?: string) => void;
  onCode?: (code: string) => void;
  onRtt?: (ms: number) => void;
  /** The LOCAL car took an MP crash-slowdown this tick — for a crash cue (flash/thump). */
  onLocalCrash?: () => void;
  /** Per-tick race state for the HUD (position / gap / finish). */
  onRaceState?: (view: MpRaceView) => void;
  /** The lead changed — `localLeads` is the NEW state (for the overtake/passed alert). */
  onLeadChange?: (localLeads: boolean) => void;
  /** The opponent disconnected mid-race (the survivor wins by default). */
  onDisconnect?: () => void;
  onRematch?: (state: 'wanted' | 'started' | 'gone') => void;
  onStartCount?: (left: number) => void;
}

export class MpRace {
  readonly peer: PeerConnection;
  /** Local car feedback, reset on every tick. */
  readonly moments: RaceMoments = { ...EMPTY_MOMENTS };
  private readonly isHost: boolean;
  private readonly localCarId: string;
  private readonly events: MpRaceEvents;
  private readonly countFrom: number;
  private ls = new Lockstep();
  private round = 0;
  private friendGone = false;
  private friendOffer: RematchOffer | null = null;
  private rematchToSend: { offer: RematchOffer; lastSentAt: number | null } | null = null;

  /** The two sims. localGame is the app's `game` (assigned at beginRace). */
  private localGame: GameState | null = null;
  remoteGame: GameState | null = null;
  remoteCarId = '';
  private seed = 0;
  private racing = false;
  // Zero waits for the friend's input. Null means the start gate is open.
  private startMsLeft: number | null = null;
  private remoteReady = false;
  private lastTickAt: number | null = null;
  private accumulator = 0;
  private undrawn = 0;
  private pendingDeploy = false;
  private lastProgressAt: number | null = null;
  private waiting = false;
  private desynced = false;
  /** Our own world checksums by frame, awaiting the peer's to compare. */
  private readonly localSums = new Map<number, WorldSum>();

  // --- race completion (deterministic; computed identically on both peers) ---------
  /** Lowest sim frame at which each car reached the finish (-1 = not yet). */
  private hostFinishFrame = -1;
  private joinFinishFrame = -1;
  private finished = false;
  private voided = false;
  private winner: RaceWinner | null = null;
  private disconnected = false;
  /** True once the race has begun (to tell a pre-race connect failure from a drop). */
  private everRaced = false;
  /** Tracks the leader (local perspective) for overtake-alert edge detection. */
  private localLeads = true;

  constructor(isHost: boolean, localCarId: string, events: MpRaceEvents = {}, countFrom = 0) {
    this.isHost = isHost;
    this.localCarId = localCarId;
    this.events = events;
    this.countFrom = countFrom;
    this.peer = new PeerConnection({
      onCode: (c) => this.events.onCode?.(c),
      onRtt: (ms) => {
        if (!this.waiting) this.events.onRtt?.(ms);
      },
      onState: (s, info) => this.onConnState(s, info),
      onMessage: (m) => this.onMessage(m as MpMsg),
    });
  }

  /** Host a race (returns once connected; the code is delivered via onCode). */
  host(): Promise<void> {
    this.events.onPhase?.('connecting');
    return this.peer.host();
  }

  /** Join a race by code. */
  join(code: string): Promise<void> {
    this.events.onPhase?.('connecting');
    return this.peer.join(code);
  }

  /** True once both sims are started and racing. */
  get isRacing(): boolean {
    return this.racing;
  }

  /** Fraction of the latest simulated step to draw. */
  stepShare(): number {
    return 1 - this.undrawn / TIMESTEP;
  }

  /** Bind the app's local GameState. Called by the composition root when the race
   *  is about to begin so MpRace steps the SAME `game` the renderers read. */
  bindLocalGame(game: GameState): void {
    this.localGame = game;
  }

  close(): void {
    this.racing = false;
    this.peer.close();
  }

  askRematch(): void {
    const r = this.round + 1;
    if (!this.racing || !this.finished || this.friendGone || this.rematchToSend?.offer.r === r) return;
    const offer: RematchOffer = { t: 'mp-again', r };
    if (this.isHost) {
      const seed = randomSeed();
      offer.seed = seed === this.seed ? (seed + 1) >>> 0 : seed;
    }
    this.rematchToSend = { offer, lastSentAt: null };
    this.maybeStartRematch();
  }

  // --- handshake ---------------------------------------------------------------

  private onConnState(s: ConnState, info?: string): void {
    if (s === 'connected') {
      this.events.onPhase?.('handshaking');
      if (this.isHost) {
        this.seed = randomSeed();
        this.send({ t: 'mp-hello', seed: this.seed, carId: this.localCarId });
      }
    } else if ((s === 'failed' || s === 'closed') && !this.friendGone) {
      if (this.racing) {
        this.friendGone = true;
        this.rematchToSend = null;
        if (this.finished) {
          this.events.onRematch?.('gone');
          return;
        }
        // Mid-race DISCONNECT (distinct from a normal lockstep stall, which is
        // transient): the opponent's inputs will never arrive, so end the race rather
        // than hang the survivor waiting. The survivor (this peer) wins by default.
        this.disconnected = true;
        this.finished = true;
        this.winner = this.isHost ? 'host' : 'join';
        this.events.onDisconnect?.();
        this.emitRaceState();
      } else if (!this.everRaced) {
        // Pre-race connection failure — already stage-aware (PeerConnection).
        this.events.onPhase?.('failed', info);
      }
    }
  }

  private onMessage(m: MpMsg): void {
    switch (m.t) {
      case 'mp-hello': // joiner receives the shared seed + host's car
        this.seed = m.seed;
        this.remoteCarId = m.carId;
        this.send({ t: 'mp-ready', carId: this.localCarId });
        this.begin();
        break;
      case 'mp-ready': // host receives joiner's car
        this.remoteCarId = m.carId;
        this.begin();
        break;
      case 'mp-again':
        this.receiveRematchOffer(m);
        break;
      case 'mp-input': {
        const r = m.r ?? 0;
        if (this.isHost && r === this.round + 1 && this.rematchToSend?.offer.r === r) {
          // The joiner can start from the host's seed even if its own offer was lost.
          this.receiveRematchOffer({ t: 'mp-again', r });
        }
        if (r !== this.round) return;
        this.confirmRematch(r);
        if (this.voided) {
          // The friend keeps sending inputs until one of our replies reaches them.
          this.send({ t: 'mp-void', r });
          return;
        }
        this.ls.receiveRemote(m.w);
        this.remoteReady ||= m.w.length > 0;
        break;
      }
      case 'mp-sum': {
        const r = m.r ?? 0;
        if (r !== this.round) return;
        this.confirmRematch(r);
        this.checkDesync(m.sum);
        break;
      }
      case 'mp-void':
        if (m.r !== this.round) return;
        this.confirmRematch(m.r);
        this.voidRace();
        break;
    }
  }

  /** Start both sims on the shared seed once the handshake completes. */
  private begin(): void {
    if (this.racing || !this.localGame || !this.remoteCarId) return;
    this.startSims(this.localGame);
    this.racing = true;
    this.everRaced = true;
    this.events.onPhase?.('racing');
    if (this.startMsLeft !== null) this.events.onStartCount?.(this.countFrom);
  }

  private startSims(localGame: GameState): void {
    // mpRace=true (the 8th arg) on BOTH sims → a crash slows the car instead of ending
    // the run, so neither stops producing intents (the lockstep never starves). Both
    // peers simulate both cars with mpRace=true, so the slowdown is identical.
    startRun(localGame, handlingFor(this.localCarId), 0, this.seed, scoringFor(this.localCarId), GameMode.Classic, slowMoFor(this.localCarId), true);
    this.remoteGame = startRun(createGameState(this.seed), handlingFor(this.remoteCarId), 0, this.seed, scoringFor(this.remoteCarId), GameMode.Classic, slowMoFor(this.remoteCarId), true);
    if (this.countFrom > 0) {
      this.startMsLeft = this.countFrom * RACE_START.stepMs;
      localGame.vehicle.speed = 0;
      this.remoteGame.vehicle.speed = 0;
    }
  }

  private receiveRematchOffer(offer: RematchOffer): void {
    if (!this.racing || this.friendGone || offer.r !== this.round + 1 || this.friendOffer) return;
    if (!this.isHost && offer.seed === undefined) return;
    this.friendOffer = offer;
    this.maybeStartRematch();
  }

  private maybeStartRematch(): void {
    if (!this.racing || !this.finished || this.friendGone || !this.friendOffer || !this.localGame) return;
    const offer = this.rematchToSend?.offer;
    if (offer?.r !== this.round + 1) {
      this.events.onRematch?.('wanted');
      return;
    }
    const seed = this.isHost ? offer.seed : this.friendOffer.seed;
    if (seed === undefined) return;
    this.round = offer.r;
    this.seed = seed;
    this.friendOffer = null;
    this.ls = new Lockstep();
    this.remoteReady = false;
    this.lastTickAt = null;
    this.accumulator = 0;
    this.undrawn = 0;
    this.pendingDeploy = false;
    this.lastProgressAt = null;
    this.waiting = false;
    this.desynced = false;
    this.localSums.clear();
    this.hostFinishFrame = -1;
    this.joinFinishFrame = -1;
    this.finished = false;
    this.voided = false;
    this.winner = null;
    this.localLeads = true;
    this.startSims(this.localGame);
    this.events.onRematch?.('started');
    if (this.startMsLeft !== null) this.events.onStartCount?.(this.countFrom);
  }

  private confirmRematch(round: number): void {
    // An offer says the friend tapped. Only race traffic confirms they started.
    if (this.rematchToSend?.offer.r === round) this.rematchToSend = null;
  }

  // --- per-frame step (called by the render loop) ------------------------------

  /**
   * Schedule local inputs at the fixed timestep, then step both sims through every
   * ready frame. Returns false before the race is active.
   */
  tick(localIntent: InputIntent, now: number = performance.now(), beforeStep?: () => void): boolean {
    Object.assign(this.moments, EMPTY_MOMENTS);
    if (!this.racing || !this.localGame || !this.remoteGame) return false;
    const rematch = this.rematchToSend;
    if (rematch && (rematch.lastSentAt === null || now - rematch.lastSentAt >= NET.rematchSendMs)) {
      rematch.lastSentAt = now;
      this.send(rematch.offer);
    }
    const elapsed = Math.min(Math.max(0, (now - (this.lastTickAt ?? now)) / 1000), MAX_FRAME_DT);
    this.lastTickAt = now;
    if (!this.finished && this.startMsLeft !== null && this.startMsLeft > 0) {
      const previous = Math.ceil(this.startMsLeft / RACE_START.stepMs);
      this.startMsLeft = Math.max(0, this.startMsLeft - elapsed * 1000);
      const left = Math.max(1, Math.ceil(this.startMsLeft / RACE_START.stepMs));
      if (left !== previous) this.events.onStartCount?.(left);
      localIntent.deploySlowMo = false;
      this.lastProgressAt = now;
      this.emitRaceState();
      return true;
    }
    this.accumulator += elapsed;
    this.lastProgressAt ??= now;

    if (this.startMsLeft === null) this.pendingDeploy ||= localIntent.deploySlowMo;
    localIntent.deploySlowMo = false;

    let resend = false;
    while (this.accumulator >= TIMESTEP) {
      this.accumulator -= TIMESTEP;
      if (this.finished || !this.ls.canProduce) {
        resend = true;
        continue;
      }
      const intent = toNetIntent(localIntent);
      intent.deploy = this.pendingDeploy;
      this.pendingDeploy = false;
      this.send({ t: 'mp-input', r: this.round, w: this.ls.produceLocal(intent) });
    }
    // Keep recent inputs available until the peer advances or reaches the finish.
    if (resend && !this.voided) this.send({ t: 'mp-input', r: this.round, w: this.ls.resendWindow() });

    // Step both sims only while the race is live. Stop the instant the FIRST car
    // crosses the finish (in shared sim time) — both peers hit the identical frame.
    const wasFinished = this.finished;
    let steps = 0;
    // The neutral lockstep frames can drain before any local input is queued.
    // Wait until this phone has sent its first input too, even on a short render tick.
    if (!wasFinished && this.startMsLeft === 0 && this.remoteReady && this.ls.lead > this.ls.delay) {
      this.startMsLeft = null;
      this.localGame.vehicle.speed = this.remoteGame.vehicle.speed = VEHICLE.startSpeed;
      this.lastProgressAt = now;
      this.events.onStartCount?.(0);
    }
    if (!wasFinished && this.startMsLeft === null) {
      for (const step of this.ls.drain()) {
        this.lastProgressAt = now;
        beforeStep?.();
        update(this.localGame, step.local, TIMESTEP);
        addMoments(this.moments, this.localGame.lastEvents);
        update(this.remoteGame, step.remote, TIMESTEP);
        steps++;
        if (this.localGame.lastEvents.mpCrashed) this.events.onLocalCrash?.(); // crash-slowdown cue
        if (step.f % NET.desyncCheckFrames === 0) this.emitChecksum(step.f);
        if (this.detectFinish(step.f)) break; // race over this frame
      }
    }
    // Carry at most one step into the next picture, including steps just drained.
    this.undrawn = clamp(this.undrawn - elapsed + steps * TIMESTEP, 0, TIMESTEP);

    this.emitRaceState();
    if (!wasFinished && this.finished) this.maybeStartRematch();
    if (!this.finished && now - this.lastProgressAt >= NET.waitingNoticeMs) {
      this.waiting = true;
      this.events.onPhase?.('stalled');
    } else if (this.waiting) {
      this.waiting = false;
      this.events.onPhase?.('racing');
    }
    return true;
  }

  /** Record finish frames + finalize the winner the first frame any car crosses.
   *  Pure-deterministic: both peers run this over the identical sim → identical result. */
  private detectFinish(frame: number): boolean {
    if (!this.localGame || !this.remoteGame) return false;
    const hostG = this.isHost ? this.localGame : this.remoteGame;
    const joinG = this.isHost ? this.remoteGame : this.localGame;
    const fin = MP_RACE.finishDistance;
    if (this.hostFinishFrame < 0 && hostG.distance >= fin) this.hostFinishFrame = frame;
    if (this.joinFinishFrame < 0 && joinG.distance >= fin) this.joinFinishFrame = frame;
    if (this.hostFinishFrame < 0 && this.joinFinishFrame < 0) return false;
    // A car has crossed this frame → finalize (the FIRST crosser wins; dead-heat
    // tiebreak is deterministic — see decideWinner).
    this.finished = true;
    this.winner = decideWinner(this.hostFinishFrame, this.joinFinishFrame, hostG.distance, joinG.distance);
    return true;
  }

  /** Build + push the per-tick HUD view, and fire the overtake alert on a lead flip. */
  private emitRaceState(): void {
    if (!this.localGame || !this.remoteGame) return;
    const localDistance = this.localGame.distance;
    const rivalDistance = this.remoteGame.distance;
    const gap = localDistance - rivalDistance;
    const leads = leadWithDeadband(this.localLeads, gap, MP_RACE.leadChangeDeadband);
    if (leads !== this.localLeads) {
      this.localLeads = leads;
      if (!this.finished) this.events.onLeadChange?.(leads); // overtake / passed
    }
    this.events.onRaceState?.({
      localDistance,
      rivalDistance,
      finishDistance: MP_RACE.finishDistance,
      gap,
      localLeads: this.localLeads,
      finished: this.finished,
      result: this.finished && this.winner ? resultFor(this.winner, this.isHost) : null,
      disconnected: this.disconnected,
      voided: this.voided,
    });
  }

  // --- desync detector ---------------------------------------------------------

  /** Compute + send our world checksum for frame f (and stash it to compare). */
  private emitChecksum(f: number): void {
    if (!this.localGame || !this.remoteGame) return;
    const hostGame = this.isHost ? this.localGame : this.remoteGame;
    const joinGame = this.isHost ? this.remoteGame : this.localGame;
    const sum = worldSum(f, hostGame, joinGame);
    this.localSums.set(f, sum);
    this.send({ t: 'mp-sum', r: this.round, sum });
  }

  private checkDesync(remoteSum: WorldSum): void {
    if (this.finished) return;
    const local = this.localSums.get(remoteSum.f);
    if (!local) return; // our checksum for that frame not computed yet — ignore
    this.localSums.delete(remoteSum.f);
    const v = compareWorld(local, remoteSum);
    if (v.ok) return;
    if (!this.desynced) {
      this.desynced = true;
      // Full per-field breakdown (root→downstream, with magnitudes) for diagnosis,
      // plus the earliest diverging field called out explicitly.
      console.error(`[MP] DESYNC ${v.detail}`);
      if (v.first) {
        console.error(`[MP] DESYNC earliest field: ${v.first.role}.${v.first.field} (${v.first.exact ? 'exact offset' : 'float Δ'}) — ${v.summary}`);
      }
      this.events.onPhase?.('desynced', v.summary);
    }
    if (!compareWorld(local, remoteSum, NET.desyncVoidDelta).ok) this.voidRace();
  }

  private voidRace(): void {
    if (!this.racing || this.finished) return;
    this.finished = true;
    this.voided = true;
    this.emitRaceState();
    this.maybeStartRematch();
  }

  private send(m: MpMsg): void {
    this.peer.send(m);
  }
}
