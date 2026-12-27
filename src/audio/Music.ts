/**
 * Plays the soundtrack in score.ts with Web Audio: oscillators, filtered noise and
 * envelopes, no audio files.
 *
 * Notes are booked a little ahead on the audio clock, so a slow frame never makes the beat
 * stumble. There is no timer: `update` runs from the game's own frame loop, so when the
 * game stops drawing (a hidden tab), the music stops with it.
 */

import { MUSIC } from '../utils/constants';
import { bellNote, zenNotesAt } from './zenScore';
import { midiToHz, notesAt, STEPS_PER_BAR, type Note } from './score';

/** What the listener should hear the music through. */
export type MusicMood = 'idle' | 'run' | 'slowMo' | 'zen';

const STEP_SECONDS = 60 / MUSIC.bpm / 4;

export class Music {
  /** Everything ends here: on/off level, then the mood's low-pass. */
  private readonly level: GainNode;
  private readonly filter: BiquadFilterNode;
  /** Pad, arpeggio and melody go through this; each kick dips it. */
  private readonly pumped: GainNode;
  /** The arpeggio and melody also feed the echo. */
  private readonly echo: DelayNode;

  private step = 0;
  /** Audio-clock time of `step`; NaN until the music has started. */
  private stepTime = NaN;
  /** Intensity for the whole of the current bar, so layers join on the bar line. */
  private barIntensity = 0;
  /** The Zen world whose chords play, also for a whole bar. */
  private barWorld = 0;
  private mood: MusicMood | null = null;

  private readonly ctx: BaseAudioContext;
  private readonly noise: AudioBuffer;
  private enabled: boolean;

  /** `ctx` may be an OfflineAudioContext, so the music can be rendered and measured. */
  constructor(ctx: BaseAudioContext, destination: AudioNode, noise: AudioBuffer, enabled = true) {
    this.ctx = ctx;
    this.noise = noise;
    this.enabled = enabled;
    this.level = ctx.createGain();
    this.level.gain.value = enabled ? MUSIC.gain : 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = MUSIC.cutoff.idle;
    this.filter.connect(this.level).connect(destination);
    this.pumped = ctx.createGain();
    this.pumped.connect(this.filter);

    this.echo = ctx.createDelay(MUSIC.echo.maxSeconds);
    this.echo.delayTime.value = STEP_SECONDS * MUSIC.echo.steps;
    const feedback = ctx.createGain();
    feedback.gain.value = MUSIC.echo.feedback;
    const wet = ctx.createGain();
    wet.gain.value = MUSIC.echo.wet;
    this.echo.connect(feedback).connect(this.echo);
    this.echo.connect(wet).connect(this.pumped);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.level.gain.setTargetAtTime(enabled ? MUSIC.gain : 0, this.ctx.currentTime, MUSIC.fade);
  }

  /** Book every step that falls due soon. Call once a frame. */
  update(mood: MusicMood, intensity: number, zenWorld = 0): void {
    const now = this.ctx.currentTime;
    if (mood !== this.mood) {
      // Zen starts on its first chord; the run's loop carries on under the menu.
      if (mood === 'zen') this.step = 0;
      this.mood = mood;
      this.filter.frequency.setTargetAtTime(MUSIC.cutoff[mood], now, MUSIC.cutoffGlide);
    }
    if (!this.enabled) {
      this.stepTime = NaN; // switched back on, it picks up from here rather than catching up
      return;
    }
    // First call, or the game stood still for longer than was booked: carry on from now.
    if (!(this.stepTime >= now)) this.stepTime = now + MUSIC.startDelay;
    while (this.stepTime < now + MUSIC.lookahead) {
      if (this.step % STEPS_PER_BAR === 0) {
        this.barIntensity = intensity;
        this.barWorld = zenWorld;
      }
      const notes = mood === 'zen' ? zenNotesAt(this.step, this.barWorld, this.barIntensity) : notesAt(this.step, this.barIntensity);
      for (const note of notes) this.play(note, this.stepTime);
      this.step++;
      this.stepTime += STEP_SECONDS;
    }
  }

  private play(note: Note, t: number): void {
    switch (note.voice) {
      case 'kick':
        return this.kick(t);
      case 'snare':
        return this.snare(t);
      case 'hat':
        return this.burst(t, 'highpass', MUSIC.hat.hz, 1, MUSIC.hat.gain, MUSIC.hat.decay);
      case 'bass':
        return this.bass(midiToHz(note.midi), t);
      case 'pad':
        return this.held(midiToHz(note.midi), t, note.steps * STEP_SECONDS, MUSIC.pad, false);
      case 'arp':
        return this.arp(midiToHz(note.midi), t);
      case 'sub':
        return this.sub(midiToHz(note.midi), t, note.steps * STEP_SECONDS);
      case 'bell':
        return this.bell(midiToHz(note.midi), t);
      case 'lead':
        return this.held(midiToHz(note.midi), t, note.steps * STEP_SECONDS, MUSIC.lead, true);
    }
  }

