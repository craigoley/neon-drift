/**
 * The shapes of the landmarks (local space, before the landmark's scale; the ground is y = 0 and
 * the player drives along z). Solid parts reach below the ground, because the ground is not flat.
 */

import * as THREE from 'three';
import { ZEN_FORMS, ZEN_LANDMARK } from '../utils/constants';
import { NeonShape, veilGeometry } from './ZenNeon';
import { smoothstep } from './ZenNoise';
import { tunnelBendShape, tunnelDepthFactor } from './ZenLandmarkModel';
import { descentParam, tunnelFloorRGB, tunnelTubeRGB } from './ZenTunnelVisual';

const { bury } = ZEN_FORMS;
const HERE = new THREE.Matrix4();

/** Solids and strips of light along the bowed top of an arch, at depth z. */
function bow(shape: NeonShape, halfWidth: number, height: number, rise: number, z: number, thick: number, deep: number): void {
  const n = ZEN_LANDMARK.archBeamSegments;
  const point = (i: number): [number, number] => [-halfWidth + (2 * halfWidth * i) / n, height + rise * Math.sin((Math.PI * i) / n)];
  const outward = (p: THREE.Vector3): number => (Math.abs(p.x) / halfWidth) * ZEN_FORMS.bowPulses;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = point(i);
    const [bx, by] = point(i + 1);
    const length = Math.hypot(bx - ax, by - ay) + thick * 0.15;
    const roll = Math.atan2(by - ay, bx - ax);
    const x = (ax + bx) / 2;
    const y = (ay + by) / 2;
    shape.box([length, thick, deep], x, y, z, roll);
    const down = thick / 2 + ZEN_FORMS.strip / 2;
    for (const side of [-1, 1]) {
      shape.box([length, ZEN_FORMS.strip, ZEN_FORMS.strip], x + Math.sin(roll) * down, y - Math.cos(roll) * down, z + side * (deep / 2 - ZEN_FORMS.strip), roll, 1, outward);
    }
  }
}

/** The two pylons of an arch, with strips of light climbing their inner edges. */
function pylons(shape: NeonShape, halfWidth: number, height: number, wide: number, deep: number): void {
  const up = (p: THREE.Vector3): number => p.y / ZEN_FORMS.pulseLength;
  for (const side of [-1, 1]) {
    // A square pylon that narrows towards the top.
    const pylon = new THREE.CylinderGeometry(0.72, 1, height + bury, 4, 1).rotateY(Math.PI / 4);
    shape.add(pylon, new THREE.Matrix4().makeScale(wide * Math.SQRT1_2, 1, deep * Math.SQRT1_2).setPosition(side * halfWidth, (height - bury) / 2, 0));
    for (const face of [-1, 1]) {
      const lean = Math.atan2(0.28 * deep * 0.5, height + bury);
      const strip = new THREE.BoxGeometry(ZEN_FORMS.strip * 1.4, height, ZEN_FORMS.strip);
      shape.add(strip, new THREE.Matrix4().makeRotationX(-face * lean).setPosition(side * halfWidth, height / 2, face * deep * 0.44), 1, up);
    }
  }
}

function buildRing(): THREE.BufferGeometry {
  const R = ZEN_LANDMARK.ringRadius;
  const centre = new THREE.Matrix4().makeTranslation(0, R * ZEN_LANDMARK.ringCentreFactor, 0);
  const around = (p: THREE.Vector3): number => (Math.atan2(p.y - R * ZEN_LANDMARK.ringCentreFactor, p.x) / (2 * Math.PI)) * ZEN_FORMS.ringPulses;
  const shape = new NeonShape();
  shape.add(new THREE.TorusGeometry(R, ZEN_FORMS.ringTube, 8, ZEN_LANDMARK.ringSegments), centre);
  for (const side of [-1, 1]) {
    const at = centre.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, side * ZEN_FORMS.ringTube * 0.8));
    shape.add(new THREE.TorusGeometry(R * ZEN_LANDMARK.ringInnerRatio, ZEN_FORMS.strip * 0.7, 5, 2 * ZEN_LANDMARK.ringSegments), at, 1, around);
  }
  // Blocks that hold the ring, like the marks of a dial.
  for (let i = 0; i < ZEN_FORMS.ringBlocks; i++) {
    const a = (i / ZEN_FORMS.ringBlocks) * Math.PI * 2;
    const [x, y] = [Math.cos(a) * (R + ZEN_FORMS.ringTube), Math.sin(a) * (R + ZEN_FORMS.ringTube) + R * ZEN_LANDMARK.ringCentreFactor];
    shape.box(ZEN_FORMS.ringBlock, x, y, 0, a);
    shape.box([ZEN_FORMS.strip, ZEN_FORMS.ringBlock[1] * 0.6, ZEN_FORMS.ringBlock[2] * 1.06], x, y, 0, a, 1, around);
  }
  return shape.build();
}

