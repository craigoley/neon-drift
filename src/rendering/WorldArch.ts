import * as THREE from 'three';
import { Phase } from '../game/GameState';
import { roadCenterAt } from '../game/Road';
import { BIOMES, BIOME_CYCLE, WORLD_ARCH } from '../utils/constants';
import type { DrawnGame } from './DrawnGame';

/** Mark the entrance to the next racing world with one reusable mesh. */
export class WorldArch {
  private readonly mesh: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshBasicMaterial>;

  constructor(scene: THREE.Scene) {
    const { halfWidth, postHeight, thickness, depth, opacity } = WORLD_ARCH;
    const outer = halfWidth + thickness;
    // Close the contour below the road so the cutout stays open at ground level.
    const shape = new THREE.Shape();
    shape.moveTo(-outer, -thickness);
    shape.lineTo(-outer, postHeight);
    shape.absarc(0, postHeight, outer, Math.PI, 0, true);
    shape.lineTo(outer, -thickness);
    shape.closePath();

    const opening = new THREE.Path();
    opening.moveTo(halfWidth, -thickness / 2);
    opening.lineTo(halfWidth, postHeight);
    opening.absarc(0, postHeight, halfWidth, 0, Math.PI);
    opening.lineTo(-halfWidth, -thickness / 2);
    opening.closePath();
    shape.holes.push(opening);

    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity, fog: true, depthWrite: false });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  sync(drawn: Pick<DrawnGame, 'phase' | 'distance'>, seed: number, startBiome: number): void {
    const { span } = BIOME_CYCLE;
    const world = Math.max(1, Math.ceil((drawn.distance - WORLD_ARCH.behind) / span));
    const border = world * span;
    const ahead = border - drawn.distance;

    this.mesh.visible = drawn.phase !== Phase.Menu && ahead < WORLD_ARCH.showFrom;
    if (!this.mesh.visible) return;

    this.mesh.position.x = roadCenterAt(seed, border);
    this.mesh.position.z = -ahead;
    this.mesh.material.color.setHex(WORLD_ARCH.colors[(world + startBiome) % BIOMES.length]);
  }
}
