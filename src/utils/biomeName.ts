import { BIOMES } from './constants';

export function biomeToastLabel(index: number): string {
  const count = BIOMES.length;
  const wrappedIndex = ((index % count) + count) % count;
  return BIOMES[wrappedIndex].displayName.toUpperCase();
}
