export function crossedBest(score: number, best: number, shown: boolean): boolean {
  return !shown && best > 0 && score > best;
}

export function bestToBeat(slalom: boolean, classicBest: number, dailyBest: number): number {
  return slalom ? dailyBest : classicBest;
}
