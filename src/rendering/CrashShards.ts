import * as THREE from 'three';
import { CAR_VIS, JUICE } from '../utils/constants';

const HALF_EDGE = JUICE.shardSize / 2;
const THIRD_HEIGHT = HALF_EDGE / Math.sqrt(3);
const CAR_BOX = { width: CAR_VIS.width, height: CAR_VIS.height, length: CAR_VIS.length, z: 0 };

interface ShardBox {
  width: number;
  height: number;
  length: number;
  z: number;
}

export class CrashShards {
  private readonly pieces = Array.from({ length: JUICE.shardCount }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    axis: new THREE.Vector3(),
    spin: 0,
    landed: false,
  }));
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly color = new THREE.Color();
  private readonly instanceColors = new THREE.InstancedBufferAttribute(
    new Float32Array(JUICE.shardCount * 3).fill(1), 3,
  ).setUsage(THREE.DynamicDrawUsage);
  private readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private life = 0;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      -HALF_EDGE, 0, -THIRD_HEIGHT,
      HALF_EDGE, 0, -THIRD_HEIGHT,
      0, 0, 2 * THIRD_HEIGHT,
    ], 3));
    const material = new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: JUICE.shardRoadDepthBias,
      polygonOffsetUnits: JUICE.shardRoadDepthBias,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, JUICE.shardCount);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Enable instance colors before the material is first drawn.
    this.mesh.instanceColor = this.instanceColors;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  burst(x: number, colors: readonly (number | THREE.Color)[], lessMotion: boolean, box: ShardBox = CAR_BOX): void {
    const speed = JUICE.shardSpeed * (lessMotion ? JUICE.shardLessMotion : 1);
    const spreadX = Math.max(0, box.width - 2 * HALF_EDGE);
    this.mesh.position.z = 0;
    for (let i = 0; i < this.pieces.length; i++) {
      const piece = this.pieces[i];
      // Spawn flat with room for the vertices, or centred on a narrow wall.
      piece.position.set(
        x - spreadX / 2 + Math.random() * spreadX,
        Math.random() * box.height,
        box.z - box.length / 2 + THIRD_HEIGHT + Math.random() * (box.length - 3 * THIRD_HEIGHT),
      );
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const s = speed * (JUICE.spreadMinFraction + (1 - JUICE.spreadMinFraction) * Math.random());
      piece.velocity.set(
        Math.sin(phi) * Math.cos(theta) * s,
        Math.abs(Math.cos(phi)) * s,
        Math.sin(phi) * Math.sin(theta) * s,
      );
      const axisTheta = Math.random() * Math.PI * 2;
      const axisY = 2 * Math.random() - 1;
      const axisRadius = Math.sqrt(1 - axisY * axisY);
      piece.axis.set(axisRadius * Math.cos(axisTheta), axisY, axisRadius * Math.sin(axisTheta));
      const spin = (2 * Math.random() - 1) * JUICE.shardSpin;
      piece.spin = lessMotion ? 0 : spin;
      piece.landed = false;

      this.matrix.makeTranslation(piece.position.x, piece.position.y, piece.position.z);
      this.mesh.setMatrixAt(i, this.matrix);
      this.mesh.setColorAt(i, this.color.set(colors[i % colors.length]));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.instanceColors.needsUpdate = true;
    this.life = JUICE.shardLifetime;
    this.mesh.material.opacity = 1;
    this.mesh.visible = true;
  }

  setDrift(z: number): void {
    if (this.life > 0) this.mesh.position.z = z;
  }

  clear(): void {
    this.life = 0;
    this.mesh.position.z = 0;
    this.mesh.material.opacity = 0;
    this.mesh.visible = false;
  }

  update(dt: number): void {
    if (this.life <= 0) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.clear();
      return;
    }
    const elapsed = JUICE.shardLifetime - this.life;
    const drag = Math.pow(JUICE.shardDrag, dt);
    for (let i = 0; i < this.pieces.length; i++) {
      const piece = this.pieces[i];
      if (piece.landed) continue;
      const { position, velocity } = piece;
      velocity.y -= JUICE.shardGravity * dt;
      velocity.x *= drag;
      velocity.z *= drag;
      position.addScaledVector(velocity, dt);
      this.rotation.setFromAxisAngle(piece.axis, piece.spin * elapsed);
      this.matrix.compose(position, this.rotation, this.scale);

      // The matrix's Y row gives each vertex's height relative to the shard center.
      const edgeY = this.matrix.elements[1] * HALF_EDGE;
      const tipY = this.matrix.elements[9] * THIRD_HEIGHT;
      const lowestY = Math.min(-edgeY - tipY, edgeY - tipY, 2 * tipY);
      if (position.y + lowestY <= 0) {
        position.y = -lowestY;
        this.matrix.setPosition(position);
        piece.landed = true;
      }
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.material.opacity = this.life / JUICE.shardLifetime;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
