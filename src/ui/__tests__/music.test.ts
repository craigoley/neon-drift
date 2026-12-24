/** The soundtrack: the notes (pure data) and the booking of them on an audio clock. */
import { describe, expect, it } from 'vitest';
import { Music } from '../../audio/Music';
import { LOOP_STEPS, notesAt, runIntensity, STEPS_PER_BAR, type Voice } from '../../audio/score';
import { MUSIC } from '../../utils/constants';

function voices(intensity: number): Set<Voice> {
  const out = new Set<Voice>();
  for (let s = 0; s < LOOP_STEPS; s++) for (const n of notesAt(s, intensity)) out.add(n.voice);
  return out;
}

describe('the score', () => {
  it('builds: more intensity only ever adds layers', () => {
    expect(voices(0)).toEqual(new Set(['pad', 'bass']));
    expect(voices(1)).toEqual(new Set(['pad', 'bass', 'kick', 'snare', 'hat', 'arp', 'lead']));
    let before = voices(0);
    for (let i = 0; i <= 1.0001; i += 0.05) {
      const now = voices(i);
      for (const v of before) expect(now).toContain(v);
      before = now;
    }
  });

  it('keeps every note in A harmonic minor', () => {
    const scale = new Set([9, 11, 0, 2, 4, 5, 7, 8]); // with both G and G sharp
    for (let s = 0; s < LOOP_STEPS; s++) {
      for (const n of notesAt(s, 1)) if (n.midi > 0) expect(scale).toContain(n.midi % 12);
    }
  });

  it('writes every drum pattern a bar long and every melody note inside its bar', () => {
    for (const pattern of Object.values(MUSIC.drums)) expect(pattern).toHaveLength(STEPS_PER_BAR);
    expect(MUSIC.bassLine).toHaveLength(STEPS_PER_BAR);
    expect(MUSIC.arpLine).toHaveLength(STEPS_PER_BAR);
    for (const bar of MUSIC.bars) {
      for (const [on, , steps] of bar.melody) expect(on + steps).toBeLessThanOrEqual(STEPS_PER_BAR);
    }
  });

  it('loops', () => {
    expect(notesAt(LOOP_STEPS * 3 + 5, 1)).toEqual(notesAt(5, 1));
  });

  it('grows with speed and combo, from drums at the start to everything flat out', () => {
    expect(runIntensity(0, 0)).toBeGreaterThanOrEqual(MUSIC.layerFrom.kick);
    expect(runIntensity(0.5, 0)).toBeGreaterThan(runIntensity(0.1, 0));
    expect(runIntensity(0.1, 0.5)).toBeGreaterThan(runIntensity(0.1, 0));
    expect(runIntensity(1, 1)).toBe(1);
  });
});

describe('booking the notes', () => {
  /** A stand-in audio context that records when each sound starts. */
  function fakeContext(): { ctx: BaseAudioContext; starts: number[]; at: (t: number) => void } {
    const starts: number[] = [];
    const clock = { currentTime: 0 };
    const node: unknown = new Proxy(function () {}, {
      get: (_t, key) => (key === 'start' ? (t: number) => starts.push(t) : node),
      set: () => true,
      apply: () => node,
    });
    const ctx = new Proxy(clock, { get: (t, key) => (key === 'currentTime' ? t.currentTime : () => node) });
    return { ctx: ctx as unknown as BaseAudioContext, starts, at: (t) => (clock.currentTime = t) };
  }

  function make(enabled = true) {
    const fake = fakeContext();
    return { ...fake, music: new Music(fake.ctx, {} as AudioNode, {} as AudioBuffer, enabled) };
  }

  it('books only a little way ahead, and never in the past', () => {
    const { music, starts, at } = make();
    for (let t = 0; t < 3; t += 1 / 60) {
      at(t);
      const booked = starts.length;
      music.update('run', 1);
      for (const s of starts.slice(booked)) {
        expect(s).toBeGreaterThanOrEqual(t);
        expect(s).toBeLessThan(t + MUSIC.lookahead);
      }
    }
    expect(starts.length).toBeGreaterThan(20);
  });

  it('carries on after a long stall instead of playing everything it missed', () => {
    const { music, starts, at } = make();
    music.update('run', 1);
    const first = starts.length;
    at(60);
    music.update('run', 1);
    expect(starts.length - first).toBeLessThanOrEqual(first * 2);
    expect(Math.min(...starts.slice(first))).toBeGreaterThanOrEqual(60);
  });

  it('books nothing while switched off, and starts again when switched on', () => {
    const { music, starts, at } = make(false);
    music.update('run', 1);
    expect(starts).toHaveLength(0);
    music.setEnabled(true);
    at(1);
    music.update('run', 1);
    expect(starts.length).toBeGreaterThan(0);
  });
});
