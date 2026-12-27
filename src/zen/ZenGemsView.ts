/** Draws the collected diamonds (ZenGems): around the car, on their way, and over the lit places. */

import * as THREE from 'three';
import { ZEN_GEMS, ZEN_LIGHTS } from '../utils/constants';
import { clamp, lerp } from '../utils/math';
import { arrived, type GemPlace, type ZenGems } from './ZenGems';
import { neonTime } from './ZenNeon';
import { smoothstep } from './ZenNoise';

interface Spot {
  x: number;
  y: number;
  z: number;
}

export class ZenGemsView {
  private readonly mesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly color = new THREE.Color(ZEN_LIGHTS.color);
  private readonly from: Spot = { x: 0, y: 0, z: 0 };
  private readonly to: Spot = { x: 0, y: 0, z: 0 };

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(ZEN_LIGHTS.size),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      ZEN_GEMS.most * (1 + ZEN_GEMS.crownsShown),
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color); // creates the colour buffer
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  update(gems: ZenGems, car: Spot): void {
    const { mesh, from } = this;
    mesh.count = 0;
    // Far from the middle of the world, positions relative to the car stay exact.
    mesh.position.set(car.x, car.y, car.z);
    for (let i = 0; i < gems.carried; i++) {
      around(from, i, gems.carried);
      const joining = i === gems.carried - 1 ? clamp(gems.since / ZEN_GEMS.joinSeconds, 0, 1) : 1;
      this.draw(from, ZEN_GEMS.carriedSize * joining, 1);
    }
    let crowns = 0;
    for (const place of gems.places.values()) {
      const distance = Math.hypot(place.x - car.x, place.z - car.z);
      const near = 1 - smoothstep(ZEN_GEMS.crownFade[0], ZEN_GEMS.crownFade[1], distance);
      if (near === 0 || crowns === ZEN_GEMS.crownsShown) continue;
      crowns++;
      this.crown(place, car, near);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private crown(place: GemPlace, car: Spot, near: number): void {
    const { from, to } = this;
    const settled = place.count - place.fresh;
    for (let i = 0; i < place.count; i++) {
      const a = neonTime.value * ZEN_GEMS.crownSpin + (2 * Math.PI * i) / place.count;
      to.x = place.x - car.x + Math.cos(a) * place.radius;
      to.y = place.y - car.y;
      to.z = place.z - car.z + Math.sin(a) * place.radius;
      const k = i < settled ? 1 : smoothstep(0, 1, arrived(place, i - settled));
      if (k < 1) {
        around(from, i - settled, place.fresh);
        to.x = lerp(from.x, to.x, k);
        to.y = lerp(from.y, to.y, k) + ZEN_GEMS.flyArc * Math.sin(Math.PI * k);
        to.z = lerp(from.z, to.z, k);
      }
      this.draw(to, lerp(ZEN_GEMS.carriedSize, ZEN_GEMS.crownSize, k), near);
    }
  }

  private draw(at: Spot, size: number, brightness: number): void {
    const { dummy, mesh } = this;
    dummy.position.set(at.x, at.y, at.z);
    dummy.rotation.y = neonTime.value * ZEN_GEMS.spin + mesh.count;
    dummy.scale.set(size, size * ZEN_GEMS.stretch, size);
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    mesh.setColorAt(mesh.count, this.tint.copy(this.color).multiplyScalar(brightness * ZEN_GEMS.brightness));
    mesh.count++;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

/** The place of the `i`th of `count` diamonds around the car. */
function around(out: Spot, i: number, count: number): void {
  const a = neonTime.value * ZEN_GEMS.orbit + (2 * Math.PI * i) / count;
  out.x = Math.cos(a) * ZEN_GEMS.orbitRadius;
  out.y = ZEN_GEMS.orbitHeight + ZEN_GEMS.orbitBob * Math.sin(2 * a + neonTime.value);
  out.z = Math.sin(a) * ZEN_GEMS.orbitRadius;
}
