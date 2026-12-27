import { ENV, HORIZON } from './constants';
import { hashNoise } from './rng';

export type HorizonShape = (typeof HORIZON.shapes)[number];

/** Seeded backdrop geometry as pairs of (x, y) vertices for each line segment. */
export function horizonSegments(shape: HorizonShape, seed: number): number[] {
  const { mountainSpread: spread, mountainBaseY: base, mountainMaxHeight: maxHeight } = ENV;
  const left = -spread / 2;
  const segments: number[] = [];

  switch (shape) {
    case 'peaks': {
      const step = spread / ENV.mountainCount;
      let prevX = left;
      for (let i = 1; i <= ENV.mountainCount; i++) {
        const x = left + i * step;
        const peak = (hashNoise(seed, i) * 0.5 + 0.5) * maxHeight;
        const midX = (prevX + x) / 2;
        segments.push(prevX, base, midX, peak, midX, peak, x, base);
        prevX = x;
      }
      break;
    }
    case 'skyline': {
      const { towerCount, towerWidthFraction, minHeightFraction, maxHeightFraction } = HORIZON.skyline;
      const width = (spread / towerCount) * towerWidthFraction;
      const step = (spread - width) / (towerCount - 1);
      for (let i = 0; i < towerCount; i++) {
        const x0 = left + i * step;
        const x1 = x0 + width;
        const noise = hashNoise(seed, i) * 0.5 + 0.5;
        const top = (minHeightFraction + noise * (maxHeightFraction - minHeightFraction)) * maxHeight;
        segments.push(x0, base, x0, top, x0, top, x1, top, x1, top, x1, base);
      }
      break;
    }
    case 'stacks': {
      const { plantHeightFraction, chimneyCount, chimneyHalfWidth, minHeightFraction, maxHeightFraction } = HORIZON.stacks;
      const plantY = plantHeightFraction * maxHeight;
      const step = spread / chimneyCount;
      let prevX = left;
      for (let i = 0; i < chimneyCount; i++) {
        const center = left + (i + 0.5) * step;
        const x0 = center - chimneyHalfWidth;
        const x1 = center + chimneyHalfWidth;
        const noise = hashNoise(seed, i) * 0.5 + 0.5;
        const top = (minHeightFraction + noise * (maxHeightFraction - minHeightFraction)) * maxHeight;
        segments.push(
          prevX, plantY, x0, plantY,
          x0, plantY, x0, top,
          x0, top, x1, top,
          x1, top, x1, plantY,
        );
        prevX = x1;
      }
      segments.push(prevX, plantY, spread / 2, plantY);
      break;
    }
    case 'hills': {
      const { sampleCount, broadWaves, narrowWaves, narrowWeight, heightFraction } = HORIZON.hills;
      const turn = 2 * Math.PI;
      const broadPhase = hashNoise(seed, 0) * Math.PI;
      const narrowPhase = hashNoise(seed, 1) * Math.PI;
      const broadWeight = 1 - narrowWeight;
      const heightRange = heightFraction * maxHeight - base;
      let prevX = left;
      let prevY: number = base;
      for (let i = 0; i < sampleCount; i++) {
        const fraction = i / (sampleCount - 1);
        const x = left + spread * fraction;
        const waves = broadWeight * Math.sin(turn * broadWaves * fraction + broadPhase)
          + narrowWeight * Math.sin(turn * narrowWaves * fraction + narrowPhase);
        const y = base + heightRange * (waves + 1) / 2;
        if (i > 0) segments.push(prevX, prevY, x, y);
        prevX = x;
        prevY = y;
      }
      break;
    }
  }
  return segments;
}

/** Opacity for one outline at rest or during a biome transition. */
export function horizonOpacity(index: number, from: number, to: number, blend: number): number {
  if (from === to) return index === from ? ENV.mountainOpacity : 0;
  if (index === from) return ENV.mountainOpacity * (1 - blend);
  if (index === to) return ENV.mountainOpacity * blend;
  return 0;
}
