import { type GameState, Phase } from '../game/GameState';
import { createPowerupState } from '../game/Powerups';
import { createTrafficState } from '../game/Traffic';
import { createVehicleState } from '../game/Vehicle';
import { clamp, lerp } from '../utils/math';

interface SlotPose {
  active: boolean;
  id: number;
  distance: number;
  lateral: number;
}

function createPosePool(pool: readonly SlotPose[]): SlotPose[] {
  return pool.map(() => ({ active: false, id: -1, distance: 0, lateral: 0 }));
}

function capturePool(previous: SlotPose[], current: readonly SlotPose[]): void {
  for (let i = 0; i < previous.length; i++) {
    const slot = current[i];
    const pose = previous[i];
    pose.active = slot.active;
    pose.id = slot.id;
    pose.distance = slot.distance;
    pose.lateral = slot.lateral;
  }
}

function drawPool<T extends SlotPose>(drawn: T[], previous: readonly SlotPose[], current: readonly T[], share: number): void {
  for (let i = 0; i < drawn.length; i++) {
    const slot = Object.assign(drawn[i], current[i]);
    const pose = previous[i];
    if (share < 1 && slot.active && pose.active && slot.id === pose.id) {
      slot.distance = lerp(pose.distance, slot.distance, share);
      slot.lateral = lerp(pose.lateral, slot.lateral, share);
    }
  }
}

/** Reusable render state, sampled between the last two fixed simulation steps. */
export class DrawnGame {
  phase: GameState['phase'] = Phase.Menu;
  distance = 0;
  readonly vehicle = createVehicleState();
  readonly traffic = createTrafficState();
  readonly powerups = createPowerupState(0);

  private previousVehicle: GameState['vehicle'] | null = null;
  private previousDistance = 0;
  private previousLateral = 0;
  private previousLateralVel = 0;
  private readonly previousTraffic = createPosePool(this.traffic.pool);
  private readonly previousPickups = createPosePool(this.powerups.pool);

  before(game: GameState): void {
    this.previousVehicle = game.vehicle;
    this.previousDistance = game.distance;
    this.previousLateral = game.vehicle.lateral;
    this.previousLateralVel = game.vehicle.lateralVel;
    capturePool(this.previousTraffic, game.traffic.pool);
    capturePool(this.previousPickups, game.powerups.pool);
  }

  draw(game: GameState, share: number): void {
    // A new vehicle marks a fresh run. Drawing the live pose also anchors the
    // next picture, for example when resuming before the first new step.
    const t = this.previousVehicle === game.vehicle ? clamp(share, 0, 1) : 1;
    if (t === 1) this.before(game);

    this.phase = game.phase;
    this.distance = game.distance;
    Object.assign(this.vehicle, game.vehicle);
    if (t < 1) {
      this.distance = lerp(this.previousDistance, game.distance, t);
      this.vehicle.lateral = lerp(this.previousLateral, game.vehicle.lateral, t);
      this.vehicle.lateralVel = lerp(this.previousLateralVel, game.vehicle.lateralVel, t);
    }

    const { pool: trafficPool } = this.traffic;
    Object.assign(this.traffic, game.traffic);
    this.traffic.pool = trafficPool;
    drawPool(trafficPool, this.previousTraffic, game.traffic.pool, t);

    const { pool: pickupPool, effects, rng } = this.powerups;
    Object.assign(this.powerups, game.powerups);
    this.powerups.pool = pickupPool;
    this.powerups.effects = Object.assign(effects, game.powerups.effects);
    this.powerups.rng = Object.assign(rng, game.powerups.rng);
    drawPool(pickupPool, this.previousPickups, game.powerups.pool, t);
  }
}
