/**
 * Car light-trail: a glowing ribbon of the car's recent path that lengthens with
 * speed. Reads vehicle state; never mutates it.
 *
 * Bounded by construction: a FIXED ring buffer of `count` points (touch devices
 * use fewer). Each frame the stored points stream backward (+z) at the world
 * scroll speed and a fresh point is emitted at the car; positions + per-vertex
 * fade colours are written into reused buffers — NO per-frame allocation. Drawn
 * additively (brightness = visibility) and low behind the car, so it reads as
 * glow and never paints over incoming obstacles.
 */

import * as THREE from 'three';
import { lerp } from '../utils/math';
import { CAR_VIS, JUICE, UI } from '../utils/constants';

const HALF_WIDTH = CAR_VIS.width * UI.storeTrailWidthMul / 2;
const VERTICES_PER_POINT = 3;
const INDICES_PER_SEGMENT = 12;

export class CarTrail {
  private readonly count: number;
  private readonly band: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private readonly colors: THREE.BufferAttribute;

  // Ring buffer of emitted points (world space). z grows as the world scrolls.
  private readonly px: Float32Array;
  private readonly pz: Float32Array;
  private head = 0;
  private filled = 0;
  private wasMoving = false;
  /** Eased global brightness (0..1), driven by speed. */
  private intensity = 0;

  private readonly cool = new THREE.Color(JUICE.trailColor);

  /** Equip / clear a TRAIL cosmetic colour (PR2). Null restores the default cyan.
   *  Purely visual; never touches the sim. */
  setColor(hex: number | null): void {
    this.cool.setHex(hex ?? JUICE.trailColor);
  }

  constructor(scene: THREE.Scene, isTouch: boolean) {
    this.count = isTouch ? JUICE.trailPointsTouch : JUICE.trailPoints;
    const vertexCount = this.count * VERTICES_PER_POINT;
    this.positions = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.colors = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.px = new Float32Array(this.count);
    this.pz = new Float32Array(this.count);

    const indices: number[] = [];
    for (let row = 0; row < this.count - 1; row++) {
      const a = row * VERTICES_PER_POINT;
      const b = a + VERTICES_PER_POINT;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('color', this.colors);
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.band = new THREE.Mesh(geo, material);
    this.band.frustumCulled = false;
    this.band.visible = false;
    scene.add(this.band);
  }

  /**
   * Emit the car's current position, stream the trail backward by `speed*dt`,
   * and rewrite the geometry newest→oldest with a brightness fade. `normSpeed`
   * (0..1) sets how strongly the trail shows.
   */
  update(lateral: number, speed: number, normSpeed: number, dt: number): void {
    const moving = speed !== 0;
    if (moving && !this.wasMoving) {
      // PLAY AGAIN can restart the car while the old trail is still fading.
      this.filled = 0;
      this.intensity = 0;
    }
    this.wasMoving = moving;
    const target = moving ? lerp(JUICE.trailCruiseOpacity, JUICE.trailMaxOpacity, normSpeed) : 0;
    this.intensity += (target - this.intensity) * Math.min(1, dt * JUICE.trailOpacityRate);

    if (this.intensity <= JUICE.trailMinIntensity) {
      this.filled = 0;
      this.band.visible = false;
      this.band.geometry.setDrawRange(0, 0);
      return;
    }

    if (moving) {
      // Stream existing points backward, then emit a fresh point at the car.
      for (let j = 0; j < this.filled; j++) {
        const src = (this.head - j + this.count) % this.count;
        this.pz[src] += speed * dt;
      }
      this.head = (this.head + 1) % this.count;
      this.px[this.head] = lateral;
      this.pz[this.head] = 0;
      if (this.filled < this.count) this.filled++;
    }

    // Write newest to oldest. The outer vertices keep their initial black so
    // each row fades across its width as well as along the length of the band.
    for (let j = 0; j < this.filled; j++) {
      const src = (this.head - j + this.count) % this.count;
      const left = j * VERTICES_PER_POINT;
      const x = this.px[src];
      const z = this.pz[src];
      this.positions.setXYZ(left, x - HALF_WIDTH, JUICE.trailY, z);
      this.positions.setXYZ(left + 1, x, JUICE.trailY, z);
      this.positions.setXYZ(left + 2, x + HALF_WIDTH, JUICE.trailY, z);
      const fade = (1 - j / this.count) * this.intensity;
      this.colors.setXYZ(left + 1, this.cool.r * fade, this.cool.g * fade, this.cool.b * fade);
    }
    this.band.visible = this.filled > 1;
    this.band.geometry.setDrawRange(0, Math.max(0, this.filled - 1) * INDICES_PER_SEGMENT);
    this.positions.needsUpdate = true;
    this.colors.needsUpdate = true;
  }

  /** Active point count (always ≤ the fixed buffer — for the debug funnel). */
  activeCount(): number {
    return this.filled;
  }

  /** Pool capacity (fixed; never grows). */
  capacity(): number {
    return this.count;
  }
}
