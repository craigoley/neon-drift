import * as THREE from 'three';
import { Phase } from '../game/GameState';
import { EFFECT_RINGS, POWERUP_DEFS } from '../utils/constants';
import { clamp } from '../utils/math';
import type { DrawnGame } from './DrawnGame';

const INDICES_PER_SEGMENT = 6; // Two triangles per segment.

type RingMesh = THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

function createRing(inner: number, outer: number, color: number): RingMesh {
  // With the ring laid flat, its +Y starting edge points forward (world -Z).
  const geometry = new THREE.RingGeometry(inner, outer, EFFECT_RINGS.segments, 1, Math.PI / 2);
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    color,
    opacity: EFFECT_RINGS.opacity,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const ring = new THREE.Mesh(geometry, material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = EFFECT_RINGS.y;
  ring.frustumCulled = false;
  ring.visible = false;
  return ring;
}

function syncRing(ring: RingMesh, lateral: number, timer: number, duration: number): void {
  const share = clamp(timer / duration, 0, 1);
  ring.position.x = lateral;
  ring.visible = timer > 0;
  ring.geometry.setDrawRange(0, INDICES_PER_SEGMENT * Math.ceil(share * EFFECT_RINGS.segments));
}

/** Draw the remaining pickup time around the local car. */
export class EffectRings {
  private readonly scoreBoost = createRing(EFFECT_RINGS.doubleInner, EFFECT_RINGS.doubleOuter, POWERUP_DEFS.scoreBoost.color);
  private readonly magnet = createRing(EFFECT_RINGS.magnetInner, EFFECT_RINGS.magnetOuter, POWERUP_DEFS.magnet.color);

  constructor(scene: THREE.Scene) {
    scene.add(this.scoreBoost, this.magnet);
  }

  sync(drawn: Pick<DrawnGame, 'phase' | 'vehicle' | 'powerups'>, slalom: boolean): void {
    const { lateral } = drawn.vehicle;
    const { scoreBoostTimer, magnetTimer } = drawn.powerups.effects;
    const crashed = drawn.phase === Phase.Crashed;
    syncRing(this.scoreBoost, lateral, crashed || slalom ? 0 : scoreBoostTimer, POWERUP_DEFS.scoreBoost.duration);
    syncRing(this.magnet, lateral, crashed ? 0 : magnetTimer, POWERUP_DEFS.magnet.duration);
  }
}
