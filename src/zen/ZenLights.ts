/**
 * ZEN lights: a trail of floating lights from the car to the next landmark, so there is always
 * something to follow. Driving through one plays a note; lights in a row climb the scale. Not a
 * score: nothing is counted, and a player who drives off simply gets a new trail.
 *
 * PURE (no three.js, no DOM): where the lights are and which ones are lit. ZenLightsView draws.
 */

import { SCENERY, ZEN, ZEN_LIGHTS, ZEN_TRAILS } from '../utils/constants';
import { wrapToPi } from '../utils/math';
import { clearProps } from './ZenClearing';
import { landmarksInRadius, type Landmark } from './ZenLandmarkModel';
import { drivableSurfaceY } from './ZenLandmarkSurface';
import { leadTrail, tunnelTrail, type TrailPoint } from './ZenTrails';
import { coveringTunnel } from './ZenTunnelPayoff';
import { deflectPoint, propSolidRadius, worldToChunk } from './ZenWorld';

const { maxLights } = ZEN_LIGHTS;

export interface HiddenGround {
  home: Landmark;
  solids: ReadonlyArray<{ x: number; z: number; radius: number }>;
}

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
  private collectRadius: number = ZEN_LIGHTS.collectRadius;
  /** In a hidden place: the way back, and what the lights must stay clear of. */
  private hidden: HiddenGround | null = null;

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
      if (this.since[i] < 0 && Math.hypot(x - this.x[i], z - this.z[i]) < this.collectRadius) {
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
    this.collectRadius = ZEN_LIGHTS.collectRadius;
  }

  /** Lay a trail of its own through a special place, instead of the one there is. */
  lay(points: readonly TrailPoint[], collectRadius: number = ZEN_LIGHTS.collectRadius): void {
    this.clear();
    this.collectRadius = collectRadius;
    for (const point of points) this.place(point);
  }

  /** The car came into a tunnel: light the way down, unless this trail does so already, the car is on
   *  its way out (back from the cave, it stands in the mouth and faces the world), or it was down
   *  there a moment ago: a trail that turns round at the mouth must not lead down again. */
  descend(tunnel: Landmark, along: number, heading: number): void {
    const inwards = -Math.sign(along) * (Math.sin(heading) * Math.sin(tunnel.rotationY) - Math.cos(heading) * Math.cos(tunnel.rotationY));
    if (inwards <= 0) return;
    if (this.visited.includes(tunnel.id)) return;
    this.lay(tunnelTrail(tunnel, along));
    this.visit(tunnel.id);
  }

  private visit(id: number): void {
    this.visited.push(id);
    if (this.visited.length > ZEN_LIGHTS.remember) this.visited.shift();
  }

  /** The car arrived in a hidden place (or left it: null). There, trails lead back to the portal. */
  enter(ground: HiddenGround | null, points: readonly TrailPoint[] = []): void {
    this.hidden = ground;
    this.lay(points);
  }

  /** Notes climb to the top of the scale and back down, for as long as the row lasts. */
  private climb(): number {
    const top = ZEN_LIGHTS.topNote;
    const at = this.streak++ % (2 * top);
    return at <= top ? at : 2 * top - at;
  }

  /** Whether the car is beyond light `i`, seen along the trail. */
  private passed(i: number, x: number, z: number): boolean {
    if (this.count < 2) return Math.hypot(x - this.x[i], z - this.z[i]) < this.collectRadius;
    const a = i + 1 < this.count ? i : i - 1;
    const dx = this.x[a + 1] - this.x[a];
    const dz = this.z[a + 1] - this.z[a];
    return (x - this.x[i]) * dx + (z - this.z[i]) * dz > 0;
  }

  /** Lay a new trail to the landmark that takes the least driving. */
  private lead(x: number, z: number, heading: number): void {
    this.clear();
    const targets = this.hidden ? [this.hidden.home] : this.targets(x, z, heading);
    if (targets.length === 0) return;
    // Not through some other tunnel: its deep point would take the car away.
    const trails = targets.slice(0, ZEN_LIGHTS.tries).map((target) => ({ target, points: leadTrail({ x, z }, heading, target) }));
    const { target, points } = trails.find((trail) => !this.crossesTunnel(trail.points, trail.target)) ?? trails[0];
    if (!this.hidden) this.visit(target.id);
    for (const point of points) this.place(point);
  }

  private crossesTunnel(points: readonly TrailPoint[], target: Landmark): boolean {
    return points.some(({ x, z }) => {
      const cover = coveringTunnel(this.seed, x, z);
      return cover !== null && cover.tunnel.id !== target.id && Math.abs(cover.along) < cover.halfL / 2;
    });
  }

  /** The landmarks a trail could lead to, the least driving first. */
  private targets(x: number, z: number, heading: number): Landmark[] {
    const costs = new Map<Landmark, number>();
    for (const landmark of landmarksInRadius(this.seed, x, z, ZEN_LIGHTS.searchRadius)) {
      const distance = Math.hypot(landmark.x - x, landmark.z - z);
      if (distance < ZEN_LIGHTS.minDistance || this.visited.includes(landmark.id)) continue;
      const turn = Math.abs(wrapToPi(Math.atan2(landmark.x - x, z - landmark.z) - heading));
      costs.set(landmark, distance + turn * ZEN_LIGHTS.turnCost);
    }
    return [...costs.keys()].sort((a, b) => costs.get(a)! - costs.get(b)!);
  }

  /** Add a light, pushed clear of what stands around it. */
  private place(point: TrailPoint): void {
    if (this.count === maxLights) return;
    let { x, z } = point;
    if (this.hidden) {
      for (const solid of this.hidden.solids) {
        ({ x, z } = deflectPoint(x, z, solid.x, solid.z, solid.radius + ZEN_TRAILS.solidClearance));
      }
    } else if (point.y === undefined) {
      const cx = worldToChunk(x, ZEN.chunkSize);
      const cz = worldToChunk(z, ZEN.chunkSize);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const prop of clearProps(this.seed, cx + dx, cz + dz, SCENERY.layers.length)) {
            ({ x, z } = deflectPoint(x, z, prop.x, prop.z, propSolidRadius(prop) + ZEN_LIGHTS.propClearance));
          }
        }
      }
    }
    const i = this.count++;
    this.x[i] = x;
    this.y[i] = point.y ?? drivableSurfaceY(this.seed, x, z) + ZEN_LIGHTS.height;
    this.z[i] = z;
    this.since[i] = -1;
  }
}
