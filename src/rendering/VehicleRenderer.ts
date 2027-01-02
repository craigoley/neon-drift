/**
 * Renders the player car: the shared procedural low-poly synthwave vehicle (see
 * CarMesh) — a tapered hull, raked cabin, four wheels, neon edge lines and a
 * ground-glow blob. Reads VehicleState (pure) and positions the mesh; never
 * mutates state. Geometry is built once.
 *
 * The outer group positions the car along the road. The inner chassis carries
 * steering lean and the ramp hop, leaving the ground glow flat on the road.
 *
 * Cosmetics are driven by the selected car (`applyCar`): body (a deep signature
 * tint), neon glow (edges + ground glow) and accent (side strips). There are no
 * headlights — forward light quads regressed to opaque artifacts twice (#13,
 * #42) and were removed.
 */

import * as THREE from 'three';
import type { VehicleState } from '../game/Vehicle';
import { clamp } from '../utils/math';
import { BASE_CAR_SHAPE, CAR_VIS, carShape, type CarDef, type CarDetail } from '../utils/constants';
import { hopHeight, hopPitch, hopProgress } from './carHop';
import { BoostJets } from './BoostJets';
import { CarMesh } from './CarMesh';

export class VehicleRenderer {
  readonly group: THREE.Group;

  private readonly car: CarMesh;
  private readonly jets = new BoostJets();
  private readonly lessMotion: MediaQueryList | undefined;

  /** `detail` selects the silhouette: 'hero' (the full glowing supercar — the player)
   *  or 'simple' (a stripped, cheaper wedge — the rival, or the player on LOW quality). */
  constructor(scene: THREE.Scene, car?: CarDef, detail: CarDetail = 'hero') {
    this.lessMotion = typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.car = new CarMesh(car, detail);
    this.group = this.car.group;
    this.jets.fit(car ? carShape(car) : BASE_CAR_SHAPE);
    this.group.add(this.jets.group); // the last child: the car's own parts come first
    scene.add(this.group);
  }

  /** Apply a car's cosmetic colours. Cheap — only colours change. */
  applyCar(car: CarDef): void {
    this.car.applyCar(car);
    this.jets.fit(carShape(car));
  }

  /** Equip / clear a GLOW cosmetic override (PR2) — overrides the car's neon edge +
   *  ground-glow colour. Sticky across applyCar; null restores the car's own glow.
   *  Purely visual; never touches the sim. */
  setGlow(hex: number | null): void {
    this.car.setGlowOverride(hex);
  }

  /** Switch hero ⇄ simple detail (player LOW-quality fallback / rival). */
  setDetail(detail: CarDetail): void {
    this.car.setDetail(detail);
  }

  setOpacity(share: number): void {
    this.car.setOpacity(share);
    this.jets.setOpacity(share);
  }

  /** Re-style as the translucent rival ghost (PR: rival-ghost). Keeps the car's
   *  silhouette; overrides colours + opacity. */
  makeGhost(): void {
    this.car.applyGhostStyle();
    this.group.remove(this.jets.group); // the rival ghost stays the pale shape that it is
  }

  /** Fade the ghost once its recording ends. */
  markEnded(): void {
    this.car.setGhostEnded();
  }

  /** Show / hide (e.g. hide the ghost when not racing one). */
  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Mirror pure state onto the transform. Roll leans the chassis into the steer
   * for feel; the outer group carries the lateral position. `forwardOffset` shifts
   * the car along z (world-units, same mapping as traffic: ahead = -z) — 0 for the
   * player (screen-fixed), and `-(ghostDistance - playerDistance)` for the ghost so
   * it appears ahead/behind on the SAME course by how far apart the two runs are.
   */
  sync(state: VehicleState, forwardOffset = 0): void {
    this.group.position.x = state.lateral;
    this.group.position.z = forwardOffset;

    const chassis = this.car.chassis;
    const progress = hopProgress(state.boostTimer, this.lessMotion?.matches ?? false);
    chassis.position.y = hopHeight(progress);
    chassis.rotation.x = hopPitch(progress);
    chassis.rotation.z = clamp(-state.lateralVel / CAR_VIS.rollReference, -1, 1) * CAR_VIS.maxRoll;
    this.jets.sync(state.boostTimer, chassis);
  }
}
