import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createGameState, GameMode, isSlalom, pause, Phase, resume, returnToMenu, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { grantPowerup, tickEffects } from '../../game/Powerups';
import { roadCenterAt } from '../../game/Road';
import { EFFECT_RINGS, POWERUP_DEFS, POWERUP_VIS, PowerupKind, TIMESTEP, VEHICLE } from '../../utils/constants';
import { DrawnGame } from '../DrawnGame';
import { EffectRings } from '../EffectRings';

type RingMesh = THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

const INDICES_PER_SEGMENT = 6;
const FULL_RING = INDICES_PER_SEGMENT * EFFECT_RINGS.segments;

function setup(mode: GameMode = GameMode.Classic) {
  const game = startRun(createGameState(5), undefined, undefined, undefined, undefined, mode);
  const drawn = new DrawnGame();
  const scene = new THREE.Scene();
  const rings = new EffectRings(scene);
  expect(scene.children).toHaveLength(2);
  const [scoreBoost, magnet] = scene.children as RingMesh[];
  return {
    game,
    drawn,
    scoreBoost,
    magnet,
    sync(share = 1) {
      drawn.draw(game, share);
      rings.sync(drawn, isSlalom(game));
    },
  };
}

it('NEONDRIFT-T127 the ring of a pickup runs down with its time', () => {
  const { game, scoreBoost, magnet, sync } = setup();
  const { effects } = game.powerups;
  for (const [kind, timer, ring] of [
    [PowerupKind.ScoreBoost, 'scoreBoostTimer', scoreBoost],
    [PowerupKind.Magnet, 'magnetTimer', magnet],
  ] as const) {
    const frames = Math.round(POWERUP_DEFS[kind].duration / TIMESTEP);
    grantPowerup(effects, kind);
    sync();
    expect(ring.visible).toBe(true);
    expect(ring.geometry.drawRange).toEqual({ start: 0, count: FULL_RING });

    let previous = FULL_RING;
    for (let frame = 1; frame <= frames / 2 + 1; frame++) {
      tickEffects(effects, TIMESTEP);
      sync();
      const { count } = ring.geometry.drawRange;
      expect(ring.visible).toBe(true);
      expect(count).toBeLessThanOrEqual(previous);
      previous = count;
    }
    // The extra step clears the floating-point remainder at the half-time boundary.
    expect(previous).toBe(FULL_RING / 2);

    grantPowerup(effects, kind);
    sync();
    expect(ring.geometry.drawRange.count).toBe(FULL_RING);
    previous = FULL_RING;
    for (let frame = 0; frame <= frames && effects[timer] > 0; frame++) {
      tickEffects(effects, TIMESTEP);
      sync();
      const { count } = ring.geometry.drawRange;
      expect(count).toBeLessThanOrEqual(previous);
      expect(ring.visible).toBe(effects[timer] > 0);
      expect(count > 0).toBe(ring.visible);
      previous = count;
    }
    expect(effects[timer]).toBe(0);
    expect(ring.geometry.drawRange.count).toBe(0);
  }
});

