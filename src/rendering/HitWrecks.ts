import * as THREE from 'three';
import type { GameState } from '../game/GameState';
import { gateBlocks, isCollision } from '../game/Scoring';
import { GATE, HIT_WRECK, OBSTACLE_DEFS, ObstacleKind, ROAD, TRAFFIC, TRAFFIC_VIS } from '../utils/constants';
import { CrashShards } from './CrashShards';
import type { DrawnGame } from './DrawnGame';

type WallSide = -1 | 0 | 1; // 0 for an obstacle with no gate walls.

export class HitWrecks {
  private readonly shards: CrashShards;
  private readonly broken = Array.from({ length: TRAFFIC.poolSize }, () => ({ id: -1, side: 0 as WallSide }));
  private readonly box = { width: 0, height: 0, length: 0, z: 0 };
  private readonly colors = [new THREE.Color(), new THREE.Color()];
  private vehicle: GameState['vehicle'] | null = null;
  private hitDistance = 0;
  private invuln = 0;
  private readonly newHitsOnly: boolean;

  /**
   * `newHitsOnly` is for a car whose game decides its hits (the rival). Its protection grants the
   * hit, and what it then passes while protected is not a hit, so only the step that grants it
   * throws pieces. The player's car keeps showing what its shield or protection drives through.
   */
  constructor(scene: THREE.Scene, newHitsOnly = false) {
    this.newHitsOnly = newHitsOnly;
    this.shards = new CrashShards(scene);
  }

  note(game: GameState, lessMotion: boolean): void {
    const { vehicle, distance, traffic } = game;
    if (this.vehicle !== vehicle) {
      this.vehicle = vehicle;
      for (const wreck of this.broken) wreck.id = -1;
      this.shards.clear();
      this.invuln = 0;
    }

    const { invulnTimer } = game.powerups.effects;
    const granted = invulnTimer > this.invuln;
    this.invuln = invulnTimer;
    const protectedFromHits = invulnTimer > 0;
    for (let i = 0; i < traffic.pool.length; i++) {
      const obstacle = traffic.pool[i];
      if (!obstacle.active || obstacle.kind === ObstacleKind.Ramp) continue;

      const wreck = this.broken[i];
      const alreadyBroken = wreck.id === obstacle.id;
      // During protection check intact obstacles, and after it check wrecks.
      if (alreadyBroken === protectedFromHits) continue;
      if (this.newHitsOnly && !alreadyBroken && !granted) continue;
      const gate = obstacle.kind === ObstacleKind.Gate;
      const touches = gate
        ? gateBlocks(vehicle.lateral, distance, obstacle)
        : isCollision(vehicle.lateral, distance, obstacle);
      if (!touches) continue;
      if (alreadyBroken) {
        // The car can take a hit here again once protection runs out.
        wreck.id = -1;
        continue;
      }

      wreck.id = obstacle.id;
      let x = obstacle.lateral;
      this.box.z = distance - obstacle.distance;
      if (gate) {
        const side = vehicle.lateral < x ? -1 : 1;
        const roadEdge = x - obstacle.laneOffset + side * ROAD.halfWidth;
        const openingEdge = x + side * obstacle.openingHalfWidth;
        wreck.side = side;
        x = (roadEdge + openingEdge) / 2;
        this.box.width = side * (roadEdge - openingEdge);
        this.box.height = TRAFFIC_VIS.gateHeight;
        this.box.length = 2 * GATE.halfLength;
      } else {
        wreck.side = 0;
        this.box.width = 2 * TRAFFIC.halfWidth;
        this.box.height = TRAFFIC_VIS.meshHeight;
        this.box.length = 2 * TRAFFIC.halfLength;
      }
      this.colors[0].setHex(OBSTACLE_DEFS[obstacle.kind].color);
      this.colors[1].copy(this.colors[0]).multiplyScalar(TRAFFIC_VIS.bodyShade);
      this.shards.burst(x, this.colors, lessMotion, this.box);
      this.hitDistance = distance;
    }
  }

  apply(drawn: DrawnGame): void {
    const { pool } = drawn.traffic;
    for (let i = 0; i < pool.length; i++) {
      const obstacle = pool[i];
      const { id, side } = this.broken[i];
      if (!obstacle.active || obstacle.id !== id) continue;

      if (side === 0) {
        obstacle.active = false;
      } else {
        // Extend only the struck side of the opening to the road edge.
        const halfWall = (ROAD.halfWidth - obstacle.openingHalfWidth - side * obstacle.laneOffset) / 2;
        obstacle.openingHalfWidth += halfWall;
        obstacle.laneOffset += side * halfWall;
        obstacle.lateral += side * halfWall;
      }
    }
  }

  /** Drop the pieces at once. */
  clear(): void {
    this.shards.clear();
  }

  /**
   * `distance` is the hit car's; `viewDistance` is the car the camera follows. They differ for the
   * rival, whose pieces lie at its place on the road and come closer as the view drives up.
   */
  update(dt: number, distance: number, viewDistance: number = distance): void {
    // The pieces ignore the haze, so far away they would be dots in it.
    if (Math.abs(distance - viewDistance) > HIT_WRECK.rivalRange) {
      this.shards.clear();
      return;
    }
    if (dt === 0) return;
    this.shards.setDrift((distance - this.hitDistance) * (1 - HIT_WRECK.keepSpeed) + viewDistance - distance);
    this.shards.update(dt);
  }
}
