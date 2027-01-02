import * as THREE from 'three';
import type { TrafficState } from '../game/Traffic';
import { GATE, GATE_LIGHT, ObstacleKind, TRAFFIC } from '../utils/constants';
import { clamp } from '../utils/math';

function buildStrip(): THREE.BufferGeometry {
  // Unit width across the opening. The first two rows follow the wall faces;
  // the third is the end of the fade toward the car (+z).
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [z, brightness] of [
    [-GATE.halfLength, 1],
    [GATE.halfLength, 1],
    [GATE.halfLength + GATE_LIGHT.length, 0],
  ]) {
    for (const x of [-0.5, 0, 0.5]) {
      positions.push(x, 0, z);
      const shade = brightness * (x === 0 ? 1 : GATE_LIGHT.edgeShare);
      colors.push(shade, shade, shade);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex([
    0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5,
    3, 6, 4, 4, 6, 7, 4, 7, 5, 5, 7, 8,
  ]);
  return geometry;
}

export class GateLight {
  private readonly mesh: THREE.InstancedMesh;
  private readonly transform = new THREE.Matrix4();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tint = new THREE.Color(GATE_LIGHT.color).multiplyScalar(GATE_LIGHT.strength);
  private readonly color = new THREE.Color(0x000000);
  private readonly unlit = new THREE.Color(0x000000);

  constructor(scene: THREE.Scene) {
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.mesh = new THREE.InstancedMesh(buildStrip(), material, TRAFFIC.poolSize);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TRAFFIC.poolSize * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  sync(traffic: TrafficState, playerDistance: number): void {
    let count = 0;
    for (const gate of traffic.pool) {
      if (!gate.active || gate.kind !== ObstacleKind.Gate) continue;
      const ahead = gate.distance - playerDistance;
      if (ahead < -GATE.halfLength || ahead >= GATE_LIGHT.showFrom) continue;

      const share = clamp((GATE_LIGHT.showFrom - ahead) / (GATE_LIGHT.showFrom - GATE_LIGHT.fullFrom), 0, 1);
      this.transform.makeScale(gate.openingHalfWidth * 2, 1, 1);
      this.transform.setPosition(gate.lateral, GATE_LIGHT.y, -ahead);
      this.mesh.setMatrixAt(count, this.transform);
      this.mesh.setColorAt(count, this.color.copy(this.tint).multiplyScalar(share));
      count++;
    }

    this.mesh.visible = count > 0;
    for (let i = count; i < this.mesh.count; i++) {
      this.mesh.setMatrixAt(i, this.hidden);
      this.mesh.setColorAt(i, this.unlit);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
