/**
 * Remembers which kinds of place the player has found in Zen, on this device only. Falls back
 * to memory when storage is blocked, and ignores anything it cannot read.
 */

import { ZEN_PLACES, ZEN_PLACES_STORAGE_KEY, type ZenPlaceId } from '../utils/constants';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export class ZenPlacesStore {
  private readonly found: Set<ZenPlaceId>;
  private readonly storage: StorageLike | null;

  constructor(storage: StorageLike | null = resolveStorage()) {
    this.storage = storage;
    this.found = new Set(this.load());
  }

  get count(): number {
    return this.found.size;
  }

  /** Note that the player is at a place. True the first time ever. */
  find(id: ZenPlaceId): boolean {
    if (this.found.has(id)) return false;
    // Another tab may have found places since this one started: keep those too.
    for (const other of this.load()) this.found.add(other);
    if (this.found.has(id)) return false;
    this.found.add(id);
    try {
      this.storage?.setItem(ZEN_PLACES_STORAGE_KEY, JSON.stringify([...this.found]));
    } catch {
      // Storage full or blocked: it still counts until the page closes.
    }
    return true;
  }

  private load(): ZenPlaceId[] {
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(ZEN_PLACES_STORAGE_KEY) ?? '[]');
      return Array.isArray(saved) ? saved.filter((id): id is ZenPlaceId => Object.hasOwn(ZEN_PLACES, String(id))) : [];
    } catch {
      return [];
    }
  }
}

/** One for the whole page, so that leaving Zen forgets nothing even when storage is blocked. */
export const zenPlaces = new ZenPlacesStore();
