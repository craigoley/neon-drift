import { expect, it } from 'vitest';
import { CAR_VIS, RACE_START, RIVAL_FADE } from '../constants';
import { rivalOpacity } from '../rivalFade';

it("NEONDRIFT-T81 the rival is see-through on the player's car and solid when clear of it", () => {
  const { width, length } = CAR_VIS;
  const { minOpacity, clearance } = RIVAL_FADE;
  expect(rivalOpacity(0, 0)).toBe(minOpacity);
  expect(rivalOpacity(width, 0)).toBe(minOpacity);
  expect(rivalOpacity(0, length)).toBe(minOpacity);
  expect(rivalOpacity(width + clearance, 0)).toBe(1);
  expect(rivalOpacity(0, length + clearance)).toBe(1);
  expect(rivalOpacity(0, -(length + clearance))).toBe(1);
  expect(rivalOpacity(width + clearance, length + clearance / 2)).toBe(1);

  let previous: number = minOpacity;
  for (const fraction of [0, 0.25, 0.5, 0.75, 1, 2]) {
    const lateral = width + clearance * fraction;
    const forward = length + clearance * fraction;
    const opacity = rivalOpacity(lateral, 0);
    expect(opacity).toBeGreaterThanOrEqual(previous);
    expect(opacity).toBeCloseTo(minOpacity + (1 - minOpacity) * Math.min(fraction, 1));
    expect(rivalOpacity(-lateral, 0)).toBe(opacity);
    expect(rivalOpacity(0, forward)).toBeCloseTo(opacity);
    expect(rivalOpacity(0, -forward)).toBeCloseTo(opacity);
    previous = opacity;
  }
});

it('NEONDRIFT-T81 the rival is solid on the start grid', () => {
  expect(rivalOpacity(RACE_START.gridOffset, 0)).toBe(1);
});
