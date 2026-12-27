/** What the player found in Zen stays found on this device. */
import { describe, expect, it } from 'vitest';
import { ZenPlacesStore } from '../ZenPlacesStore';
import { ZEN_BIOMES, ZEN_PLACES_STORAGE_KEY, ZEN_WORLD_PLACES } from '../../utils/constants';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[ZEN_PLACES_STORAGE_KEY, initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe('Zen places', () => {
  it('counts a place once and remembers it', () => {
    const storage = memory();
    const store = new ZenPlacesStore(storage);
    expect(store.find('dawn')).toBe(true);
    expect(store.find('dawn')).toBe(false);
    const later = new ZenPlacesStore(storage);
    expect(later.count).toBe(1);
    expect(later.find('dawn')).toBe(false);
    expect(later.find('ring')).toBe(true);
  });

  it('keeps what another tab found', () => {
    const storage = memory();
    const [one, two] = [new ZenPlacesStore(storage), new ZenPlacesStore(storage)];
    expect(one.find('dawn')).toBe(true);
    expect(two.find('ring')).toBe(true);
    expect(two.count).toBe(2);
    expect(two.find('dawn')).toBe(false);
    expect(one.find('ring')).toBe(false);
    expect(new ZenPlacesStore(storage).count).toBe(2);
  });

  it('starts empty from anything it cannot read, and skips places it does not know', () => {
    for (const bad of ['{', 'null', '{"a":1}', '"dawn"']) expect(new ZenPlacesStore(memory(bad)).count).toBe(0);
    expect(new ZenPlacesStore(memory('["dawn","toString","atlantis",3]')).count).toBe(1);
  });

  it('still works when storage is blocked', () => {
    const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    const store = new ZenPlacesStore(blocked);
    expect(store.find('arch')).toBe(true);
    expect(store.find('arch')).toBe(false);
  });

  it('knows the place of every world, in order', () => {
    expect(ZEN_WORLD_PLACES).toEqual(ZEN_BIOMES.map((world) => world.id));
  });
});
