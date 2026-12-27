/**
 * The materials that Zen's special places are made of, and the builder of their shapes.
 *  - NeonMaterial: dark solid parts whose edges catch the colour of the place, and strips of light
 *    with pulses running along them.
 *  - VeilMaterial: the shimmering surface in an opening that leads somewhere else.
 *  - BeamMaterial: a column of light over a place.
 *  - TubeMaterial: the inside of a tunnel or a slide.
 */

import * as THREE from 'three';
import { ZEN_NEON } from '../utils/constants';
import { NEON_LINE } from '../rendering/glsl';

/** Seconds, shared by every material here. Stands still when the player asked for less motion. */
const time = { value: 0 };
const lessMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)');

export function advanceNeon(dt: number): void {
  if (!(lessMotion && lessMotion.matches)) time.value += dt;
}

const NEON_VERTEX = /* glsl */ `
  attribute float glow;
  attribute float flow;
  varying float vGlow;
  varying float vFlow;
  varying float vHeight;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vGlow = glow;
    vFlow = flow;
    vHeight = position.y;
    vNormal = normalMatrix * normal;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    vView = -seen.xyz;
    gl_Position = projectionMatrix * seen;
  }
`;

const NEON_FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform vec3 body;
  uniform float opacity;
  uniform float lit;
  uniform float time;
  varying float vGlow;
  varying float vFlow;
  varying float vHeight;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 color;
    float seen = opacity;
    if (vGlow > 0.001) {
      float pulse = pow(0.5 + 0.5 * cos(6.2832 * (vFlow - time * ${ZEN_NEON.pulseSpeed.toFixed(2)})), 6.0);
      color = tint * vGlow * (0.5 + 0.7 * lit + pulse) + vec3(0.25 * pulse * (1.0 + lit));
    } else {
      float edge = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.0);
      float seam = 1.0 - smoothstep(0.0, 0.05, abs(fract(vHeight / ${ZEN_NEON.seamSpacing.toFixed(1)}) - 0.5));
      color = body + tint * (0.02 + 0.22 * edge + 0.1 * seam) * (1.0 + 1.5 * lit);
      // The ground is only lines: a solid part fades out below it.
      seen *= smoothstep(-${ZEN_NEON.groundFade.toFixed(1)}, 0.0, vHeight);
    }
    gl_FragColor = vec4(color, seen);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const VEIL_VERTEX = /* glsl */ `
  varying vec2 vAt;
  void main() {
    vAt = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VEIL_FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform vec3 deep;
  uniform float opacity;
  uniform float lit;
  uniform float time;
  varying vec2 vAt; // -1..1 across the opening
  void main() {
    float r = length(vAt);
    float angle = atan(vAt.y, vAt.x);
    // Arms wind inwards; whole multiples of the angle, so that they close on themselves.
    float arms = 0.5 + 0.5 * sin(angle * 3.0 + 9.0 * r + time * 0.9 + 1.2 * sin(angle * 2.0 - time * 0.4));
    float ripple = 0.5 + 0.5 * sin(24.0 * r + time * 2.2);
    float edge = smoothstep(0.55, 1.0, r);
    vec3 color = mix(deep, tint, arms) * (0.10 + 0.22 * arms * r + 0.05 * ripple + 0.45 * edge * edge);
    gl_FragColor = vec4(color * (1.0 + 1.2 * lit) * opacity, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BEAM_VERTEX = /* glsl */ `
  varying float vUp;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vUp = uv.y;
    vNormal = normalMatrix * normal;
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    vView = -seen.xyz;
    gl_Position = projectionMatrix * seen;
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform float opacity;
  uniform float lit;
  varying float vUp;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    // Brightest in the middle, nothing at the edge: a beam, not a pipe.
    float core = pow(abs(dot(normalize(vNormal), normalize(vView))), 4.0);
    float fade = (1.0 - vUp) * (1.0 - vUp);
    gl_FragColor = vec4(tint * core * fade * (${ZEN_NEON.beam.toFixed(2)} + ${ZEN_NEON.beamLit.toFixed(2)} * lit) * opacity, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const TUBE_VERTEX = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vColor;
  void main() {
    vAt = uv;
    vColor = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TUBE_FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform vec3 body;
  uniform float opacity;
  uniform float lit;
  uniform float time;
  varying vec2 vAt; // panels across (the road is below 0), panels along (0 at the deep point)
  varying vec3 vColor;
  ${NEON_LINE}
  float lines(float at, float pixel) {
    return neonLine(abs(fract(at + 0.5) - 0.5), 0.012, pixel) * (1.0 - smoothstep(0.08, 0.5, pixel));
  }
  void main() {
    vec2 pixel = fwidth(vAt);
    float line = max(lines(vAt.x, pixel.x), lines(vAt.y, pixel.y));
    // Bands of light run from the mouths to the deep point; every panel catches them its own way.
    float panel = fract(sin(dot(floor(vAt), vec2(12.9898, 78.233))) * 43758.5453);
    float band = pow(0.5 + 0.5 * cos(6.2832 * (abs(vAt.y) / 14.0 + time * 0.35)), 10.0);
    vec3 color = body + vColor * tint * (0.012 + 0.03 * panel * panel + 0.35 * line + band * (vAt.x < 0.0 ? 0.03 : 0.05 + 0.4 * panel * panel)) * (1.0 + 0.8 * lit);
    gl_FragColor = vec4(color, opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** What they have in common: a colour, an opacity, and how much the place is lit (0..1). */
abstract class PlaceMaterial extends THREE.ShaderMaterial {
  readonly color: THREE.Color;

  constructor(color: number, parameters: THREE.ShaderMaterialParameters, uniforms: Record<string, THREE.IUniform>) {
    const tint = new THREE.Color(color);
    super({ ...parameters, transparent: true, uniforms: { ...uniforms, tint: { value: tint }, opacity: { value: 1 }, lit: { value: 0 }, time } });
    this.color = tint;
  }

  set lit(value: number) {
    this.uniforms.lit.value = value;
  }

  override onBeforeRender(): void {
    this.uniforms.opacity.value = this.opacity;
  }
}

export class NeonMaterial extends PlaceMaterial {
  constructor(color: number) {
    super(color, { vertexShader: NEON_VERTEX, fragmentShader: NEON_FRAGMENT }, { body: { value: new THREE.Color(ZEN_NEON.body) } });
  }
}

export class VeilMaterial extends PlaceMaterial {
  constructor(color: number, deep: number) {
    super(
      color,
      { vertexShader: VEIL_VERTEX, fragmentShader: VEIL_FRAGMENT, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide },
      { deep: { value: new THREE.Color(deep) } },
    );
  }
}

/** A column of light, on an open cylinder. */
export class BeamMaterial extends PlaceMaterial {
  constructor(color: number) {
    super(color, { vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }, {});
  }
}

/** The inside of a tube: dark panels, each vertex with its own colour. */
export class TubeMaterial extends PlaceMaterial {
  constructor() {
    super(0xffffff, { vertexShader: TUBE_VERTEX, fragmentShader: TUBE_FRAGMENT, vertexColors: true, side: THREE.DoubleSide }, { body: { value: new THREE.Color(ZEN_NEON.body) } });
  }
}

/** Collects simple solids into one geometry for NeonMaterial. */
export class NeonShape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly glow: number[] = [];
  private readonly flow: number[] = [];
  private readonly at = new THREE.Vector3();

  /** Add a solid: dark when `glow` is 0, else a light that bright. `flow` gives the place of a
   *  point along the strip: pulses run towards larger values, one per whole number. */
  add(solid: THREE.BufferGeometry, place: THREE.Matrix4, glow = 0, flow: (p: THREE.Vector3) => number = () => 0): this {
    const g = (solid.index ? solid.toNonIndexed() : solid).applyMatrix4(place);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      this.at.fromBufferAttribute(p, i);
      this.position.push(this.at.x, this.at.y, this.at.z);
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.glow.push(glow);
      this.flow.push(flow(this.at));
    }
    solid.dispose();
    g.dispose();
    return this;
  }

  /** A box centred on (x, y, z), turned by `roll` in the plane of the opening. */
  box(size: readonly [number, number, number], x: number, y: number, z: number, roll = 0, glow = 0, flow?: (p: THREE.Vector3) => number): this {
    return this.add(new THREE.BoxGeometry(...size), new THREE.Matrix4().makeRotationZ(roll).setPosition(x, y, z), glow, flow);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setAttribute('flow', new THREE.Float32BufferAttribute(this.flow, 1));
    return g;
  }
}

/** A flat outline as a surface for VeilMaterial, facing along z. */
export function veilGeometry(outline: THREE.Shape): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(outline, ZEN_NEON.veilSegments);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    uv.setXY(i, (2 * (p.getX(i) - min.x)) / (max.x - min.x) - 1, (2 * (p.getY(i) - min.y)) / (max.y - min.y) - 1);
  }
  return g;
}

