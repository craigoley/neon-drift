/**
 * ZEN SKY-SLIDE MESH: the glass tube the car rides down from a vista, swept in WORLD space along the
 * pure ZenSlidePath. The world shows through the glass; its lines and the bands of light that run
 * ahead of the car change colour from the launch to the landing. The arch always opens to WORLD-UP
 * (no roll): the car and the camera bank within it, so a fast twist reads cleanly. Built once on
 * launch, disposed on landing.
 */

import * as THREE from 'three';
import { ZEN_SLIDE } from '../utils/constants';
import { mixHex } from '../utils/math';
import { tubeGeometry, type TubeSection } from './ZenLandmarkForms';
import { TubeMaterial } from './ZenNeon';
import type { ZenSlidePath } from './ZenSlidePath';

export type SlideMesh = THREE.Mesh<THREE.BufferGeometry, TubeMaterial>;

/** The colour of the glass at `u` (0 at the launch, 1 at the landing). */
export function slideColor(u: number): number {
  const { tubeColors: colors } = ZEN_SLIDE;
  const at = u * (colors.length - 1);
  const i = Math.min(Math.floor(at), colors.length - 2);
  return mixHex(colors[i], colors[i + 1], at - i);
}

export function buildSlideMesh(path: ZenSlidePath): SlideMesh {
  const { tubeHalfWidth: half, tubeHeadroom: head, arcSegments: sides, floorBrightness } = ZEN_SLIDE;
  const rings = Math.max(2, Math.ceil(path.length / ZEN_SLIDE.ringSpacing));
  const start = { ...path.pointAt(0) };
  const floor = new THREE.Color(ZEN_SLIDE.floorColor).multiplyScalar(floorBrightness);
  const wall = new THREE.Color();
  const sections: TubeSection[] = [];
  // The climb is almost upright and turns: more sections there keep the road under the car.
  const climb = Math.ceil(rings * ZEN_SLIDE.ascentFrac);
  for (let line = 0; line <= rings; line += line < climb ? 1 / ZEN_SLIDE.climbSections : 1) {
    const u = line / rings;
    const { x, y, z } = path.pointAt(u);
    const t = path.tangentAt(u);
    // "Side" = the horizontal perpendicular of the path; "up" = the world's.
    const flat = Math.hypot(t.x, t.z) || 1;
    const arch: number[] = [];
    for (let i = 0; i <= sides; i++) {
      const a = (Math.PI * i) / sides;
      const off = -Math.cos(a) * half;
      arch.push(x - start.x + (t.z / flat) * off, y - start.y + Math.sin(a) * head, z - start.z - (t.x / flat) * off);
    }
    wall.setHex(slideColor(u));
    sections.push({ arch, wall: [wall.r, wall.g, wall.b], road: [floor.r, floor.g, floor.b], line });
  }
  const mesh = new THREE.Mesh(tubeGeometry(sections, rings), new TubeMaterial(1));
  // Far from the middle of the world, positions relative to the start stay exact.
  mesh.position.set(start.x, start.y, start.z);
  mesh.frustumCulled = false;
  return mesh;
}

export function disposeSlideMesh(mesh: SlideMesh): void {
  mesh.geometry.dispose();
  mesh.material.dispose();
}