  /** One note of the bells' scale, now, over whatever is playing. */
  strike(note: number): void {
    if (this.enabled) this.bell(midiToHz(bellNote(note)), this.ctx.currentTime);
  }

  private kick(t: number): void {
    const K = MUSIC.kick;
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(K.startHz, t);
    osc.frequency.exponentialRampToValueAtTime(K.endHz, t + K.sweep);
    osc.connect(this.pluck(t, K.gain, 0, K.decay)).connect(this.filter);
    osc.start(t);
    osc.stop(t + K.decay);
    this.pumped.gain.setValueAtTime(1 - MUSIC.pump.depth, t);
    this.pumped.gain.setTargetAtTime(1, t, MUSIC.pump.recover);
  }

  private snare(t: number): void {
    const S = MUSIC.snare;
    this.burst(t, 'bandpass', S.hz, S.q, S.gain, S.decay);
    const body = this.ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.value = S.bodyHz;
    body.connect(this.pluck(t, S.bodyGain, 0, S.decay / 2)).connect(this.filter);
    body.start(t);
    body.stop(t + S.decay / 2);
  }

  /** A short burst of filtered noise. */
  private burst(t: number, type: BiquadFilterType, hz: number, q: number, gain: number, decay: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const tone = this.ctx.createBiquadFilter();
    tone.type = type;
    tone.frequency.value = hz;
    tone.Q.value = q;
    src.connect(tone).connect(this.pluck(t, gain, 0, decay)).connect(this.filter);
    src.start(t);
    src.stop(t + decay);
  }

  private bass(hz: number, t: number): void {
    const B = MUSIC.bass;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = hz;
    const tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = B.q;
    tone.frequency.setValueAtTime(B.filterHz, t);
    tone.frequency.exponentialRampToValueAtTime(B.filterEndHz, t + B.decay);
    osc.connect(tone).connect(this.pluck(t, B.gain, B.attack, B.decay)).connect(this.filter);
    osc.start(t);
    osc.stop(t + B.decay);
  }

  private arp(hz: number, t: number): void {
    const A = MUSIC.arp;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = hz;
    const amp = this.pluck(t, A.gain, A.attack, A.decay);
    osc.connect(amp).connect(this.pumped);
    amp.connect(this.echo);
    osc.start(t);
    osc.stop(t + A.decay);
  }

  /** The deep note under a Zen chord. */
  private sub(hz: number, t: number, seconds: number): void {
    const S = MUSIC.sub;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(S.gain, t + S.attack);
    amp.gain.setValueAtTime(S.gain, t + seconds - S.release);
    amp.gain.linearRampToValueAtTime(0, t + seconds);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = hz;
    osc.connect(amp).connect(this.filter);
    osc.start(t);
    osc.stop(t + seconds);
  }

  /** A soft bell: a sine with a quieter, shorter one above it. */
  private bell(hz: number, t: number): void {
    const B = MUSIC.bell;
    const ring = (at: number, gain: number, decay: number): void => {
      const osc = this.ctx.createOscillator();
      osc.frequency.value = at;
      const amp = this.pluck(t, gain, B.attack, decay);
      osc.connect(amp).connect(this.pumped);
      amp.connect(this.echo);
      osc.start(t);
      osc.stop(t + decay);
    };
    ring(hz, B.gain, B.decay);
    ring(hz * B.overtone, B.gain * B.overtoneGain, B.decay * B.overtoneDecay);
  }

  /** A held note: two slightly detuned saws through a low-pass. */
  private held(
    hz: number,
    t: number,
    seconds: number,
    sound: typeof MUSIC.pad | typeof MUSIC.lead,
    echo: boolean,
  ): void {
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(sound.gain, t + sound.attack);
    amp.gain.setValueAtTime(sound.gain, t + seconds);
    amp.gain.linearRampToValueAtTime(0, t + seconds + sound.release);
    const tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = sound.filterHz;
    tone.connect(amp).connect(this.pumped);
    if (echo) amp.connect(this.echo);
    for (const detune of [-sound.detune, sound.detune]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz;
      osc.detune.value = detune;
      osc.connect(tone);
      osc.start(t);
      osc.stop(t + seconds + sound.release);
    }
  }

  /** A gain that jumps up over `attack` and fades to silence by `decay`. */
  private pluck(t: number, gain: number, attack: number, decay: number): GainNode {
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(attack > 0 ? 0 : gain, t);
    if (attack > 0) amp.gain.linearRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(MUSIC.silence, t + decay);
    return amp;
  }
}
