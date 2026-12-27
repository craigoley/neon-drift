export function crossedBest(score: number, best: number, shown: boolean): boolean {
  return !shown && best > 0 && score > best;
}
