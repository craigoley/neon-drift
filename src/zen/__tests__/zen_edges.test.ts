import { expect, it } from 'vitest';
import { ZEN_SAFE_AREA, zenEdge, zenInset } from '../ZenEdges';

it('NEONDRIFT-T45 a Zen control keeps its distance from the edge or the notch, whichever is larger', () => {
  const offsets = [['top', 12], ['right', 14], ['bottom', 24], ['left', 12]] as const;
  for (const [side, margin] of offsets) {
    const inset = `max(${margin}px, var(--safe-${side}, 0px))`;
    expect(zenInset(side, margin)).toBe(inset);
    expect(zenEdge(side, margin)).toBe(`${side}:${inset};`);
  }
});

it('NEONDRIFT-T45 the Zen overlay reads all four insets of the phone', () => {
  expect(ZEN_SAFE_AREA).toBe(
    '--safe-top:env(safe-area-inset-top, 0px);' +
    '--safe-right:env(safe-area-inset-right, 0px);' +
    '--safe-bottom:env(safe-area-inset-bottom, 0px);' +
    '--safe-left:env(safe-area-inset-left, 0px);',
  );
});
