import { describe, it, expect } from 'vitest';
import { ZenHint } from '../ZenHint';
import { ZEN, ZEN_HINT } from '../../utils/constants';

const DT = 1 / 60;

function run(hint: ZenHint, speed: number, seconds: number): boolean {
  let done = false;
  for (let t = 0; t < seconds; t += DT) done = hint.update(speed, DT);
  return done;
}

describe('the Zen controls hint', () => {
  it('waits for a player who has not driven yet', () => {
    expect(run(new ZenHint(), 0, 60)).toBe(false);
  });

  it('goes after the player has driven long enough to read it, and never comes back', () => {
    const hint = new ZenHint();
    expect(run(hint, ZEN.maxSpeed, ZEN_HINT.readSeconds - 0.5)).toBe(false);
    expect(run(hint, ZEN.maxSpeed, 1)).toBe(true);
    expect(run(hint, 0, 60)).toBe(true);
  });

  it('counts driving in short bursts', () => {
    const hint = new ZenHint();
    run(hint, ZEN.maxSpeed, ZEN_HINT.readSeconds / 2);
    run(hint, 0, 30);
    expect(run(hint, ZEN.maxSpeed, ZEN_HINT.readSeconds / 2 + 0.5)).toBe(true);
  });
});