function buildArch(): THREE.BufferGeometry {
  const { archHeight: H, archHalfWidth: W, archRise: rise } = ZEN_LANDMARK;
  const shape = new NeonShape();
  pylons(shape, W, H, ZEN_FORMS.archPylon[0], ZEN_FORMS.archPylon[1]);
  bow(shape, W, H, rise, 0, ZEN_FORMS.archBeam[0], ZEN_FORMS.archBeam[1]);
  // Light bows that float before and behind it: the way in and out at speed.
  for (let i = 1; i <= ZEN_FORMS.archEchoes; i++) {
    const k = 1 - ZEN_FORMS.archEchoShrink * i;
    for (const side of [-1, 1]) bow(shape, W * k, H, rise * k, side * i * ZEN_FORMS.archEchoGap, ZEN_FORMS.strip, ZEN_FORMS.strip * 3);
  }
  return shape.build();
}

function buildGateway(): THREE.BufferGeometry {
  const { gatewayHeight: H, gatewayHalfWidth: W, gatewayRise: rise, gatewayInnerScale: inner } = ZEN_LANDMARK;
  const shape = new NeonShape();
  pylons(shape, W, H, ZEN_FORMS.gatewayPylon[0], ZEN_FORMS.gatewayPylon[1]);
  bow(shape, W, H, rise, 0, ZEN_FORMS.gatewayBeam[0], ZEN_FORMS.gatewayBeam[1]);
  // A fin on each shoulder and a stone over the middle.
  for (const side of [-1, 1]) {
    shape.box(ZEN_FORMS.gatewayFin, side * (W + ZEN_FORMS.gatewayPylon[0] * 0.3), H + ZEN_FORMS.gatewayFin[1] * 0.3, 0, -side * ZEN_FORMS.gatewayFinLean);
    const up = (p: THREE.Vector3): number => p.y / ZEN_FORMS.pulseLength;
    shape.box([ZEN_FORMS.strip * 1.4, H * inner + bury, ZEN_FORMS.strip * 1.4], side * W * inner, (H * inner - bury) / 2, 0, 0, 1, up);
  }
  const stone = new THREE.OctahedronGeometry(ZEN_FORMS.gatewayStone);
  shape.add(stone, new THREE.Matrix4().makeScale(0.6, 1, 0.6).setPosition(0, H + rise + ZEN_FORMS.gatewayStone * 1.5, 0), 1);
  return shape.build();
}

/** The hill's side as the car drives it (ZenLandmarkSurface), a touch lower. */
function buildVista(): THREE.BufferGeometry {
  const { vistaRadius: R, vistaTopRadius: top, vistaHeight: H, vistaSegments: n } = ZEN_LANDMARK;
  const heightOf = (r: number): number => H * (1 - smoothstep(top, R, r));
  const profile = [new THREE.Vector2(R * 1.08, -bury * 0.5)];
  for (let i = 0; i <= ZEN_FORMS.vistaSteps; i++) {
    const r = R + ((top - R) * i) / ZEN_FORMS.vistaSteps;
    profile.push(new THREE.Vector2(r, heightOf(r) - ZEN_FORMS.vistaSink));
  }
  profile.push(new THREE.Vector2(0, H - ZEN_FORMS.vistaSink));
  const shape = new NeonShape().add(new THREE.LatheGeometry(profile, n), HERE);
  // Rings of light that run up the side to the launch pad.
  for (let i = 0; i <= ZEN_FORMS.vistaRings; i++) {
    const k = i / ZEN_FORMS.vistaRings;
    const r = R * 0.94 + (top - R * 0.94) * k;
    const ring = new THREE.TorusGeometry(r, ZEN_FORMS.strip * 0.5, 4, 2 * n).rotateX(Math.PI / 2);
    shape.add(ring, new THREE.Matrix4().makeTranslation(0, heightOf(r), 0), 0.5 + 0.5 * k, () => k);
  }
  for (const k of ZEN_FORMS.vistaPad) {
    const ring = new THREE.TorusGeometry(top * k, ZEN_FORMS.strip * 0.5, 4, 2 * n).rotateX(Math.PI / 2);
    shape.add(ring, new THREE.Matrix4().makeTranslation(0, H, 0), 1, () => 1 + (1 - k));
  }
  return shape.build();
}

