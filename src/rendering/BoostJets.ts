/**
 * Two jets of light behind the car while a boost lasts. Reads the boost timer;
 * never mutates state. One mesh holds two open cones side by side, built once:
 * each starts at the tail of the car with BOOST_JETS.radius and runs back (+z)
 * to a thin tip. The brightness lives in the vertex colours — full at the start,
 * 0 at the tip — and the material adds it to the picture, so the jets never
 * paint over anything. Nothing is allocated per frame.
 */

import * as THREE from 'three';
import { clamp } from '../utils/math';
import { BASE_CAR_SHAPE, BOOST_JETS, CAR_VIS, type CarShape } from '../utils/constants';

const SIDES = 8;
/** Radius of the tip as a share of the radius at the start. */
const TIP_SHARE = 0.1;
/** Vertices of one jet: a ring at the start and a ring at the tip. */
const RING = SIDES;
const VERTICES_PER_JET = RING * 2;

export class BoostJets {
  readonly group = new THREE.Group();

  private readonly mesh: THREE.Mesh;
  private readonly positions: THREE.BufferAttribute;
  private readonly material: THREE.MeshBasicMaterial;

  constructor() {
    this.positions = new THREE.BufferAttribute(new Float32Array(2 * VERTICES_PER_JET * 3), 3);
    const colors = new Float32Array(2 * VERTICES_PER_JET * 3);
    const indices: number[] = [];
    for (let jet = 0; jet < 2; jet++) {
      const first = jet * VERTICES_PER_JET;
      for (let side = 0; side < SIDES; side++) {
        const next = (side + 1) % SIDES;
        const a = first + side;
        const b = first + next;
        indices.push(a, b, a + RING, b, b + RING, a + RING);
        // Full light at the start, none at the tip.
        colors.fill(1, (first + side) * 3, (first + side) * 3 + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);

    this.material = new THREE.MeshBasicMaterial({
      color: BOOST_JETS.color,
      opacity: BOOST_JETS.opacity,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.group.visible = false;
    this.fit(BASE_CAR_SHAPE);
  }

  /** Put the start of the jets at the tail of a car of this shape and spread them with its width. */
  fit(shape: CarShape): void {
    const spread = (CAR_VIS.width * shape.widthMul / 2) * BOOST_JETS.spread;
    for (let jet = 0; jet < 2; jet++) {
      const x = jet === 0 ? -spread : spread;
      for (let ring = 0; ring < 2; ring++) {
        const radius = ring === 0 ? BOOST_JETS.radius : BOOST_JETS.radius * TIP_SHARE;
        const z = ring === 0 ? 0 : BOOST_JETS.length;
        for (let side = 0; side < SIDES; side++) {
          const angle = (side / SIDES) * Math.PI * 2;
          this.positions.setXYZ(
            jet * VERTICES_PER_JET + ring * RING + side,
            x + Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            z,
          );
        }
      }
    }
    this.positions.needsUpdate = true;
    this.mesh.position.set(0, BOOST_JETS.y, CAR_VIS.length * shape.lengthMul / 2);
  }

  /** Show the jets while the boost lasts, draw them in over its last moment, and follow the chassis. */
  sync(boostTimer: number, chassis: THREE.Object3D): void {
    const length = clamp(boostTimer / BOOST_JETS.fadeSeconds, 0, 1);
    this.group.visible = boostTimer > 0;
    this.mesh.scale.z = length;
    this.group.position.copy(chassis.position);
    this.group.rotation.copy(chassis.rotation);
  }

  /** Fade the jets with a see-through car. */
  setOpacity(share: number): void {
    this.material.opacity = BOOST_JETS.opacity * share;
  }
}
