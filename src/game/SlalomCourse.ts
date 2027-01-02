/**
 * DAILY SLALOM course (NEONDRIFT-T139). PURE — no three, no DOM, no Rng draws.
 *
 * The Daily spawns one gate per second. This file says WHERE each gap lies: open
 * stretches keep the gate's own random place, and between them come a ZIGZAG (the gap
 * jumps from side to side) and a smooth CURVE (the gap follows a sine). The stretches
 * follow from the seed of the day, so one date gives one road. Spacing and opening
 * width are never touched — only `laneOffset` of a gate that is already configured.
 *
 * Traffic.ts imports this file; this file imports nothing from Traffic.ts (structural types below).
 */

import { detSin } from '../utils/detmath';
import { GATE, ObstacleKind, ROAD, SLALOM_COURSE } from '../utils/constants';
import { hashNoise } from '../utils/rng';

/** The few fields of a gate this file reads. Declared here (not imported from Traffic.ts) so the two files form no cycle. */
export interface CourseGate {
  id: number;
  laneOffset: number;
  openingHalfWidth: number;
}
interface CuedGate extends CourseGate {
  active: boolean;
  passed: boolean;
  kind: ObstacleKind;
  distance: number;
}

export type SlalomStretch = 'open' | 'zigzag' | 'weave';

/** Hash keys (arbitrary, not tuning values) for the order of a pair, the first side and the phase. */
const ORDER_KEY = 0x5a17a1;
const SIDE_KEY = 0x51de01;
const PHASE_KEY = 0x9a5e01;

/** Which pair of special stretches a gate lies in (stretches 1 and 3 are pair 0, 5 and 7 pair 1 …). */
function pairOf(gate: number): number {
  return Math.floor(Math.floor(gate / SLALOM_COURSE.stretchGates) / 4);
}

/**
 * The kind of stretch a gate (counted from 0) lies in. Even stretches are open; the odd
 * ones come in pairs of one zigzag and one weave, and the seed says which comes first.
 */
export function slalomStretch(seed: number, gate: number): SlalomStretch {
  const n = Math.floor(gate / SLALOM_COURSE.stretchGates);
  if (n % 2 === 0) return 'open';
  const zigzagFirst = hashNoise(seed, ORDER_KEY + pairOf(gate)) >= 0;
  const isFirstOfPair = n % 4 === 1;
  return zigzagFirst === isFirstOfPair ? 'zigzag' : 'weave';
}

/**
 * Move a freshly configured gate to its place in the course. `slot.id` is the gate
 * number (the Daily seeds no opening obstacle, so ids count the gates from 0).
 */
export function placeGate(slot: CourseGate, seed: number): void {
  const stretch = slalomStretch(seed, slot.id);
  if (stretch === 'open') return;
  const room = ROAD.halfWidth - slot.openingHalfWidth;
  // The gate's own random place, -1 to 1; a little of it stays so no two runs of a stretch are alike.
  const share = room > 0 ? slot.laneOffset / room : 0;
  // Room that keeps every gap wholly on the road, whatever its width.
  const span = ROAD.halfWidth - GATE.openingHalfWidthMax;
  const inStretch = slot.id % SLALOM_COURSE.stretchGates;
  const pair = pairOf(slot.id);
  if (stretch === 'zigzag') {
    // Each pair has exactly one zigzag, so the pair number counts the zigzags before this one.
    const swing = Math.min(SLALOM_COURSE.zigzagMax, SLALOM_COURSE.zigzagStart + SLALOM_COURSE.zigzagStep * pair);
    const first = hashNoise(seed, SIDE_KEY + pair) >= 0 ? 1 : -1;
    const side = inStretch % 2 === 0 ? first : -first;
    slot.laneOffset = span * (side * swing + SLALOM_COURSE.jitter * share);
  } else {
    const phase = hashNoise(seed, PHASE_KEY + pair) * Math.PI;
    slot.laneOffset =
      span * (SLALOM_COURSE.weaveReach * detSin(phase + SLALOM_COURSE.weaveTurn * inStretch) + SLALOM_COURSE.jitter * share);
  }
}

/**
 * The special stretch to announce between two distances, or null. A stretch is announced
 * once: when its first gate comes within `cueLookahead` of the car between `from` and `to`.
 * null when `to <= from` (a restart), and for an open stretch.
 */
export function slalomCue(traffic: { pool: readonly CuedGate[] }, seed: number, from: number, to: number): 'zigzag' | 'weave' | null {
  if (to <= from) return null;
  for (const gate of traffic.pool) {
    if (!gate.active || gate.passed || gate.kind !== ObstacleKind.Gate) continue;
    if (gate.id % SLALOM_COURSE.stretchGates !== 0) continue;
    if (!(gate.distance - from > SLALOM_COURSE.cueLookahead && SLALOM_COURSE.cueLookahead >= gate.distance - to)) continue;
    const stretch = slalomStretch(seed, gate.id);
    if (stretch !== 'open') return stretch;
  }
  return null;
}