/** The two mouths of a tunnel, and lines of light down its walls to the deep point. */
function buildTunnel(): THREE.BufferGeometry {
  const { tunnelHalfWidth: W, tunnelBeaconHeight: H, tunnelLength } = ZEN_LANDMARK;
  const half = tunnelLength / 2;
  const shape = new NeonShape();
  for (const end of [-1, 1]) {
    const z = end * half;
    for (const side of [-1, 1]) {
      shape.box(ZEN_FORMS.tunnelPost, side * (W + ZEN_FORMS.tunnelPost[0] / 2), H / 2 - bury / 2, z);
      shape.box([ZEN_FORMS.strip * 1.4, H, ZEN_FORMS.tunnelPost[2] * 1.06], side * W, H / 2, z, 0, 1, (p) => -p.y / ZEN_FORMS.pulseLength);
    }
    shape.box([2 * W + 2 * ZEN_FORMS.tunnelPost[0], ZEN_FORMS.tunnelLintel, ZEN_FORMS.tunnelPost[2]], 0, H + ZEN_FORMS.tunnelLintel / 2, z);
    // Chevrons that run down, into the ground.
    const { tunnelBeaconChevrons: count, tunnelBeaconChevronSpan: share, tunnelBeaconChevronDip: dip } = ZEN_LANDMARK;
    const reach = W * share;
    const length = Math.hypot(reach, dip);
    for (let k = 0; k < count; k++) {
      const y = H * (ZEN_LANDMARK.tunnelBeaconChevronStartFrac - k * ZEN_LANDMARK.tunnelBeaconChevronStepFrac);
      for (const side of [-1, 1]) {
        shape.box([length, ZEN_FORMS.tunnelChevron, ZEN_FORMS.tunnelChevron], (side * reach) / 2, y - dip / 2, z, side * Math.atan2(dip, reach), 1, () => k / count);
      }
    }
  }
  const step = tunnelLength / ZEN_FORMS.tunnelLineSteps;
  const along = (z: number): [number, number] => [ZEN_LANDMARK.tunnelBendAmplitude * tunnelBendShape(z / half), -ZEN_LANDMARK.tunnelDepth * tunnelDepthFactor(z / half)];
  for (let i = 0; i < ZEN_FORMS.tunnelLineSteps; i++) {
    const z = -half + (i + 0.5) * step;
    const [ax, ay] = along(z - step / 2);
    const [bx, by] = along(z + step / 2);
    const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.atan2(by - ay, step), Math.atan2(bx - ax, step), 0));
    for (const side of [-1, 1]) {
      const line = new THREE.BoxGeometry(ZEN_FORMS.strip, ZEN_FORMS.strip * 2, step * 1.02);
      const place = turn.clone().setPosition((ax + bx) / 2 + side * W * ZEN_FORMS.tunnelLineOut, (ay + by) / 2 + ZEN_FORMS.tunnelLineHeight * tunnelDepthFactor(z / half), z);
      // The pulses run from both mouths to the middle.
      shape.add(line, place, 0.8, (p) => -Math.abs(p.z) / ZEN_FORMS.tunnelPulseLength);
    }
  }
  return shape.build();
}

/** Shapes in the order of LandmarkType. */
export function landmarkShapes(): THREE.BufferGeometry[] {
  return [buildRing(), buildArch(), buildGateway(), buildVista(), buildTunnel()];
}

