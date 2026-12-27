/**
 * ZEN sky: a dome around the camera whose shader paints the light over the horizon in the
 * colour of the world the car is in, darkening overhead. In the aurora world, slow curtains of
 * light hang above it. Fixed to the WORLD, so the sky turns with the car as it steers.
 */

import * as THREE from 'three';
import { ZEN_SKY } from '../utils/constants';

const VERTEX = /* glsl */ `
  varying vec3 vRay;
  void main() {
    vRay = position;
    // The dome rides with the camera: only its rotation matters.
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 top;
  uniform vec3 horizon;
  uniform vec3 glow;
  uniform float glowStrength;
  uniform float glowFalloff;
  uniform vec3 auroraLow;
  uniform vec3 auroraHigh;
  uniform float aurora;
  uniform float time;
  varying vec3 vRay;

  // One curtain: a wavy lower edge at height \`base\`, rays fading upward. Whole multiples of the
  // angle, so it closes on itself behind the player.
  vec3 curtain(float up, float angle, float base, float phase) {
    float edge = base + 0.05 * sin(angle * 3.0 + phase + time * 0.06) + 0.02 * sin(angle * 8.0 - phase - time * 0.11);
    float above = up - edge;
    float body = smoothstep(0.0, 0.03, above) * exp(-max(above, 0.0) * 9.0);
    float rays = 0.65 + 0.35 * sin(angle * 46.0 + 5.0 * sin(angle * 5.0 + phase) + time * 0.25);
    float patches = 0.5 + 0.5 * sin(angle * 2.0 + phase * 2.0 + time * 0.03);
    return mix(auroraLow, auroraHigh, clamp(above * 4.5, 0.0, 1.0)) * body * rays * patches;
  }

  void main() {
    vec3 ray = normalize(vRay);
    float up = ray.y;
    vec3 color = mix(horizon, top, smoothstep(0.0, 0.5, abs(up)));
    color += glow * glowStrength * exp(-abs(up) * glowFalloff) * (up > 0.0 ? 1.0 : exp(up * glowFalloff * 2.0));
    if (aurora > 0.0 && up > 0.0) {
      float angle = atan(ray.z, ray.x);
      color += aurora * (curtain(up, angle, 0.16, 0.0) + curtain(up, angle, 0.27, 2.4) * 0.7);
    }
    // A touch of noise hides the steps between the dark shades.
    float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    gl_FragColor = vec4(color + (noise - 0.5) * 0.004, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class ZenSky {
  private readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(scene: THREE.Scene) {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        top: { value: new THREE.Color() },
        horizon: { value: new THREE.Color() },
        glow: { value: new THREE.Color() },
        glowStrength: { value: ZEN_SKY.glowStrength },
        glowFalloff: { value: ZEN_SKY.glowFalloff },
        auroraLow: { value: new THREE.Color(ZEN_SKY.auroraLow) },
        auroraHigh: { value: new THREE.Color(ZEN_SKY.auroraHigh) },
        aurora: { value: 0 },
        time: { value: 0 },
      },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, ZEN_SKY.segments, ZEN_SKY.segments), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ZEN_SKY.renderOrder;
    scene.add(this.mesh);
  }

  setPalette(top: number, horizon: number, glow: number, aurora: number): void {
    const { uniforms } = this.mesh.material;
    (uniforms.top.value as THREE.Color).setHex(top);
    (uniforms.horizon.value as THREE.Color).setHex(horizon);
    (uniforms.glow.value as THREE.Color).setHex(glow);
    uniforms.aurora.value = aurora * ZEN_SKY.auroraStrength;
  }

  /** The curtains drift, unless the player asked their device for less motion. */
  update(dt: number): void {
    if (!this.lessMotion.matches) this.mesh.material.uniforms.time.value += dt;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
