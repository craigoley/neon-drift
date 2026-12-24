/**
 * The neon grid on the ground: one flat quad whose shader draws the lines. Against 1px GL
 * lines this keeps an even line weight at every screen density and does not shimmer or
 * pile up into a bright band at the horizon.
 *
 * The lines are fixed to the WORLD in both directions, so the ground slides sideways under
 * the car as it steers. The quad itself follows the camera and never moves far from the
 * origin, which keeps the shader's coordinates small and precise.
 */

import * as THREE from 'three';
import { GRID } from '../utils/constants';
import { NEON_LINE } from './glsl';

const VERTEX = /* glsl */ `
  varying vec2 vGround;
  #include <fog_pars_vertex>
  void main() {
    vGround = position.xz;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform vec2 offset;
  uniform float cell;
  uniform float lineHalfWidth;
  uniform float opacity;
  uniform float fadeStart;
  uniform float fadeEnd;
  varying vec2 vGround;
  #include <fog_pars_fragment>
  ${NEON_LINE}

  // Lines closer together than a few pixels cannot be told apart, so they fade out.
  float lines(float at, float pixel) {
    float toLine = abs(mod(at + cell * 0.5, cell) - cell * 0.5);
    return neonLine(toLine, lineHalfWidth, pixel) * (1.0 - smoothstep(fadeStart, fadeEnd, pixel / cell));
  }

  void main() {
    vec2 at = vGround + offset;
    vec2 pixel = fwidth(vGround);
    float lit = max(lines(at.x, pixel.x), lines(at.y, pixel.y));
    gl_FragColor = vec4(color, lit * opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class GroundGrid {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly offset = new THREE.Vector2();

  constructor() {
    const geometry = new THREE.PlaneGeometry(GRID.width, GRID.ahead + GRID.behind);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, 0, (GRID.behind - GRID.ahead) / 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        color: { value: new THREE.Color(GRID.color) },
        offset: { value: this.offset },
        cell: { value: GRID.cell },
        lineHalfWidth: { value: GRID.lineHalfWidth },
        opacity: { value: GRID.opacity },
        fadeStart: { value: GRID.fadeStart },
        fadeEnd: { value: GRID.fadeEnd },
      },
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.y = GRID.y;
    this.mesh.frustumCulled = false; // always under the camera
  }

  setColor(color: THREE.Color): void {
    (this.mesh.material.uniforms.color.value as THREE.Color).copy(color);
  }

  /** Follow the camera sideways while the lines stay put in the world. */
  update(distance: number, cameraX: number): void {
    this.mesh.position.x = cameraX;
    this.offset.set(cameraX % GRID.cell, -(distance % GRID.cell));
  }
}
