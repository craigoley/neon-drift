import { describe, expect, it } from 'vitest';
import { SHARPNESS } from '../constants';
import { ModeSharpness, Sharpness, type SharpnessMode } from '../sharpness';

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

const SLOW_FRAME_MS = 33.3;

function playMode(meter: ModeSharpness, mode: SharpnessMode, target: number = SHARPNESS.steps[1]): number[] {
  const changes: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const ms = meter.scale(mode) > target ? SLOW_FRAME_MS : 16.7;
    const scale = meter.push(mode, ms, true);
    if (scale !== null) changes.push(scale);
  }
  return changes;
}

describe('ModeSharpness', () => {
  it('NEONDRIFT-T27 Zen starts at full sharpness after a race that stepped down', () => {
    const meter = new ModeSharpness();
    playMode(meter, 'race');
    expect(meter.scale('race')).toBeLessThan(1);
    expect(meter.enterZen()).toBe(1);
    expect(meter.scale('zen')).toBe(1);

    playMode(meter, 'zen');
    expect(meter.scale('zen')).toBeLessThan(1);
    meter.leaveZen();
    expect(meter.enterZen()).toBe(1);
    expect(meter.scale('zen')).toBe(1);
  });

  it('NEONDRIFT-T27 Zen draws fewer pixels by itself when its frames run slow', () => {
    const meter = new ModeSharpness();
    meter.enterZen();
    expect(playMode(meter, 'zen')).toEqual([SHARPNESS.steps[1]]);
    expect(meter.scale('zen')).toBe(SHARPNESS.steps[1]);
  });

  it('NEONDRIFT-T27 leaving Zen gives the race back its own sharpness', () => {
    const meter = new ModeSharpness();
    playMode(meter, 'race');
    const raceScale = meter.scale('race');
    expect(raceScale).toBe(SHARPNESS.steps[1]);

    meter.enterZen();
    expect(playMode(meter, 'zen', SMALLEST)).toEqual(SHARPNESS.steps.slice(1));
    expect(meter.scale('race')).toBe(raceScale);
    expect(meter.leaveZen()).toBe(raceScale);
  });

  it('NEONDRIFT-T27 sharpness=full keeps Zen and the race at full sharpness', () => {
    const meter = new ModeSharpness(true);
    expect(playMode(meter, 'race')).toEqual([]);
    expect(meter.enterZen()).toBe(1);
    expect(playMode(meter, 'zen')).toEqual([]);
    expect(meter.scale('race')).toBe(1);
    expect(meter.scale('zen')).toBe(1);
    expect(meter.leaveZen()).toBe(1);
  });

  it('NEONDRIFT-T27 the race still steps down by itself and learns nothing while not playing', () => {
    const meter = new ModeSharpness();
    const windowFrames = Math.ceil(SHARPNESS.windowMs / SLOW_FRAME_MS);
    for (let i = 0; i < windowFrames - 1; i++) {
      expect(meter.push('race', SLOW_FRAME_MS, true)).toBeNull();
    }
    for (let i = 0; i < windowFrames; i++) {
      expect(meter.push('race', SLOW_FRAME_MS, false)).toBeNull();
    }
    for (let i = 0; i < windowFrames; i++) {
      expect(meter.push('race', SLOW_FRAME_MS, true)).toBeNull();
    }
    expect(meter.scale('race')).toBe(1);
    expect(playMode(meter, 'race')).toEqual([SHARPNESS.steps[1]]);
    for (let i = 0; i < windowFrames; i++) {
      expect(meter.push('race', SLOW_FRAME_MS, false)).toBeNull();
    }
    expect(meter.scale('race')).toBe(SHARPNESS.steps[1]);
  });
});
