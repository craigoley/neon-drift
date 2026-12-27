/**
 * The soundtrack as data: which notes sound on a given step of the loop, for how hard the
 * run is going. PURE (no Web Audio, no clock, no randomness), so it runs in Node tests.
 * `Music.ts` plays what this returns.
 *
 * The loop is eight bars of A minor. The layers build with intensity (0 = menu or crash,
 * 1 = flat out on a big combo): bass and pad always play; drums, hats, the arpeggio and
 * then the melody join as the run gets faster.
 */

import { MUSIC } from '../utils/constants';

export type Voice = 'kick' | 'snare' | 'hat' | 'bass' | 'pad' | 'arp' | 'lead' | 'sub' | 'bell';

export interface Note {
  voice: Voice;
  /** MIDI note number (unused by the drums). */
  midi: number;
  /** Length in steps (16th notes). */
  steps: number;
}

export const STEPS_PER_BAR = 16;
export const LOOP_STEPS = MUSIC.bars.length * STEPS_PER_BAR;
const OCTAVE = 12;

/** Whether a layer plays at this intensity. */
export function layerOn(voice: keyof typeof MUSIC.layerFrom, intensity: number): boolean {
  return intensity >= MUSIC.layerFrom[voice];
}

/** Frequency of a MIDI note in Hz (A4 = 69 = 440 Hz). */
export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / OCTAVE);
}

/** How hard the run is going, 0..1, from the speed (0..1) and the combo (0..1). */
export function runIntensity(speedNorm: number, comboNorm: number): number {
  // Speed climbs slowly from zero, so its square root brings the first layers in early.
  const level = MUSIC.playingFloor + Math.sqrt(speedNorm) * MUSIC.speedWeight + comboNorm * MUSIC.comboWeight;
  return Math.min(1, level);
}

/** Every note that starts on `step` (counted from the start of the music). */
export function notesAt(step: number, intensity: number): Note[] {
  const at = step % LOOP_STEPS;
  const bar = MUSIC.bars[Math.floor(at / STEPS_PER_BAR)];
  const beat = at % STEPS_PER_BAR;
  const notes: Note[] = [];

  for (const drum of ['kick', 'snare', 'hat'] as const) {
    if (layerOn(drum, intensity) && MUSIC.drums[drum][beat] === 'x') notes.push({ voice: drum, midi: 0, steps: 1 });
  }
  const bass = MUSIC.bassLine[beat];
  if (bass !== null && layerOn('bass', intensity)) notes.push({ voice: 'bass', midi: bar.bass + bass, steps: 1 });
  if (beat === 0 && layerOn('pad', intensity)) {
    for (const midi of bar.chord) notes.push({ voice: 'pad', midi, steps: STEPS_PER_BAR });
  }
  if (layerOn('arp', intensity)) {
    const n = MUSIC.arpLine[beat];
    const midi = bar.chord[n % bar.chord.length] + OCTAVE * (1 + Math.floor(n / bar.chord.length));
    notes.push({ voice: 'arp', midi, steps: 1 });
  }
  if (layerOn('lead', intensity)) {
    for (const [on, midi, steps] of bar.melody) if (on === beat) notes.push({ voice: 'lead', midi, steps });
  }
  return notes;
}
