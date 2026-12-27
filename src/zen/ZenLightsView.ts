/** Draws the trail of lights (ZenLights): one instanced mesh of small glowing diamonds. */

import * as THREE from 'three';
import { ZEN_LIGHTS } from '../utils/constants';
import { clamp } from '../utils/math';
import type { ZenLights } from './ZenLights';

export class ZenLightsView {
  private readonly mesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly color = new THREE.Color(ZEN_LIGHTS.color);
  private readonly lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(ZEN_LIGHTS.size),
      // Added to what is behind it, so a light that fades to black disappears.
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      ZEN_LIGHTS.shown,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color); // creates the colour buffer
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  update(lights: ZenLights, car: { x: number; y: number; z: number }, dt: number): void {
    if (!this.lessMotion.matches) this.time += dt;
    const { dummy, mesh, tint } = this;
    let n = 0;
    // From just behind the car, where a collected light still hops off the car.
    for (let i = Math.max(0, lights.next - ZEN_LIGHTS.reachAhead); i < lights.count && n < ZEN_LIGHTS.shown; i++) {
      const collected = lights.since[i] >= 0;
      const hop = collected ? lights.since[i] / ZEN_LIGHTS.hopSeconds : 0;
      if (hop >= 1) continue;
      const distance = Math.hypot(lights.x[i] - car.x, lights.z[i] - car.z);
      // A missed light goes out beside the car: left lit, it would fill the camera behind it.
      const [from, to] = i < lights.next && !collected ? ZEN_LIGHTS.fadeMissed : ZEN_LIGHTS.fadeAhead;
      const near = 1 - clamp((distance - from) / (to - from), 0, 1);
      if (near === 0) continue;
      if (collected) dummy.position.set(car.x, car.y + ZEN_LIGHTS.height + hop * ZEN_LIGHTS.hop, car.z);
      else dummy.position.set(lights.x[i], lights.y[i] + ZEN_LIGHTS.bob * Math.sin(this.time * ZEN_LIGHTS.bobSpeed + i), lights.z[i]);
      dummy.rotation.y = this.time * ZEN_LIGHTS.spin + i;
      dummy.scale.setScalar(1 - hop);
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      mesh.setColorAt(n, tint.copy(this.color).multiplyScalar(near));
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
