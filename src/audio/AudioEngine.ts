/**
 * Synthesized audio via the Web Audio API. NO audio files — every sound is
 * generated from oscillators, filtered noise and envelopes at runtime.
 *
 * The AudioContext is created lazily on the first user gesture (browsers block
 * autoplay), so importing this module has no side effects and is Node-safe.
 * No three imports.
 */

import { AUDIO, MILESTONE_FX } from '../utils/constants';
import { Music, type MusicMood } from './Music';

/** What can happen in Zen: a boost through an arch, a warp, or a launch up a sky slide. */
export type ZenMoment = 'boost' | 'warp' | 'slide' | 'lit';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Engine drone.
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  /** Engine lowpass — its cutoff shifts per biome for a subtle tone change. */
  private engineFilter: BiquadFilterNode | null = null;

  /** The soundtrack, and its own on/off setting (remembered before the context exists). */
  private music: Music | null = null;
  private musicEnabled = true;

  /** Master mute state (the sound on/off setting). Remembered before the
   *  context exists so it can be applied the moment it's unlocked. */
  private enabled = true;
  /** Transient mute (e.g. while the game is paused / backgrounded), kept
   *  separate from the user's `enabled` setting so resuming restores it. */
  private muted = false;

  get started(): boolean {
    return this.ctx?.state === 'running';
  }

  /**
   * Sound on/off. Mutes/unmutes the master bus immediately (no restart needed):
   * the engine drone keeps running silently when off, so toggling back on is
   * instant. Remembered even before the context is unlocked.
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.applyMasterGain();
  }

  /** Transient mute, independent of the user's sound setting — used to silence
   *  audio while paused / backgrounded. Restored (to the user's setting) on
   *  unmute. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  /** Music on/off, separate from the sound setting. Takes effect at once. */
  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.music?.setEnabled(enabled);
  }

  /** Keep the soundtrack going: once a frame, with what the run feels like (0..1). It
   *  rests while the game is silent and picks up again after. */
  updateMusic(mood: MusicMood, intensity: number, zenWorld = 0): void {
    if (this.enabled && !this.muted) this.music?.update(mood, intensity, zenWorld);
  }

  /** Effective master gain = on only when sound is enabled AND not transiently muted. */
  private applyMasterGain(): void {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(
        this.enabled && !this.muted ? AUDIO.masterGain : 0,
        this.ctx.currentTime,
        AUDIO.muteRamp,
      );
    }
  }

  /**
   * Create or wake the context. The first call must come from a user gesture.
   */
  async resume(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      // Honour the persisted sound setting from the very first sample.
      this.master.gain.value = this.enabled && !this.muted ? AUDIO.masterGain : 0;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.makeNoiseBuffer();
      this.startEngine();
      this.music = new Music(this.ctx, this.master, this.noiseBuffer, this.musicEnabled);

      const wake = () => void this.wake();
      for (const event of ['keydown', 'pointerdown', 'pointerup', 'touchend', 'click']) {
        window.addEventListener(event, wake, { capture: true, passive: true });
      }
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) wake();
      });
    }
    await this.wake();
  }

  private async wake(): Promise<void> {
    if (this.ctx && !this.started) {
      await this.ctx.resume().catch(() => {
        // The browser may still require a gesture. The next one retries.
      });
    }
  }

  private makeNoiseBuffer(): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * AUDIO.noiseBufferSeconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic-ish noise; randomness here is cosmetic, not gameplay.
    let seed = 22222;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x3fffffff) - 1;
    }
    return buffer;
  }

  private startEngine(): void {
    const ctx = this.ctx!;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = AUDIO.engineGain;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = AUDIO.engineLowpassHz;
    this.engineFilter = filter;

    this.engineOscA = ctx.createOscillator();
    this.engineOscB = ctx.createOscillator();
    this.engineOscA.type = 'sawtooth';
    this.engineOscB.type = 'sawtooth';
    this.engineOscA.frequency.value = AUDIO.engineBaseHz;
    this.engineOscB.frequency.value = AUDIO.engineBaseHz * AUDIO.engineDetune;
    this.engineOscA.connect(filter);
    this.engineOscB.connect(filter);
    filter.connect(this.engineGain).connect(this.master!);
    this.engineOscA.start();
    this.engineOscB.start();
  }

  /** Map normalised speed (0..1) to engine pitch. */
  setSpeed(normalized: number): void {
    if (!this.ctx || !this.engineOscA || !this.engineOscB) return;
    const hz = AUDIO.engineBaseHz + (AUDIO.engineTopHz - AUDIO.engineBaseHz) * normalized;
    const t = this.ctx.currentTime;
    this.engineOscA.frequency.setTargetAtTime(hz, t, AUDIO.enginePitchGlide);
    this.engineOscB.frequency.setTargetAtTime(hz * AUDIO.engineDetune, t, AUDIO.enginePitchGlide);
  }

  /**
   * Biome tone: `t` in [0, 1] glides the engine lowpass cutoff between a dark
   * (low) and bright (high) voicing, so each biome has a subtly different timbre.
   * No-op until the context is unlocked. Smoothed so transitions never click.
   */
  setBiomeTone(t: number): void {
    if (!this.ctx || !this.engineFilter) return;
    const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
    const hz = AUDIO.biomeToneLowHz + (AUDIO.biomeToneHighHz - AUDIO.biomeToneLowHz) * clamped;
    this.engineFilter.frequency.setTargetAtTime(hz, this.ctx.currentTime, AUDIO.biomeToneGlide);
  }

  /** A rush of air: `pitch` sets how high it starts, `sweep` where it ends (above 1 = rising). */
  private whoosh(pitch: number, sweep: number): void {
    const { ctx, noiseBuffer, master } = this;
    if (!ctx || !noiseBuffer || !master) return;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(AUDIO.whooshGain, t + AUDIO.whooshAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.whooshDecay);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(AUDIO.whooshHz * pitch, t);
    band.frequency.exponentialRampToValueAtTime(AUDIO.whooshHz * pitch * sweep, t + AUDIO.whooshDecay);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.connect(band).connect(gain).connect(master);
    src.start(t);
    src.stop(t + AUDIO.whooshStop);
  }

  /** Near-miss: a short upward whoosh plus a bright combo-tick blip. `pitch` (default 1 =
   *  unchanged) raises both with the combo tier, so a high streak's riser is brighter. */
  playNearMiss(pitch = 1): void {
    if (!this.started) return;
    this.whoosh(pitch, AUDIO.whooshSweep);
    this.blip(AUDIO.comboBlipHz * pitch, AUDIO.comboBlipGain);
  }

  /** A short start-count beep, pitched up for GO! */
  playRaceCount(left: number): void {
    if (!this.started) return;
    this.blip(left > 0 ? AUDIO.raceCountHz : AUDIO.raceGoHz, AUDIO.raceCountGain);
  }

  /** A passing rush and two notes that rise for a gained lead or fall for a lost one. */
  playLeadChange(localLeads: boolean): void {
    if (!this.started) return;
    if (localLeads) {
      this.whoosh(1, AUDIO.whooshSweep);
      this.playFanfare(AUDIO.overtakeHz);
    } else {
      this.whoosh(AUDIO.whooshSweep, 1 / AUDIO.whooshSweep);
      this.playFanfare(AUDIO.passedHz);
    }
  }

  /** The car went through a light in Zen: one note of the soundtrack's scale. */
  playZenNote(note: number): void {
    if (!this.started) return;
    this.music?.strike(note);
  }

  /** Something happened to the car in Zen. */
  playZenMoment(moment: ZenMoment): void {
    if (!this.started) return;
    if (moment === 'boost') this.whoosh(1, AUDIO.whooshSweep);
    else if (moment === 'warp') this.whoosh(AUDIO.whooshSweep, 1 / AUDIO.whooshSweep);
    else if (moment === 'lit') this.playFanfare(AUDIO.zenLitHz);
    else this.playMilestone();
  }

  /** Crash: white-noise burst plus a low sine thump. */
  playCrash(): void {
    if (!this.ctx || !this.noiseBuffer || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(AUDIO.crashNoiseGain, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.crashNoiseDecay);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.connect(noiseGain).connect(this.master);
    src.start(t);
    src.stop(t + AUDIO.crashNoiseStop);

    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(AUDIO.crashThumpHz * AUDIO.crashThumpStartMul, t);
    thump.frequency.exponentialRampToValueAtTime(AUDIO.crashThumpHz, t + AUDIO.crashThumpGlide);
    thumpGain.gain.setValueAtTime(AUDIO.crashThumpGain, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.crashThumpDecay);
    thump.connect(thumpGain).connect(this.master);
    thump.start(t);
    thump.stop(t + AUDIO.crashThumpStop);
  }

  /** Powerup collected: a bright two-note ascending chime (reads as good news).
   *  Respects the sound toggle automatically via the muted master bus. */
  playPickup(): void {
    if (!this.ctx || !this.master) return;
    this.blip(AUDIO.pickupHzLow, AUDIO.pickupGain);
    // Second, higher note a beat later for the ascending arpeggio.
    const ctx = this.ctx;
    const t = ctx.currentTime + AUDIO.pickupNoteGap;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = AUDIO.pickupHzHigh;
    g.gain.setValueAtTime(AUDIO.pickupGain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.pickupDecay);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + AUDIO.pickupStop);
  }

  playSlowMo(): void {
    if (!this.started) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(AUDIO.slowMoStartHz, t);
    osc.frequency.exponentialRampToValueAtTime(AUDIO.slowMoEndHz, t + AUDIO.slowMoGlide);
    gain.gain.setValueAtTime(AUDIO.slowMoGain, t);
    gain.gain.linearRampToValueAtTime(0, t + AUDIO.slowMoGlide);
    osc.connect(gain).connect(this.master!);
    osc.start(t);
    osc.stop(t + AUDIO.slowMoStop);
  }

  /** A rising roar and a rush of air when the car boosts. */
  playBoost(): void {
    if (!this.started) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(AUDIO.boostStartHz, t);
    osc.frequency.exponentialRampToValueAtTime(AUDIO.boostEndHz, t + AUDIO.boostClimb);
    filter.type = 'lowpass';
    filter.frequency.value = AUDIO.boostLowpassHz;
    gain.gain.setValueAtTime(AUDIO.boostGain, t);
    gain.gain.linearRampToValueAtTime(0, t + AUDIO.boostFade);
    osc.connect(filter).connect(gain).connect(this.master!);
    osc.start(t);
    osc.stop(t + AUDIO.boostStop);
    this.whoosh(AUDIO.boostRushPitch, AUDIO.boostRushSweep);
  }

  /** Milestone reached: a three-note ascending fanfare (a bigger "achievement"
   *  than a pickup). Respects the sound toggle via the muted master bus. */
  playMilestone(delay = 0): void {
    this.playFanfare(AUDIO.milestoneHz, delay);
  }

  /** LEGEND and later milestones: an extended six-note fanfare. */
  playBigMilestone(): void {
    this.playFanfare(MILESTONE_FX.bigHz);
  }

  /** New personal best: a four-note ascending fanfare. */
  playNewBest(): void {
    this.playFanfare(AUDIO.newBestHz);
  }

  /** Shield absorbs a hit: falling whoosh and a four-note recovery. */
  playShieldSave(): void {
    if (!this.ctx || !this.master) return;
    this.whoosh(AUDIO.whooshSweep, 1 / AUDIO.whooshSweep);
    this.playFanfare(AUDIO.shieldSaveHz);
  }

  /** Rank up: a seven-note fanfare over the wipeout. */
  playRankUp(delay = 0): void {
    this.playFanfare(AUDIO.rankUpHz, delay);
  }

  playRaceWin(): void {
    this.playFanfare(AUDIO.raceWinHz);
  }

  playRaceLose(): void {
    this.playFanfare(AUDIO.raceLoseHz);
  }

  private playFanfare(notes: readonly number[], delay = 0): void {
    const { ctx, master } = this;
    if (ctx?.state !== 'running' || !master) return;
    notes.forEach((hz, i) => {
      const t = ctx.currentTime + delay + i * AUDIO.milestoneNoteGap;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = hz;
      g.gain.setValueAtTime(AUDIO.milestoneGain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.milestoneDecay);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + AUDIO.milestoneStop);
    });
  }

  private blip(hz: number, gain: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = hz;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.comboBlipDecay);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + AUDIO.comboBlipStop);
  }
}
