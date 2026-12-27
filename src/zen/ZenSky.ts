/**
 * ZEN sky: a dome around the camera whose shader paints the light over the horizon in the
 * colour of the world the car is in, darkening overhead. In the aurora world, slow curtains of
 * light hang above it. The hidden places have a sky of their own: The Void has clouds of light and a
 * planet with rings, the Amber Cave has walls of rock with glowing veins. Fixed to the WORLD, so the sky turns with the car as it steers.
 */

import * as THREE from 'three';
import { ZEN_HIDDEN_SKY, ZEN_SKY } from '../utils/constants';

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
  uniform float inVoid;
  uniform float inCave;
  uniform vec3 cloudLow;
  uniform vec3 cloudHigh;
  uniform vec3 planetAt;
  uniform vec3 planetLight;
  uniform vec3 planetDark;
  uniform vec3 planetRing;
  uniform vec3 rock;
  uniform vec3 vein;
  varying vec3 vRay;

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float clouds(vec3 p) {
    return 0.5 * noise(p) + 0.27 * noise(p * 2.1 + 7.0) + 0.15 * noise(p * 4.3 + 19.0) + 0.08 * noise(p * 8.9 + 31.0);
  }

  // Clouds of light, and a planet with rings.
  vec3 voidSky(vec3 ray, vec3 color) {
    float mass = clouds(ray * 2.6 + vec3(time * 0.006, 0.0, 3.0));
    float hue = clouds(ray * 3.7 + 2.0 * mass + 11.0);
    color += mix(cloudLow, cloudHigh, smoothstep(0.38, 0.62, hue)) * smoothstep(0.42, 0.78, mass) * ${ZEN_HIDDEN_SKY.cloudStrength.toFixed(2)};
    float ahead = dot(ray, planetAt);
    if (ahead < 0.2) return color;
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), planetAt));
    vec3 up = cross(planetAt, right);
    vec2 at = vec2(dot(ray, right), dot(ray, up)) / (ahead * ${ZEN_HIDDEN_SKY.planetRadius.toFixed(3)});
    at = mat2(0.94, 0.34, -0.34, 0.94) * at;
    float r = length(at);
    float px = fwidth(r);
    float disc = 1.0 - smoothstep(1.0 - px, 1.0 + px, r);
    vec3 round = vec3(at, sqrt(max(0.0, 1.0 - r * r)));
    float light = smoothstep(-0.15, 1.0, dot(round, normalize(vec3(-0.6, 0.55, 0.45))));
    float bands = 0.5 + 0.5 * sin(at.y * 15.0 + 3.0 * noise(vec3(at * 3.0, 1.0)));
    vec3 ball = mix(planetDark, planetLight, 0.35 + 0.65 * bands) * (0.04 + 0.9 * light);
    color = mix(color, ball, disc);
    // The rings pass behind the ball above its middle, and before it below.
    float q = length(vec2(at.x, at.y / 0.26));
    float ring = smoothstep(1.45, 1.5, q) * (1.0 - smoothstep(2.2, 2.3, q)) * (0.45 + 0.55 * sin(q * 38.0)) * (at.y > 0.0 ? 1.0 - disc : 1.0);
    return mix(color, planetRing * 0.7, clamp(ring, 0.0, 1.0) * 0.7);
  }

  // Rock overhead; light runs through its veins.
  vec3 caveSky(vec3 ray, vec3 color) {
    vec3 at = ray * vec3(2.6, 3.8, 2.6);
    float grain = clouds(at * 2.0);
    float crack = 1.0 - abs(2.0 * clouds(at + 0.6 * grain) - 1.0);
    float glow = pow(crack, 26.0) + 0.16 * pow(crack, 7.0);
    float flow = 0.55 + 0.45 * sin(9.0 * noise(at * 0.8) - time * 0.7);
    vec3 wall = rock * (0.25 + 1.3 * grain * grain) + vein * glow * flow * ${ZEN_HIDDEN_SKY.veinStrength.toFixed(2)};
    return mix(color, wall, smoothstep(0.0, 0.16, ray.y));
  }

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
    if (inVoid > 0.0) {
      // The plain is a mirror.
      vec3 sky = voidSky(vec3(ray.x, abs(up), ray.z), color);
      color = up > 0.0 ? sky : mix(color, sky, ${ZEN_HIDDEN_SKY.mirror.toFixed(2)});
    }
    if (inCave > 0.0) color = caveSky(ray, color);
    // A touch of noise hides the steps between the dark shades.
    float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    gl_FragColor = vec4(color + (noise - 0.5) * 0.004, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export type HiddenPlace = 'void' | 'cave';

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
        inVoid: { value: 0 },
        inCave: { value: 0 },
        cloudLow: { value: new THREE.Color(ZEN_HIDDEN_SKY.cloudLow) },
        cloudHigh: { value: new THREE.Color(ZEN_HIDDEN_SKY.cloudHigh) },
        planetAt: { value: new THREE.Vector3(0, 0, 1) },
        planetLight: { value: new THREE.Color(ZEN_HIDDEN_SKY.planetLight) },
        planetDark: { value: new THREE.Color(ZEN_HIDDEN_SKY.planetDark) },
        planetRing: { value: new THREE.Color(ZEN_HIDDEN_SKY.planetRing) },
        rock: { value: new THREE.Color(ZEN_HIDDEN_SKY.rock) },
        vein: { value: new THREE.Color(ZEN_HIDDEN_SKY.vein) },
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

  /** `heading`: the way the car faces when it arrives; the planet stands to the side of it. */
  setHidden(place: HiddenPlace | null, heading: number): void {
    const { uniforms } = this.mesh.material;
    uniforms.inVoid.value = place === 'void' ? 1 : 0;
    uniforms.inCave.value = place === 'cave' ? 1 : 0;
    const at = heading - ZEN_HIDDEN_SKY.planetTurn;
    (uniforms.planetAt.value as THREE.Vector3).set(Math.sin(at), ZEN_HIDDEN_SKY.planetUp, -Math.cos(at)).normalize();
  }

  /** The sky drifts, unless the player asked their device for less motion. */
  update(dt: number): void {
    if (!this.lessMotion.matches) this.mesh.material.uniforms.time.value += dt;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
