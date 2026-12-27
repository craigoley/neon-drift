import { expect, it } from 'vitest';
import { biomeToastLabel } from '../biomeName';
import { BIOMES } from '../constants';

it('NEONDRIFT-T20 biomeToastLabel names every world in upper case', () => {
  expect(BIOMES.map((_, index) => biomeToastLabel(index))).toEqual([
    'SUNSET', 'MIDNIGHT', 'TOXIC', 'DAWN',
  ]);
});

it('NEONDRIFT-T20 biomeToastLabel wraps an index past the last world', () => {
  expect(biomeToastLabel(BIOMES.length)).toBe('SUNSET');
  expect(biomeToastLabel(BIOMES.length + 1)).toBe('MIDNIGHT');
  expect(biomeToastLabel(-1)).toBe('DAWN');
});
