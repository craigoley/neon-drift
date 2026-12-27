/**
 * ZEN lights: a trail of floating lights from the car to the next landmark, so there is always
 * something to follow. Driving through one plays a note; lights in a row climb the scale. Not a
 * score: nothing is counted, and a player who drives off simply gets a new trail.
 *
 * PURE (no three.js, no DOM): where the lights are and which ones are lit. ZenLightsView draws.
 */

import { SCENERY, ZEN, ZEN_LIGHTS } from '../utils/constants';
import { wrapToPi } from '../utils/math';
import { clearProps } from './ZenClearing';
import { landmarksInRadius, type Landmark } from './ZenLandmarkModel';
import { drivableSurfaceY } from './ZenLandmarkSurface';
import { deflectPoint, propSolidRadius, worldToChunk } from './ZenWorld';

const { maxLights } = ZEN_LIGHTS;

export class ZenLights {
  /** The trail: `count` lights, their position, and the seconds since each was collected
   *  (negative = still lit). */
  count = 0;
  readonly x = new Float64Array(maxLights);
  readonly y = new Float64Array(maxLights);
  readonly z = new Float64Array(maxLights);
  readonly since = new Float64Array(maxLights);
  /** The first light the car has not passed yet. */
  next = 0;

  private readonly seed: number;
  /** The last landmarks a trail led to, so that the next one leads somewhere else. */
  private readonly visited: number[] = [];
  /** Lights collected in a row. */
  private streak = 0;
  private wait: number = ZEN_LIGHTS.pauseSeconds;

  constructor(seed: number) {
    this.seed = seed;
  }

  /** One frame of driving. Returns the note to play (0, 1, 2, …) when a light was collected,
   *  or -1. */
  update(x: number, z: number, heading: number, dt: number): number {
    for (let i = 0; i < this.count; i++) if (this.since[i] >= 0) this.since[i] += dt;
    if (this.next >= this.count) {
      this.wait -= dt;
      if (this.wait <= 0) this.lead(x, z, heading);
      return -1;
    }
    if (Math.hypot(x - this.x[this.next], z - this.z[this.next]) > ZEN_LIGHTS.lostDistance) {
      this.clear(); // warped away, or going somewhere else
      return -1;
    }
    let note = -1;
    for (let i = this.next; i < Math.min(this.count, this.next + ZEN_LIGHTS.reachAhead); i++) {
      if (this.since[i] < 0 && Math.hypot(x - this.x[i], z - this.z[i]) < ZEN_LIGHTS.collectRadius) {
        this.since[i] = 0;
        note = this.climb();
      }
    }
    while (this.next < this.count && this.passed(this.next, x, z)) {
      if (this.since[this.next] < 0) this.streak = 0;
      this.next++;
    }
    return note;
  }

  /** Take the trail away; a new one starts after a moment. */
  clear(): void {
    this.count = 0;
    this.next = 0;
    this.streak = 0;
    this.wait = ZEN_LIGHTS.pauseSeconds;
  }

  /** Notes climb to the top of the scale and back down, for as long as the row lasts. */
  private climb(): number {
    const top = ZEN_LIGHTS.topNote;
    const at = this.streak++ % (2 * top);
    return at <= top ? at : 2 * top - at;
  }

  /** Whether the car is beyond light `i`, seen along the trail. */
  private passed(i: number, x: number, z: number): boolean {
    const a = i + 1 < this.count ? i : i - 1;
    const dx = this.x[a + 1] - this.x[a];
    const dz = this.z[a + 1] - this.z[a];
    return (x - this.x[i]) * dx + (z - this.z[i]) * dz > 0;
  }

  /** Lay a new trail to the landmark that takes the least driving. */
  private lead(x: number, z: number, heading: number): void {
    this.clear();
    const target = this.choose(x, z, heading);
    if (!target) return;
    this.visited.push(target.id);
    if (this.visited.length > ZEN_LIGHTS.remember) this.visited.shift();

    // A smooth curve that leaves along the car's heading and arrives straight at the opening.
    const distance = Math.hypot(target.x - x, target.z - z);
    const bend = Math.min(distance * ZEN_LIGHTS.bendShare, ZEN_LIGHTS.bendMax);
    let axisX = Math.sin(target.rotationY);
    let axisZ = Math.cos(target.rotationY);
    if ((x - target.x) * axisX + (z - target.z) * axisZ < 0) {
      axisX = -axisX;
      axisZ = -axisZ;
    }
    const x1 = x + Math.sin(heading) * bend;
    const z1 = z - Math.cos(heading) * bend;
    const x2 = target.x + axisX * bend;
    const z2 = target.z + axisZ * bend;
    const steps = Math.ceil((distance + 2 * bend) / ZEN_LIGHTS.curveStep);
    let lastX = x;
    let lastZ = z;
    let sinceLight = ZEN_LIGHTS.spacing - ZEN_LIGHTS.firstAt;
    for (let s = 1; s <= steps && this.count < maxLights; s++) {
      const t = s / steps;
      const u = 1 - t;
      const px = u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * target.x;
      const pz = u * u * u * z + 3 * u * u * t * z1 + 3 * u * t * t * z2 + t * t * t * target.z;
      sinceLight += Math.hypot(px - lastX, pz - lastZ);
      lastX = px;
      lastZ = pz;
      if (sinceLight < ZEN_LIGHTS.spacing) continue;
      sinceLight = 0;
      this.place(px, pz);
    }
  }

  private choose(x: number, z: number, heading: number): Landmark | null {
    let best: Landmark | null = null;
    let least = Infinity;
    for (const landmark of landmarksInRadius(this.seed, x, z, ZEN_LIGHTS.searchRadius)) {
      const distance = Math.hypot(landmark.x - x, landmark.z - z);
      if (distance < ZEN_LIGHTS.minDistance || this.visited.includes(landmark.id)) continue;
      const turn = Math.abs(wrapToPi(Math.atan2(landmark.x - x, z - landmark.z) - heading));
      const cost = distance + turn * ZEN_LIGHTS.turnCost;
      if (cost < least) {
        least = cost;
        best = landmark;
      }
    }
    return best;
  }

  /** Add a light at (x, z), pushed clear of the buildings and posts around it. */
  private place(x: number, z: number): void {
    const cx = worldToChunk(x, ZEN.chunkSize);
    const cz = worldToChunk(z, ZEN.chunkSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const prop of clearProps(this.seed, cx + dx, cz + dz, SCENERY.layers.length)) {
          ({ x, z } = deflectPoint(x, z, prop.x, prop.z, propSolidRadius(prop) + ZEN_LIGHTS.propClearance));
        }
      }
    }
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = drivableSurfaceY(this.seed, x, z) + ZEN_LIGHTS.height;
    this.z[i] = z;
    this.since[i] = -1;
  }
}
