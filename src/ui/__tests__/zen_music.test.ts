/** The Zen soundtrack: calm at rest, more bells at speed, and no clash between worlds. */
import { describe, expect, it } from 'vitest';
import { STEPS_PER_BAR } from '../../audio/score';
import { zenNotesAt } from '../../audio/zenScore';
import { ZEN_BIOMES, ZEN_MUSIC } from '../../utils/constants';

const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11];
const LOOP = 4 * ZEN_MUSIC.barsPerChord * STEPS_PER_BAR;
const loop = (world: number, speed: number) =>
  Array.from({ length: LOOP }, (_, step) => zenNotesAt(step, world, speed)).flat();

describe('Zen soundtrack', () => {
  it('has chords for every world and for the hidden places', () => {
    expect(ZEN_MUSIC.worlds).toHaveLength(ZEN_BIOMES.length + 1);
  });

  it('keeps every world on the same scale, so a border never clashes', () => {
    for (let world = 0; world < ZEN_MUSIC.worlds.length; world++) {
      for (const note of loop(world, 1)) expect(WHITE_KEYS).toContain(note.midi % 12);
    }
  });

  it('plays more bells the faster the car goes, and the same chords', () => {
    const count = (speed: number, voice: string) => loop(0, speed).filter((n) => n.voice === voice).length;
    expect(count(0, 'bell')).toBeGreaterThan(0);
    expect(count(0.5, 'bell')).toBeGreaterThan(count(0, 'bell'));
    expect(count(1, 'bell')).toBeGreaterThan(count(0.5, 'bell'));
    expect(count(1, 'pad')).toBe(count(0, 'pad'));
  });

  it('has no drums', () => {
    expect(loop(1, 1).some((n) => ['kick', 'snare', 'hat'].includes(n.voice))).toBe(false);
  });
});
