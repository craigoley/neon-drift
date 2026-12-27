/**
 * THE VOID, behind a gateway: a crystal heart floats over the plain, straight ahead of where the car
 * arrives, with rings of light turning around it. The car can drive under it. Splinters of the same
 * crystal hang in the air everywhere, and specks of light rise. Built once, shown only while the car
 * is there. Nothing here is solid.
 */

import * as THREE from 'three';
import { ZEN_MOTES, ZEN_VOID } from '../utils/constants';
import { lerp } from '../utils/math';
import { hashNoise } from '../utils/rng';
import { heightAt } from './ZenHeight';
import type { Landmark } from './ZenLandmarkModel';
import { beamGeometry, BeamMaterial, neonTime, NeonMaterial, NeonShape } from './ZenNeon';
import { ZenMotes } from './ZenMotes';
import { smoothstep } from './ZenNoise';

const HERE = new THREE.Matrix4();

/** Where the heart floats: straight ahead of the arrival, over the ground there. */
export function voidHeart(seed: number, portal: Landmark): { x: number; y: number; z: number } {
  const x = portal.x + Math.sin(portal.rotationY) * ZEN_VOID.heartDistance;
  const z = portal.z + Math.cos(portal.rotationY) * ZEN_VOID.heartDistance;
  return { x, y: heightAt(seed, x, z), z };
}

/** The remainder of `a` in [0, size). */
const wrap = (a: number, size: number): number => ((a % size) + size) % size;

export class ZenVoid {
  private readonly group = new THREE.Group();
  /** The heart and what turns around it, at their place in the world. */
  private readonly place = new THREE.Group();
  private readonly heart: THREE.Mesh<THREE.BufferGeometry, NeonMaterial>;
  private readonly rings: THREE.Mesh<THREE.BufferGeometry, NeonMaterial>[] = [];
  private readonly beam = new THREE.Mesh(beamGeometry(), new BeamMaterial(ZEN_VOID.ringColor));
  private readonly shards: THREE.InstancedMesh<THREE.BufferGeometry, NeonMaterial>;
  private readonly motes = new ZenMotes(ZEN_MOTES.voidColor);
  private readonly dummy = new THREE.Object3D();
  private readonly seed: number;

  constructor(scene: THREE.Scene, seed: number, portal: Landmark) {
    const V = ZEN_VOID;
    this.seed = seed;
    const { x, y, z } = voidHeart(seed, portal);
    this.place.position.set(x, y, z);

    const crystal = new NeonShape().crystal(new THREE.Vector3(), V.heartRadius, V.heartHeight, V.heartSides, 0, V.heartWaist, 1);
    this.heart = new THREE.Mesh(pointed(crystal.build(), V.heartHeight * V.heartWaist), new NeonMaterial(V.heartColor, V.heartGem));
    this.place.add(this.heart);

    for (const [radius] of V.rings) {
      const flow = (p: THREE.Vector3): number => (Math.atan2(p.z, p.x) / (2 * Math.PI)) * V.ringPulses;
      const ring = new NeonShape().add(new THREE.TorusGeometry(radius, V.ringTube, 4, V.ringSegments).rotateX(Math.PI / 2), HERE, 0.9, flow);
      this.rings.push(new THREE.Mesh(ring.build(), new NeonMaterial(V.ringColor)));
    }
    const pad = new NeonShape();
    for (const radius of V.padRadii) {
      pad.add(new THREE.TorusGeometry(radius, V.ringTube, 4, V.ringSegments).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, V.ringTube, 0), 0.7, () => -radius / V.padRadii[0] / 2);
    }
    this.beam.position.y = V.heartFloat + V.heartHeight;
    this.place.add(this.beam, ...this.rings, new THREE.Mesh(pad.build(), new NeonMaterial(V.padColor)));

    const shard = new NeonShape().crystal(new THREE.Vector3(), V.shardMax * V.shardGirth, V.shardMax, V.shardSides, 0, V.shardWaist, 0.8);
    this.shards = new THREE.InstancedMesh(shard.build(), new NeonMaterial(V.shardColor, V.shardGem), V.shards);
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.group.add(this.place, this.shards, this.motes.points);
    this.group.traverse((part) => (part.frustumCulled = false));
    this.group.visible = false;
    scene.add(this.group);
  }

  setActive(active: boolean): void {
    this.group.visible = active;
  }

  /** `lit`: how brightly the heart shines, 0 to 1. */
  update(x: number, y: number, z: number, lit = 0): void {
    if (!this.group.visible) return;
    const V = ZEN_VOID;
    const time = neonTime.value;
    this.heart.position.y = V.heartFloat + V.heartBob * (1 + Math.sin(time * V.heartBobSpeed));
    this.heart.rotation.y = time * V.heartSpin;
    this.heart.material.lit = lit;
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      ring.material.lit = lit;
      ring.position.y = V.heartFloat + V.heartHeight * V.heartWaist;
      ring.rotation.set(V.rings[i][1], time * V.rings[i][2], 0, 'YXZ');
    }
    this.beam.material.lit = lit;
    this.beam.visible = lit > 0;
    this.motes.update(x, y, z);
    this.placeShards(x, y, z);
  }

  private random(i: number, k: number): number {
    return (hashNoise(this.seed, 8 * i + k) + 1) / 2;
  }

  /** The splinters repeat in a square around the car: one that is left behind comes back ahead. */
  private placeShards(x: number, y: number, z: number): void {
    const V = ZEN_VOID;
    const { dummy } = this;
    this.shards.position.set(x, y, z);
    for (let i = 0; i < V.shards; i++) {
      const dx = wrap(this.random(i, 0) * V.shardField - x, V.shardField) - V.shardField / 2;
      const dz = wrap(this.random(i, 1) * V.shardField - z, V.shardField) - V.shardField / 2;
      const toEdge = 1 - (2 * Math.max(Math.abs(dx), Math.abs(dz))) / V.shardField;
      const size = lerp(V.shardMin / V.shardMax, 1, this.random(i, 2) ** 2);
      dummy.position.set(dx, V.shardLow + (V.shardHigh - V.shardLow) * this.random(i, 3), dz);
      dummy.rotation.set(this.random(i, 4) * 6, this.random(i, 5) * 6 + neonTime.value * V.shardSpin * (this.random(i, 6) - 0.5), 0);
      dummy.scale.setScalar(size * smoothstep(0, V.shardEdge, toEdge) + 1e-4);
      dummy.updateMatrix();
      this.shards.setMatrixAt(i, dummy.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.motes.dispose();
    for (const mesh of [...(this.place.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]), this.shards]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.shards.dispose();
  }
}

/** Draw the flat foot of a crystal in to a point as well: a heart has two points. */
function pointed(g: THREE.BufferGeometry, waist: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const share = Math.min(1, Math.max(0, p.getY(i) / waist));
    p.setXYZ(i, p.getX(i) * share, p.getY(i), p.getZ(i) * share);
  }
  return g;
}