/** The surfaces in the openings, in the order of LandmarkType (null = none). */
export function landmarkVeils(): Array<THREE.BufferGeometry | null> {
  const ring = new THREE.Shape().absarc(0, 0, ZEN_LANDMARK.ringRadius * ZEN_LANDMARK.ringInnerRatio, 0, Math.PI * 2, false);
  const { gatewayHeight: H, gatewayHalfWidth, gatewayRise: rise, gatewayInnerScale: inner, tunnelHalfWidth: W, tunnelHeadroom, tunnelDepth } = ZEN_LANDMARK;
  const w = gatewayHalfWidth * inner;
  const gate = new THREE.Shape().moveTo(-w, -bury).lineTo(w, -bury).lineTo(w, H * inner);
  gate.quadraticCurveTo(0, H * inner + 2 * rise * inner, -w, H * inner);
  const deep = new THREE.Shape().absellipse(0, 0, W, tunnelHeadroom, 0, Math.PI, false, 0);
  return [
    veilGeometry(ring).translate(0, ZEN_LANDMARK.ringRadius * ZEN_LANDMARK.ringCentreFactor, 0),
    null,
    veilGeometry(gate),
    null,
    veilGeometry(deep).translate(0, -tunnelDepth, 0),
  ];
}

/** One cross-section of a tube: points from the left foot over the top to the right foot, then the
 *  road back to the left, with the colour of the walls and of the road. */
export interface TubeSection {
  /** Corners, x y z by turns: `sides` + 1 of the arch. */
  arch: number[];
  wall: readonly [number, number, number];
  road: readonly [number, number, number];
  /** Its place in the row of lines, if not its number: a section between two lines draws none. */
  line?: number;
}

/** The skin of a tube through `sections`, for TubeMaterial. `middle` is the section of the deep
 *  point, which the bands of light run to. */
export function tubeGeometry(sections: readonly TubeSection[], middle: number): THREE.BufferGeometry {
  const position: number[] = [];
  const color: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const [s, { arch, wall, road, line = s }] of sections.entries()) {
    const sides = arch.length / 3 - 1;
    const row = sides + 4;
    const vertex = (i: number, across: number, rgb: readonly [number, number, number]): void => {
      position.push(arch[3 * i], arch[3 * i + 1], arch[3 * i + 2]);
      color.push(...rgb);
      uv.push(across, line - middle);
    };
    for (let i = 0; i <= sides; i++) vertex(i, i, wall);
    // The road has its own corners, so that its colour stops at the wall, and a middle, so that it
    // stays under the car where the tube is steep and turns.
    vertex(sides, -ZEN_FORMS.roadPanels, road);
    position.push((arch[0] + arch[3 * sides]) / 2, (arch[1] + arch[3 * sides + 1]) / 2, (arch[2] + arch[3 * sides + 2]) / 2);
    color.push(...road);
    uv.push(-ZEN_FORMS.roadPanels / 2, line - middle);
    vertex(0, 0, road);
    if (s === 0) continue;
    for (let i = 0; i < row - 1; i++) {
      if (i === sides) continue;
      const a = (s - 1) * row + i;
      const b = s * row + i;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** The walls and the road of a tunnel, a touch outside its lines. */
export function tunnelSkin(): THREE.BufferGeometry {
  const { tunnelHalfWidth: W, tunnelHeadroom, tunnelArcSegments: sides } = ZEN_LANDMARK;
  const half = ZEN_LANDMARK.tunnelLength / 2;
  const n = ZEN_FORMS.tunnelLineSteps;
  const sections: TubeSection[] = [];
  for (let s = 0; s <= n; s++) {
    const t = (2 * s) / n - 1;
    const deep = tunnelDepthFactor(t);
    const centre = ZEN_LANDMARK.tunnelBendAmplitude * tunnelBendShape(t);
    const arch: number[] = [];
    for (let i = 0; i <= sides; i++) {
      const a = (Math.PI * i) / sides;
      arch.push(centre - Math.cos(a) * (W + ZEN_FORMS.skinOut), -ZEN_LANDMARK.tunnelDepth * deep + Math.sin(a) * (tunnelHeadroom * deep + ZEN_FORMS.skinOut) - ZEN_FORMS.vistaSink, t * half);
    }
    const p = descentParam(t);
    sections.push({ arch, wall: tunnelTubeRGB(p), road: tunnelFloorRGB(p) });
  }
  return tubeGeometry(sections, n / 2);
}
