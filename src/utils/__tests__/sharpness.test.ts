import { describe, expect, it } from 'vitest';
import { SHARPNESS } from '../constants';
import { Sharpness } from '../sharpness';

const SMALLEST = SHARPNESS.steps[SHARPNESS.steps.length - 1];

/** Ten seconds or so of frames whose length depends on the current sharpness. */
function play(s: Sharpness, frameMs: (scale: number) => number, frames = 1000): number[] {
  const changes: number[] = [];
  for (let i = 0; i < frames; i++) if (s.push(frameMs(s.scale))) changes.push(s.scale);
  return changes;
}

describe('Sharpness', () => {
  it('stays at full sharpness while frames are on time', () => {
    expect(play(new Sharpness(), () => 16.7)).toEqual([]);
  });

  it('ignores a few slow frames', () => {
    const s = new Sharpness();
    let i = 0;
    expect(play(s, () => (i++ % 5 === 0 ? 40 : 16.7))).toEqual([]);
  });

  it('steps down only as far as it takes to run smoothly', () => {
    expect(play(new Sharpness(), (scale) => (scale === 1 ? 33.3 : 16.7))).toEqual([SHARPNESS.steps[1]]);
  });

  it('keeps the last step when that is still slow but clearly better', () => {
    const s = new Sharpness();
    play(s, (scale) => 80 * scale * scale);
    expect(s.scale).toBe(SMALLEST);
  });

  it('goes back to full sharpness for good when fewer pixels bring nothing', () => {
    const s = new Sharpness();
    expect(play(s, () => 33.3)).toEqual([...SHARPNESS.steps.slice(1), 1]);
    expect(play(s, () => 33.3)).toEqual([]);
  });

  it('learns nothing from stalls, or from the frames before a restart', () => {
    const s = new Sharpness();
    expect(play(s, () => SHARPNESS.stallMs + 1)).toEqual([]);
    for (let i = 0; i < 20; i++) {
      play(s, () => 40, Math.floor(SHARPNESS.windowMs / 40) - 1);
      s.restart();
    }
    expect(s.scale).toBe(1);
  });
});
