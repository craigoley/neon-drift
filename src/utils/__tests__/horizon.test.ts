import { expect, it } from 'vitest';
import { createGameState, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { BIOMES, BIOME_CYCLE, ENV, HORIZON } from '../constants';
import { horizonOpacity, horizonSegments, type HorizonShape } from '../horizon';
import { hashNoise } from '../rng';

const SEEDS = [0, 21, 0xffffffff];

function lines(shape: HorizonShape, seed: number): number[][] {
  const vertices = horizonSegments(shape, seed);
  expect(vertices.length % 4).toBe(0);
  const segments: number[][] = [];
  for (let i = 0; i < vertices.length; i += 4) segments.push(vertices.slice(i, i + 4));
  return segments;
}

it("NEONDRIFT-T21 Sunset's horizon is the same ridge as before", () => {
  for (const seed of SEEDS) {
    const ridge: number[] = [];
    const step = ENV.mountainSpread / ENV.mountainCount;
    let prevX = -ENV.mountainSpread / 2;
    let prevY = ENV.mountainBaseY;
    for (let i = 1; i <= ENV.mountainCount; i++) {
      const x = -ENV.mountainSpread / 2 + i * step;
      const peak = (hashNoise(seed, i) * 0.5 + 0.5) * ENV.mountainMaxHeight;
      const midX = (prevX + x) / 2;
      ridge.push(prevX, prevY, midX, peak);
      ridge.push(midX, peak, x, ENV.mountainBaseY);
      prevX = x;
      prevY = ENV.mountainBaseY;
    }
    expect(horizonSegments('peaks', seed)).toEqual(ridge);
  }
});

it("NEONDRIFT-T21 every world's horizon has its own outline", () => {
  expect(HORIZON.shapes).toHaveLength(BIOMES.length);
  expect(BIOMES.map(({ id }, index) => [id, HORIZON.shapes[index]])).toEqual([
    ['sunset', 'peaks'],
    ['midnight', 'skyline'],
    ['toxic', 'stacks'],
    ['dawn', 'hills'],
  ]);
  const seed = 21;
  const base = ENV.mountainBaseY;
  const [peaks, skyline, stacks, hills] = HORIZON.shapes.map((shape) => lines(shape, seed));

  expect(peaks.every(([x0, y0, x1, y1]) => x0 < x1 && y0 !== y1)).toBe(true);

  const towerRoofs = skyline.filter(([x0, y0, x1, y1]) => x0 < x1 && y0 === y1 && y0 > base);
  expect(towerRoofs).toHaveLength(HORIZON.skyline.towerCount);
  expect(skyline.filter(([x0, , x1]) => x0 === x1)).toHaveLength(towerRoofs.length * 2);
  for (let i = 1; i < towerRoofs.length; i++) {
    expect(towerRoofs[i][0]).toBeGreaterThan(towerRoofs[i - 1][2]);
  }

  const stackWalls = stacks.filter(([x0, , x1]) => x0 === x1);
  expect(stackWalls).toHaveLength(HORIZON.stacks.chimneyCount * 2);
  const plantY = HORIZON.stacks.plantHeightFraction * ENV.mountainMaxHeight;
  const plant = stacks.filter(([, y0, , y1]) => y0 === plantY && y1 === plantY);
  expect(plant).toHaveLength(HORIZON.stacks.chimneyCount + 1);
  expect(stacks.filter(([, y0, , y1]) => y0 === y1 && y0 > plantY))
    .toHaveLength(HORIZON.stacks.chimneyCount);
  for (let i = 1; i < stacks.length; i++) expect(stacks[i].slice(0, 2)).toEqual(stacks[i - 1].slice(2));

  expect(hills).toHaveLength(HORIZON.hills.sampleCount - 1);
  expect(hills.every(([x0, y0, x1, y1]) => x0 < x1 && Math.abs(y1 - y0) / (x1 - x0) < 0.5)).toBe(true);
  expect(hills.some(([, y0, , y1]) => y1 > y0)).toBe(true);
  expect(hills.some(([, y0, , y1]) => y1 < y0)).toBe(true);
  for (let i = 1; i < hills.length; i++) expect(hills[i].slice(0, 2)).toEqual(hills[i - 1].slice(2));
});

it('NEONDRIFT-T21 no horizon rises above the mountain height', () => {
  for (const shape of HORIZON.shapes) {
    for (const seed of SEEDS) {
      const segments = lines(shape, seed);
      expect(segments[0][0]).toBeCloseTo(-ENV.mountainSpread / 2);
      expect(segments[segments.length - 1][2]).toBeCloseTo(ENV.mountainSpread / 2);
      const heights = segments.flatMap(([, y0, , y1]) => [y0, y1]);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(ENV.mountainBaseY);
      expect(Math.max(...heights)).toBeLessThanOrEqual(ENV.mountainMaxHeight);
    }
  }
});

it('NEONDRIFT-T21 horizonOpacity fades the old world out as the new one fades in', () => {
  const { span, transitionFraction } = BIOME_CYCLE;
  const intent = createIntent();
  const restingOpacities = (world: number) => HORIZON.shapes.map((_, i) => i === world ? ENV.mountainOpacity : 0);

  for (let from = 0; from < BIOMES.length; from++) {
    const to = (from + 1) % BIOMES.length;
    const opacitiesAt = (distance: number) => {
      const game = startRun(createGameState(21), undefined, from);
      game.distance = distance;
      update(game, intent, 0);
      return HORIZON.shapes.map((_, i) => horizonOpacity(i, game.biome.from, game.biome.to, game.biome.blend));
    };

    expect(opacitiesAt(0)).toEqual(restingOpacities(from));
    for (const progress of [0.25, 0.5, 0.75]) {
      const opacities = opacitiesAt((1 - transitionFraction * (1 - progress)) * span);
      expect(opacities[from]).toBeCloseTo(ENV.mountainOpacity * (1 - progress));
      expect(opacities[to]).toBeCloseTo(ENV.mountainOpacity * progress);
      expect(opacities.filter((_, i) => i !== from && i !== to)).toEqual([0, 0]);
    }
    expect(opacitiesAt(span)).toEqual(restingOpacities(to));
  }
});
