/**
 * The Zen soundtrack as data: slow chords, a deep note under them and a few bells, for the
 * world the car is in. PURE, like score.ts, and played by the same `Music.ts`.
 *
 * Every world stays on the white keys, so crossing a border never clashes. The chords always
 * play; the faster the car goes, the more bells join in.
 */

import { ZEN_MUSIC } from '../utils/constants';
import { STEPS_PER_BAR, type Note } from './score';

/** Every note that starts on `step`, at `speed` 0..1. */
export function zenNotesAt(step: number, world: number, speed: number): Note[] {
  const chords = ZEN_MUSIC.worlds[world];
  const chordSteps = ZEN_MUSIC.barsPerChord * STEPS_PER_BAR;
  const chordIndex = Math.floor(step / chordSteps) % chords.length;
  const at = step % chordSteps;
  const notes: Note[] = [];
  if (at === 0) {
    const { root, chord } = chords[chordIndex];
    notes.push({ voice: 'sub', midi: root, steps: chordSteps });
    for (const midi of chord) notes.push({ voice: 'pad', midi, steps: chordSteps });
  }
  for (const [on, degree, from] of ZEN_MUSIC.bells) {
    // The pattern moves up the scale with each chord, so it does not repeat every few seconds.
    if (on === at && speed >= from) notes.push({ voice: 'bell', midi: bellNote(degree + chordIndex), steps: 1 });
  }
  return notes;
}

/** The nth note of the bells' scale, counting on through the octaves. */
export function bellNote(n: number): number {
  const { scale, bellRoot } = ZEN_MUSIC;
  return bellRoot + scale[n % scale.length] + 12 * Math.floor(n / scale.length);
}
