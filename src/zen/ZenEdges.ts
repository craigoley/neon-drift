const SIDES = ['top', 'right', 'bottom', 'left'] as const;
type Side = (typeof SIDES)[number];

export const ZEN_SAFE_AREA = SIDES
  .map((side) => `--safe-${side}:env(safe-area-inset-${side}, 0px);`)
  .join('');

export function zenInset(side: Side, px: number): string {
  return `max(${px}px, var(--safe-${side}, 0px))`;
}

export function zenEdge(side: Side, px: number): string {
  return `${side}:${zenInset(side, px)};`;
}
