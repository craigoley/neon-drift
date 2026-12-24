/**
 * Renders the road as ONE continuous ribbon: a dark banded surface, glowing edge
 * lines and centre dashes, all drawn by a single small shader in one draw call.
 *
 * The ribbon follows `roadCenterAt`, the same smooth centre the drivable corridor
 * uses, so what the player sees is exactly where they can drive. (It used to be a
 * pool of straight tiles, one per segment, whose edges broke at every joint.)
 *
 * The vertex buffer is allocated once. Rows sit at fixed distances along the run, so
 * most frames only slide the mesh; the rows are rewritten in place when the car passes
 * one. Reads game state; never mutates it.
 */

import * as THREE from 'three';
import { roadCenterAt } from '../game/Road';
import { ROAD, ROAD_VIS } from '../utils/constants';

/** Rows of the ribbon: the whole visible road, plus one row so it always covers the ends. */
export const ROAD_ROWS =
  ((ROAD.segmentsAhead + ROAD.segmentsBehind) * ROAD.segmentLength) / ROAD_VIS.rowSpacing + 2;

/** Rows kept behind the car. */
const ROWS_BEHIND = (ROAD.segmentsBehind * ROAD.segmentLength) / ROAD_VIS.rowSpacing;

/** Half-width of the ribbon: the drivable road plus the glow that spills past its edge. */
const RIBBON_HALF_WIDTH = ROAD.halfWidth + ROAD_VIS.glowOutside;

const VERTEX = /* glsl */ `
  attribute vec2 roadCoord;
  varying vec2 vRoad;
  #include <fog_pars_vertex>
  void main() {
    vRoad = roadCoord;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

// Lines never get thinner than about a pixel: they fade instead, so the far road does
// not shimmer. `fwidth` gives the size of a pixel in road units.
const FRAGMENT = /* glsl */ `
  uniform vec3 surface;
  uniform vec3 band;
  uniform float bandStrength;
  uniform float bandFade;
  uniform vec3 neon;
  uniform float phase;
  uniform float halfWidth;
  uniform float edgeHalfWidth;
  uniform float stripeHalfWidth;
  uniform float stripeLength;
  uniform float period;
  uniform float glowInside;
  uniform float glowOutside;
  uniform float glowStrength;
  varying vec2 vRoad;
  #include <fog_pars_fragment>

  float line(float offset, float halfW, float pixel) {
    float w = max(halfW, pixel * 0.5);
    return (1.0 - smoothstep(w - pixel * 0.5, w + pixel * 0.5, abs(offset))) * sqrt(halfW / w);
  }

  // 1 where |offset| < halfLen, repeating every period; fades to its average far away.
  // Each end ramps over 'fade' (never less than a pixel).
  float dash(float along, float halfLen, float fade, float pixel) {
    float offset = abs(mod(along, period) - period * 0.5);
    float ramp = max(fade, pixel) * 0.5;
    float on = 1.0 - smoothstep(halfLen - ramp, halfLen + ramp, offset);
    return mix(on, 2.0 * halfLen / period, smoothstep(0.25, 1.0, pixel / period));
  }

  void main() {
    float pixelX = fwidth(vRoad.x);
    float pixelY = fwidth(vRoad.y);
    float along = vRoad.y + phase;
    float fromEdge = abs(vRoad.x) - halfWidth;

    vec3 color = mix(surface, band, bandStrength * dash(along, period * 0.25, bandFade, pixelY));
    float inside = 1.0 - smoothstep(0.0, max(pixelX, edgeHalfWidth), fromEdge);

    float reach = fromEdge < 0.0 ? glowInside : glowOutside;
    float glow = max(0.0, 1.0 - abs(fromEdge) / reach);
    glow *= glow * glowStrength;

    float edge = line(fromEdge, edgeHalfWidth, pixelX);
    float stripe = line(vRoad.x, stripeHalfWidth, pixelX) * dash(along, stripeLength * 0.5, 0.0, pixelY);
    float lit = max(max(edge, stripe), glow);

    gl_FragColor = vec4(mix(color, neon, lit), max(inside, lit));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class RoadRenderer {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly positions: THREE.BufferAttribute;
  /** The row and seed the vertices were last written for. */
  private builtRow = NaN;
  private builtSeed = NaN;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(ROAD_ROWS * 2 * 3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);

    const coords = new Float32Array(ROAD_ROWS * 2 * 2);
    const index: number[] = [];
    for (let row = 0; row < ROAD_ROWS; row++) {
      const along = (row - ROWS_BEHIND) * ROAD_VIS.rowSpacing;
      coords.set([-RIBBON_HALF_WIDTH, along, RIBBON_HALF_WIDTH, along], row * 4);
      if (row + 1 < ROAD_ROWS) {
        const a = row * 2; // near left; +1 near right; +2 far left; +3 far right
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    geometry.setAttribute('roadCoord', new THREE.BufferAttribute(coords, 2));
    geometry.setIndex(index);

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        surface: { value: new THREE.Color(ROAD_VIS.surfaceColor) },
        band: { value: new THREE.Color(ROAD_VIS.bandColor) },
        bandStrength: { value: 1 },
        bandFade: { value: ROAD_VIS.bandFade },
        // Edges and dashes share the road's magenta rather than cyan: cyan is reserved
        // for the player car, so the three element classes read at a glance: you
        // (cyan) / road (magenta) / threat (accent orange).
        neon: { value: new THREE.Color(ROAD_VIS.lineColor) },
        phase: { value: 0 },
        halfWidth: { value: ROAD.halfWidth },
        edgeHalfWidth: { value: ROAD_VIS.edgeHalfWidth },
        stripeHalfWidth: { value: ROAD_VIS.stripeHalfWidth },
        stripeLength: { value: ROAD_VIS.stripeLength },
        period: { value: ROAD_VIS.stripePeriod },
        glowInside: { value: ROAD_VIS.glowInside },
        glowOutside: { value: ROAD_VIS.glowOutside },
        glowStrength: { value: ROAD_VIS.glowStrength },
      },
      transparent: true,
      fog: true,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false; // always around the camera
    this.mesh.renderOrder = -1; // before the grid, which its depth then hides
    scene.add(this.mesh);
  }

  /** The asphalt's streaming bands: off (one even surface) for players who ask for less motion. */
  setBands(on: boolean): void {
    this.mesh.material.uniforms.bandStrength.value = on ? 1 : 0;
  }

  /** Lay the ribbon along the road of `seed`. The car is at z = 0; ahead is -z. */
  sync(seed: number, distance: number): void {
    const row = Math.floor(distance / ROAD_VIS.rowSpacing);
    const start = row * ROAD_VIS.rowSpacing;
    this.mesh.position.z = distance - start;
    if (row === this.builtRow && seed === this.builtSeed) return;
    this.builtRow = row;
    this.builtSeed = seed;

    for (let i = 0; i < ROAD_ROWS; i++) {
      const along = (i - ROWS_BEHIND) * ROAD_VIS.rowSpacing;
      const center = roadCenterAt(seed, start + along);
      this.positions.setXYZ(i * 2, center - RIBBON_HALF_WIDTH, 0, -along);
      this.positions.setXYZ(i * 2 + 1, center + RIBBON_HALF_WIDTH, 0, -along);
    }
    this.positions.needsUpdate = true;
    this.mesh.material.uniforms.phase.value = start % ROAD_VIS.stripePeriod;
  }
}
