/**
 * Specks of light that rise through the air of a hidden place. They fill a field that repeats around
 * the car, so there are always some near, wherever it goes.
 */

import * as THREE from 'three';
import { ZEN_MOTES } from '../utils/constants';
import { hashNoise } from '../utils/rng';
import { neonTime } from './ZenNeon';

const VERTEX = /* glsl */ `
  uniform vec3 car; // its place in the field
  uniform float time;
  uniform float pixels;
  varying float vSeen;
  void main() {
    vec3 field = vec3(${ZEN_MOTES.field.toFixed(1)}, ${ZEN_MOTES.height.toFixed(1)}, ${ZEN_MOTES.field.toFixed(1)});
    vec3 at = position * field;
    at.y += time * ${ZEN_MOTES.rise.toFixed(1)} * (0.5 + position.x);
    at.xz += ${ZEN_MOTES.sway.toFixed(1)} * sin(time * 0.3 + 6.2832 * position.zy);
    at = mod(at - car, field);
    at.xz -= 0.5 * field.xz;
    vec4 seen = modelViewMatrix * vec4(at, 1.0);
    gl_Position = projectionMatrix * seen;
    float rim = 1.0 - smoothstep(0.3, 0.5, length(at.xz) / field.x);
    float top = smoothstep(0.0, 0.05, at.y / field.y) * (1.0 - smoothstep(0.6, 1.0, at.y / field.y));
    vSeen = rim * top * smoothstep(3.0, 12.0, -seen.z) * (0.6 + 0.4 * sin(time * 1.7 + 40.0 * position.y));
    gl_PointSize = max(1.5, ${ZEN_MOTES.size.toFixed(2)} * (0.5 + position.z) * projectionMatrix[1][1] * pixels / max(-seen.z, 0.1));
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  varying float vSeen;
  void main() {
    float r = 2.0 * length(gl_PointCoord - 0.5);
    gl_FragColor = vec4(tint * vSeen * max(0.0, 1.0 - r) * ${ZEN_MOTES.brightness.toFixed(2)}, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const buffer = new THREE.Vector2();

export class ZenMotes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(color: number) {
    const at = new Float32Array(3 * ZEN_MOTES.count);
    for (let i = 0; i < at.length; i++) at[i] = (hashNoise(color, i) + 1) / 2;
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3));
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { tint: { value: new THREE.Color(color) }, car: { value: new THREE.Vector3() }, time: neonTime, pixels: { value: 1 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.onBeforeRender = (renderer) => {
      material.uniforms.pixels.value = renderer.getDrawingBufferSize(buffer).y / 2;
    };
  }

  update(x: number, y: number, z: number): void {
    this.points.position.set(x, y, z);
    // Only the remainder goes to the shader: the hidden places are too far out for its numbers.
    (this.points.material.uniforms.car.value as THREE.Vector3).set(x % ZEN_MOTES.field, 0, z % ZEN_MOTES.field);
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