it('NEONDRIFT-T127 both rings lie on the road around the car and apart from each other', () => {
  const { game, drawn, scoreBoost, magnet, sync } = setup();
  const intent = createIntent();
  intent.steer = 1;
  drawn.before(game);
  update(game, intent, TIMESTEP);
  expect(game.vehicle.lateral).toBeGreaterThan(0);
  const drawnLateral = game.vehicle.lateral / 2;

  for (const [kind, ring, inner, outer, clearance] of [
    [PowerupKind.ScoreBoost, scoreBoost, EFFECT_RINGS.doubleInner, EFFECT_RINGS.doubleOuter,
      POWERUP_VIS.shieldRingRadius + POWERUP_VIS.shieldRingTube],
    [PowerupKind.Magnet, magnet, EFFECT_RINGS.magnetInner, EFFECT_RINGS.magnetOuter, EFFECT_RINGS.doubleOuter],
  ] as const) {
    grantPowerup(game.powerups.effects, kind);
    sync(0.5);
    expect(ring.visible).toBe(true);
    expect(ring.position.x).toBe(drawnLateral);
    expect(ring.position.z).toBe(0);
    expect(ring.frustumCulled).toBe(false);
    expect(ring.geometry).toBeInstanceOf(THREE.RingGeometry);
    expect(ring.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(ring.material.color.getHex()).toBe(POWERUP_DEFS[kind].color);
    expect(ring.material).toMatchObject({
      opacity: EFFECT_RINGS.opacity,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });

    const index = ring.geometry.getIndex()!;
    const positions = ring.geometry.getAttribute('position');
    expect(index.count).toBe(FULL_RING);
    const vertex = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      ring.localToWorld(vertex.fromBufferAttribute(positions, i));
      expect(vertex.y).toBeCloseTo(EFFECT_RINGS.y);
      const radius = Math.hypot(vertex.x - drawnLateral, vertex.z);
      const rim = i <= EFFECT_RINGS.segments ? inner : outer;
      expect(radius).toBeCloseTo(rim);
    }
    for (let i = 0; i < INDICES_PER_SEGMENT; i++) {
      ring.localToWorld(vertex.fromBufferAttribute(positions, index.getX(i)));
      expect(vertex.z).toBeLessThan(0);
    }
    ring.localToWorld(vertex.fromBufferAttribute(positions, index.getX(0)));
    expect(vertex.x).toBeCloseTo(drawnLateral);
    const innerEdge = inner * Math.cos(Math.PI / EFFECT_RINGS.segments);
    expect(innerEdge).toBeGreaterThan(clearance);
    expect(innerEdge).toBeGreaterThan(Math.hypot(VEHICLE.halfWidth, VEHICLE.halfLength));
  }
});

it('NEONDRIFT-T127 a crash takes the rings away', () => {
  const { game, scoreBoost, magnet, sync } = setup();
  const { effects } = game.powerups;
  grantPowerup(effects, PowerupKind.ScoreBoost);
  grantPowerup(effects, PowerupKind.Magnet);
  tickEffects(effects, 1);
  sync();
  const rings = [scoreBoost, magnet];
  const beforePause = rings.map((ring) => ring.geometry.drawRange.count);
  pause(game);
  update(game, createIntent(), 1);
  sync();
  expect(rings.every((ring) => ring.visible)).toBe(true);
  expect(rings.map((ring) => ring.geometry.drawRange.count)).toEqual(beforePause);

  resume(game);
  const obstacle = game.traffic.pool[0];
  obstacle.distance = game.distance;
  obstacle.laneOffset = game.vehicle.lateral - roadCenterAt(game.seed, game.distance);
  update(game, createIntent(), TIMESTEP);
  expect(game.phase).toBe(Phase.Crashed);
  expect(effects.scoreBoostTimer).toBeGreaterThan(0);
  expect(effects.magnetTimer).toBeGreaterThan(0);
  sync();
  expect(rings.every((ring) => !ring.visible)).toBe(true);

  returnToMenu(game);
  sync();
  expect(rings.every((ring) => !ring.visible)).toBe(true);
});

it('NEONDRIFT-T127 the Daily shows no ring for the double points', () => {
  const { game, scoreBoost, magnet, sync } = setup(GameMode.DailySlalom);
  grantPowerup(game.powerups.effects, PowerupKind.ScoreBoost);
  grantPowerup(game.powerups.effects, PowerupKind.Magnet);
  sync();
  expect(scoreBoost.visible).toBe(false);
  expect(magnet.visible).toBe(true);
  expect(magnet.geometry.drawRange.count).toBe(FULL_RING);
});

it('NEONDRIFT-T127 without an effect no ring is drawn', () => {
  const { game, scoreBoost, magnet, sync } = setup();
  sync();
  expect(scoreBoost.visible).toBe(false);
  expect(magnet.visible).toBe(false);

  for (const kind of [PowerupKind.Shield, PowerupKind.SlowMo]) {
    startRun(game);
    grantPowerup(game.powerups.effects, kind);
    sync();
    expect(scoreBoost.visible).toBe(false);
    expect(magnet.visible).toBe(false);
  }
});
