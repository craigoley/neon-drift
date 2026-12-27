import { BIOMES, BIOME_CYCLE } from './constants';

/** Track distance of a slot in the recycled parallax window. */
export function slotTrackDistance(
  distance: number,
  parallax: number,
  gap: number,
  index: number,
  behind: number,
): number {
  return ((Math.floor((distance * parallax) / gap) + index - behind) * gap) / parallax;
}

/** Select the incoming world from the midpoint of its colour blend onwards. */
export function roadsideWorldAt(trackDistance: number): number {
  const { span, transitionFraction } = BIOME_CYCLE;
  const world = Math.floor((trackDistance + span * transitionFraction / 2) / span);
  const count = BIOMES.length;
  return ((world % count) + count) % count;
}
