/**
 * The diamonds the car has collected. They fly around it until it comes near a special place; then
 * they fly over there and light it up. The more diamonds a place has, the brighter it shines, with a
 * crown of diamonds and a beam that can be seen from far away. It stays lit for the rest of the
 * session. Not a score: nothing is counted for the player, and nothing is saved.
 *
 * PURE (no three.js, no DOM). ZenGemsView draws; ZenLandmarks, ZenVoid and ZenCavern shine.
 */

import { ZEN_GEMS, ZEN_LANDMARK, ZEN_TUNNEL_CAVERN, ZEN_VOID } from '../utils/constants';
import { clamp } from '../utils/math';
import { heightAt } from './ZenHeight';
import { landmarksInRadius, LANDMARK_TUNNEL, type Landmark, type LandmarkType } from './ZenLandmarkModel';

/** A landmark by its id, or what stands in the middle of a hidden place. */
export type GemPlaceId = number | 'void' | 'cave';

/** Where the diamonds of a place gather. */
export interface GemSpot {
  id: GemPlaceId;
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface GemPlace extends GemSpot {
  count: number;
  /** How many of them came with the last gift, and the seconds since. */
  fresh: number;
  since: number;
}

export class ZenGems {
  /** Diamonds that fly with the car. */
  carried = 0;
  /** Seconds since the last one joined. */
  since = 0;
  readonly places = new Map<GemPlaceId, GemPlace>();

  collect(): void {
    if (this.carried === ZEN_GEMS.most) return;
    this.carried++;
    this.since = 0;
  }

  update(dt: number): void {
    this.since += dt;
    for (const place of this.places.values()) place.since += dt;
  }

  /** The car is near a place: hand over what fits. Returns how many diamonds went there. */
  give(spot: GemSpot): number {
    const place = this.places.get(spot.id) ?? { ...spot, count: 0, fresh: 0, since: 0 };
    const gift = Math.min(this.carried, ZEN_GEMS.most - place.count);
    if (gift === 0 || (place.count === 0 && gift < ZEN_GEMS.least)) return 0;
    this.carried -= gift;
    // The other mouth of a tunnel may be the nearer one now.
    this.places.set(spot.id, Object.assign(place, spot, { count: place.count + gift, fresh: gift, since: 0 }));
    return gift;
  }

  /** How brightly a place shines, 0 to 1. It grows as the diamonds arrive. */
  light(id: GemPlaceId): number {
    const place = this.places.get(id);
    if (!place) return 0;
    const arriving = place.fresh * (1 - arrived(place, place.fresh - 1));
    return (place.count - arriving) / ZEN_GEMS.most;
  }
}

/** How far the `i`th diamond of the last gift has flown, 0 to 1. */
export function arrived(place: GemPlace, i: number): number {
  return clamp((place.since - i * ZEN_GEMS.flyGap) / ZEN_GEMS.flySeconds, 0, 1);
}

/** Height of the top of a landmark over the ground, before its scale. */
const TOPS: readonly number[] = [
  ZEN_LANDMARK.ringRadius * (1 + ZEN_LANDMARK.ringCentreFactor),
  ZEN_LANDMARK.archHeight + ZEN_LANDMARK.archRise,
  ZEN_LANDMARK.gatewayHeight + ZEN_LANDMARK.gatewayRise,
  ZEN_LANDMARK.vistaHeight,
  ZEN_LANDMARK.tunnelBeaconHeight,
];

export const landmarkTop = (type: LandmarkType): number => TOPS[type];

/** The place of a landmark's diamonds: over its top; for a tunnel, over the mouth on the car's side. */
export function landmarkSpot(seed: number, landmark: Landmark, carX: number, carZ: number): GemSpot {
  let { x, z } = landmark;
  if (landmark.type === LANDMARK_TUNNEL) {
    const sin = Math.sin(landmark.rotationY);
    const cos = Math.cos(landmark.rotationY);
    const side = Math.sign((carX - x) * sin + (carZ - z) * cos) || 1;
    const out = side * (ZEN_LANDMARK.tunnelLength / 2) * landmark.scale;
    x += sin * out;
    z += cos * out;
  }
  const y = heightAt(seed, landmark.x, landmark.z) + (landmarkTop(landmark.type) + ZEN_GEMS.crownOver) * landmark.scale;
  return { id: landmark.id, name: ZEN_GEMS.names[landmark.type], x, y, z, radius: ZEN_GEMS.crownRadius * landmark.scale };
}

/** The heart of The Void, or the spire of the cave, as a place for diamonds. */
export function hiddenSpot(id: 'void' | 'cave', at: { x: number; y: number; z: number }): GemSpot {
  const top = id === 'void' ? ZEN_VOID.heartFloat + ZEN_VOID.heartHeight : ZEN_TUNNEL_CAVERN.centerpieceHeight;
  return { id, name: ZEN_GEMS.hiddenNames[id], x: at.x, y: at.y + top + 2 * ZEN_GEMS.crownOver, z: at.z, radius: 2 * ZEN_GEMS.crownRadius };
}

/** The place near enough to give diamonds to, if any. In a hidden place, they are all for its middle,
 *  not for the portal the car arrives at. */
export function spotNear(seed: number, x: number, z: number, hidden: GemSpot | null): GemSpot | null {
  if (hidden) return Math.hypot(hidden.x - x, hidden.z - z) < ZEN_GEMS.giveHidden ? hidden : null;
  for (const landmark of landmarksInRadius(seed, x, z, ZEN_GEMS.queryRadius)) {
    const spot = landmarkSpot(seed, landmark, x, z);
    if (Math.hypot(spot.x - x, spot.z - z) < ZEN_GEMS.giveDistance) return spot;
  }
  return null;
}
