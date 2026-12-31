import { ObstacleKind, ROAD_CUE } from '../utils/constants';
import { pacedSpawnInterval, spawnInterval, type TrafficState } from './Traffic';

export type RoadStretch = 'heavy' | 'clear' | 'normal';

export function stretchAt(seed: number, distance: number): RoadStretch {
  const ratio = pacedSpawnInterval(seed, distance) / spawnInterval(distance);
  if (ratio <= ROAD_CUE.heavyRatio) return 'heavy';
  if (ratio >= ROAD_CUE.clearRatio) return 'clear';
  return 'normal';
}

export function roadAheadCue(seed: number, fromDistance: number, toDistance: number): 'heavy' | 'clear' | null {
  if (toDistance <= fromDistance || toDistance < ROAD_CUE.minDistance) return null;

  const previous = stretchAt(seed, fromDistance + ROAD_CUE.lookahead);
  const upcoming = stretchAt(seed, toDistance + ROAD_CUE.lookahead);
  return upcoming !== previous && upcoming !== 'normal' ? upcoming : null;
}

export function gateAhead(traffic: TrafficState, playerDistance: number): boolean {
  return traffic.pool.some((obstacle) => {
    if (!obstacle.active || obstacle.kind !== ObstacleKind.Gate || obstacle.passed) return false;
    const gap = obstacle.distance - playerDistance;
    return gap > 0 && gap <= ROAD_CUE.gateLookahead;
  });
}

export function rampAhead(traffic: TrafficState, playerDistance: number): boolean {
  return traffic.pool.some((obstacle) => {
    if (!obstacle.active || obstacle.kind !== ObstacleKind.Ramp) return false;
    const gap = obstacle.distance - playerDistance;
    return gap >= ROAD_CUE.rampTooClose && gap <= ROAD_CUE.rampLookahead;
  });
}
