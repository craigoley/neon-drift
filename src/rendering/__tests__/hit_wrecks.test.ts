import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createGameState, type GameState, GameMode, Phase, returnToMenu, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { roadCenterAt } from '../../game/Road';
import {
  GATE, HIT_WRECK, JUICE, MP_CRASH, OBSTACLE_DEFS, ObstacleKind, ROAD, SLALOM,
  TIMESTEP, TRAFFIC, TRAFFIC_VIS, VEHICLE,
} from '../../utils/constants';
import { Rng } from '../../utils/rng';
import { DrawnGame } from '../DrawnGame';
import { HitWrecks } from '../HitWrecks';
import { TrafficRenderer } from '../TrafficRenderer';

type ShardMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

function setup(mode: GameMode = GameMode.Classic, mpRace = false) {
  const game = startRun(createGameState(123), undefined, undefined, undefined, undefined, mode, undefined, mpRace);
  const scene = new THREE.Scene();
  const wrecks = new HitWrecks(scene);
  expect(scene.children).toHaveLength(1);
  expect(scene.children[0]).toBeInstanceOf(THREE.InstancedMesh);
  const mesh = scene.children[0] as ShardMesh;
  const drawn = new DrawnGame();
  const draw = (lessMotion = false) => {
    wrecks.note(game, lessMotion);
    drawn.draw(game, 1);
    wrecks.apply(drawn);
    return drawn.traffic.pool;
  };
  return { game, wrecks, mesh, drawn, draw };
}

const intent = createIntent();

function plant(game: GameState, kind: ObstacleKind, speed = 0, index = 0) {
  const slot = game.traffic.pool[index];
  const id = slot.active ? slot.id : game.traffic.nextId++;
  const distance = game.distance + 0.5;
  game.vehicle.lateral = roadCenterAt(game.seed, game.distance);
  return Object.assign(slot, {
    active: true, id, kind, speed, distance, lateral: roadCenterAt(game.seed, distance),
    laneOffset: 0, sway: 0, swayPhase: 0, openingHalfWidth: 0, passed: false, consumed: false,
  });
}

function matrices(mesh: THREE.InstancedMesh): THREE.Matrix4[] {
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(i, matrix);
    return matrix;
  });
}

function expectShardBox(mesh: ShardMesh, kind: ObstacleKind, x: number, z: number, width: number, height: number, length: number) {
  expect(mesh.visible).toBe(true);
  expect(mesh.count).toBe(JUICE.shardCount);
  const base = new THREE.Color(OBSTACLE_DEFS[kind].color);
  const shaded = base.clone().multiplyScalar(TRAFFIC_VIS.bodyShade);
  const color = new THREE.Color();
  const bounds = new THREE.Box3();
  const positions = mesh.geometry.getAttribute('position');
  matrices(mesh).forEach((matrix, i) => {
    for (let vertex = 0; vertex < positions.count; vertex++) {
      bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, vertex).applyMatrix4(matrix));
    }
    mesh.getColorAt(i, color);
    const expected = i % 2 === 0 ? base : shaded;
    expect(color.r).toBeCloseTo(expected.r, 6);
    expect(color.g).toBeCloseTo(expected.g, 6);
    expect(color.b).toBeCloseTo(expected.b, 6);
  });
  const halfWidth = Math.max(width, JUICE.shardSize) / 2;
  const tolerance = 1e-6; // Float32 instance data.
  expect(bounds.min.x).toBeGreaterThanOrEqual(x - halfWidth - tolerance);
  expect(bounds.max.x).toBeLessThanOrEqual(x + halfWidth + tolerance);
  expect(bounds.min.y).toBeGreaterThanOrEqual(0);
  expect(bounds.max.y).toBeLessThanOrEqual(height);
  expect(bounds.min.z).toBeGreaterThanOrEqual(z - length / 2 - tolerance);
  expect(bounds.max.z).toBeLessThanOrEqual(z + length / 2 + tolerance);
}

afterEach(() => vi.restoreAllMocks());

it('NEONDRIFT-T135 a van that a shield takes on breaks and leaves the road', () => {
  for (const [kind, speed] of [
    [ObstacleKind.Static, TRAFFIC.minSpeed],
    [ObstacleKind.Mover, TRAFFIC.minSpeed],
    [ObstacleKind.Static, 0],
  ] as const) {
    const { game, wrecks, mesh, draw } = setup();
    game.powerups.effects.shield = true;
    const obstacle = plant(game, kind, speed);
    expect(draw()[0].active).toBe(true);
    update(game, intent, TIMESTEP);
    expect(game.lastEvents.shieldBlocked).toBe(true);
    expect(draw()[0].active).toBe(false);
    expect(obstacle.active).toBe(true);
    expectShardBox(mesh, kind, obstacle.lateral, game.distance - obstacle.distance,
      2 * TRAFFIC.halfWidth, TRAFFIC_VIS.meshHeight, 2 * TRAFFIC.halfLength);

    wrecks.update(TIMESTEP, game.distance + VEHICLE.startSpeed * TIMESTEP);
    const pieces = matrices(mesh);
    const opacity = mesh.material.opacity;
    expect(draw()[0].active).toBe(false);
    expect(matrices(mesh)).toEqual(pieces);
    expect(mesh.material.opacity).toBe(opacity);

    obstacle.active = false;
    const next = plant(game, ObstacleKind.Static, TRAFFIC.minSpeed);
    next.distance += TRAFFIC.spawnAhead;
    expect(draw()[0].active).toBe(true);
    expect(matrices(mesh)).toEqual(pieces);

    // A later contact gets the same mesh, restarted at the new obstacle.
    game.distance = next.distance - VEHICLE.startSpeed * TIMESTEP;
    game.vehicle.lateral = roadCenterAt(game.seed, game.distance);
    update(game, intent, TIMESTEP);
    expect(draw()[0].active).toBe(false);
    expect(mesh.material.opacity).toBe(1);
    expect(mesh.position.z).toBe(0);
    expectShardBox(mesh, next.kind, next.lateral, game.distance - next.distance,
      2 * TRAFFIC.halfWidth, TRAFFIC_VIS.meshHeight, 2 * TRAFFIC.halfLength);
  }
});

it('NEONDRIFT-T135 a Daily miss breaks the wall that was hit and not the other', () => {
  const scene = new THREE.Scene();
  const renderer = new TrafficRenderer(scene);
  renderer.setDetail(false);
  const gateMesh = scene.children.find(child => child instanceof THREE.InstancedMesh && child.count === 2 * TRAFFIC.poolSize) as THREE.InstancedMesh;
  const bars = () => matrices(gateMesh).filter(({ elements }) => elements[0] > 0);
  for (const [side, narrow] of [[-1, false], [1, false], [0, false], [1, true]] as const) {
    const { game, mesh, drawn, draw } = setup(GameMode.DailySlalom);
    const gate = plant(game, ObstacleKind.Gate);
    gate.openingHalfWidth = GATE.openingHalfWidthMin;
    gate.laneOffset = narrow ? ROAD.halfWidth - gate.openingHalfWidth - JUICE.shardSize / 2 : 1;
    game.vehicle.lateral = gate.lateral + gate.laneOffset + side * gate.openingHalfWidth;
    update(game, intent, TIMESTEP);
    expect(game.lives).toBe(SLALOM.lives - Math.abs(side));
    expect(game.lastEvents.gateMissed).toBe(side !== 0);
    expect(game.lastEvents.gateThreaded).toBe(side === 0);

    const original = { ...gate };
    renderer.sync(game.traffic, game.distance);
    const intact = bars();
    expect(intact).toHaveLength(2);
    draw();
    renderer.sync(drawn.traffic, drawn.distance);
    expect(gate).toEqual(original);
    if (side === 0) {
      expect(bars()).toEqual(intact);
      expect(mesh.visible).toBe(false);
    } else {
      const struck = side === -1 ? 0 : 1;
      const remaining = bars();
      expect(remaining).toHaveLength(1);
      remaining[0].elements.forEach((value, i) => expect(value).toBeCloseTo(intact[1 - struck].elements[i]));
      const { elements } = intact[struck];
      expectShardBox(mesh, gate.kind, elements[12], elements[14], elements[0], TRAFFIC_VIS.gateHeight, 2 * GATE.halfLength);
      if (narrow) {
        for (const matrix of matrices(mesh)) expect(matrix.elements[12]).toBeCloseTo(elements[12], 6);
      }
    }
  }
});

it('NEONDRIFT-T135 what slows the car in a race breaks too', () => {
  const { game, draw, mesh } = setup(GameMode.Classic, true);
  const obstacle = plant(game, ObstacleKind.Mover);
  update(game, intent, TIMESTEP);
  expect(game.lastEvents.mpCrashed).toBe(true);
  expect(game.vehicle.speed).toBe(MP_CRASH.crashSpeed);
  expect(game.phase).toBe(Phase.Playing);
  expect(draw()[0].active).toBe(false);
  expect(obstacle.active).toBe(true);
  expectShardBox(mesh, obstacle.kind, obstacle.lateral, game.distance - obstacle.distance,
    2 * TRAFFIC.halfWidth, TRAFFIC_VIS.meshHeight, 2 * TRAFFIC.halfLength);
});

it('NEONDRIFT-T135 the pieces fall behind the car and are gone within a second', () => {
  const random = vi.spyOn(Math, 'random');
  for (const lessMotion of [false, true]) {
    for (const speed of [VEHICLE.startSpeed, VEHICLE.maxSpeedCap]) {
      const rng = new Rng(123);
      random.mockImplementation(() => rng.next());
      const { game, wrecks, mesh, draw } = setup();
      game.powerups.effects.shield = true;
      plant(game, ObstacleKind.Static);
      update(game, intent, TIMESTEP);
      draw(lessMotion);
      const frames = Math.ceil(JUICE.shardLifetime / TIMESTEP);
      const middleZ = () => mesh.position.z +
        matrices(mesh).reduce((sum, { elements }) => sum + elements[14], 0) / mesh.count;
      for (let frame = 1; frame < frames; frame++) {
        const before = middleZ();
        const distance = game.distance + frame * TIMESTEP * speed;
        const opacity = mesh.material.opacity;
        wrecks.update(TIMESTEP, distance);
        expect(mesh.position.z).toBeCloseTo((distance - game.distance) * (1 - HIT_WRECK.keepSpeed));
        expect(middleZ()).toBeGreaterThan(before);
        expect(mesh.material.opacity).toBeLessThan(opacity);

        const pieces = matrices(mesh);
        if (lessMotion) {
          const rotation = new THREE.Matrix4();
          const identity = new THREE.Matrix4();
          for (const piece of pieces) expect(rotation.extractRotation(piece).equals(identity)).toBe(true);
        }
        const drift = mesh.position.z;
        const pausedOpacity = mesh.material.opacity;
        wrecks.update(0, distance + speed);
        expect(matrices(mesh)).toEqual(pieces);
        expect(mesh.position.z).toBe(drift);
        expect(mesh.material.opacity).toBe(pausedOpacity);
      }
      wrecks.update(TIMESTEP, game.distance + frames * TIMESTEP * speed);
      expect(frames * TIMESTEP).toBeLessThan(1);
      expect(mesh.visible).toBe(false);
      expect(mesh.material.opacity).toBe(0);
      expect(mesh.position.z).toBe(0);
    }
  }
});

it('NEONDRIFT-T135 whatever can end the run is drawn', () => {
  const { game, mesh, draw } = setup();
  plant(game, ObstacleKind.Static);
  update(game, intent, TIMESTEP);
  expect(game.phase).toBe(Phase.Crashed);
  expect(draw()[0].active).toBe(true);
  expect(mesh.visible).toBe(false);

  startRun(game);
  game.powerups.effects.shield = true;
  const obstacle = plant(game, ObstacleKind.Static);
  plant(game, ObstacleKind.Ramp, 0, 1);
  update(game, intent, TIMESTEP);
  expect(game.lastEvents.rampBoosts).toBe(1);
  expect(draw().map(slot => slot.active).slice(0, 2)).toEqual([false, true]);

  game.powerups.effects.invulnTimer = TIMESTEP;
  update(game, intent, TIMESTEP);
  expect(game.phase).toBe(Phase.Playing);
  expect(game.powerups.effects.invulnTimer).toBe(0);
  expect(draw()[0].active).toBe(true);
  update(game, intent, TIMESTEP);
  expect(game.phase).toBe(Phase.Crashed);
  expect(draw()[0].active).toBe(true);

  startRun(game);
  game.powerups.effects.shield = true;
  plant(game, ObstacleKind.Static);
  update(game, intent, TIMESTEP);
  expect(draw()[0].active).toBe(false);
  expect(mesh.visible).toBe(true);
  startRun(game);
  expect(draw()[0]).toMatchObject({ active: true, id: obstacle.id });
  expect(mesh.visible).toBe(false);

  game.powerups.effects.shield = true;
  plant(game, ObstacleKind.Static);
  update(game, intent, TIMESTEP);
  draw();
  expect(mesh.visible).toBe(true);
  returnToMenu(game);
  draw();
  expect(mesh.visible).toBe(false);
});

function raceGame(distance = 0): GameState {
  const game = startRun(createGameState(123), undefined, undefined, undefined, undefined, GameMode.Classic, undefined, true);
  game.distance = distance;
  return game;
}

function expectColors(mesh: ShardMesh, kind: ObstacleKind) {
  const base = new THREE.Color(OBSTACLE_DEFS[kind].color);
  const shaded = base.clone().multiplyScalar(TRAFFIC_VIS.bodyShade);
  const color = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, color);
    const expected = i % 2 === 0 ? base : shaded;
    expect(color.r).toBeCloseTo(expected.r, 6);
    expect(color.g).toBeCloseTo(expected.g, 6);
    expect(color.b).toBeCloseTo(expected.b, 6);
  }
}

// Where the middle of the pieces lies in the world, with the player's car at z = 0.
function middleZ(mesh: ShardMesh): number {
  return mesh.position.z + matrices(mesh).reduce((sum, { elements }) => sum + elements[14], 0) / mesh.count;
}

function rivalVan(rivalDistance: number) {
  const scene = new THREE.Scene();
  const wrecks = new HitWrecks(scene, true);
  const mesh = scene.children[0] as ShardMesh;
  const rival = raceGame(rivalDistance);
  const van = plant(rival, ObstacleKind.Mover);
  update(rival, intent, TIMESTEP);
  expect(rival.lastEvents.mpCrashed).toBe(true);
  wrecks.note(rival, false);
  return { scene, wrecks, mesh, rival, van };
}

it("NEONDRIFT-T138 what the rival hits throws pieces at the rival's place", () => {
  const player = raceGame();
  for (const shield of [false, true]) {
    for (const kind of [ObstacleKind.Mover, ObstacleKind.Gate]) {
      const scene = new THREE.Scene();
      const wrecks = new HitWrecks(scene, true);
      const mesh = scene.children[0] as ShardMesh;
      const rival = raceGame(60);
      rival.powerups.effects.shield = shield;
      const obstacle = plant(rival, kind);
      if (kind === ObstacleKind.Gate) {
        obstacle.openingHalfWidth = GATE.openingHalfWidthMin;
        obstacle.laneOffset = 1;
        rival.vehicle.lateral = obstacle.lateral + obstacle.laneOffset + obstacle.openingHalfWidth + 0.5;
        rival.distance = obstacle.distance;
        // A struck wall is noticed while the rival's game protects it, as after a hit.
        rival.powerups.effects.invulnTimer = 1;
      } else {
        update(rival, intent, TIMESTEP);
        expect(rival.lastEvents.mpCrashed || rival.lastEvents.shieldBlocked).toBe(true);
      }
      wrecks.note(rival, false);
      expect(mesh.visible).toBe(true);
      expect(mesh.count).toBe(JUICE.shardCount);
      expectColors(mesh, kind);
      if (kind === ObstacleKind.Mover) {
        expectShardBox(mesh, kind, obstacle.lateral, rival.distance - obstacle.distance,
          2 * TRAFFIC.halfWidth, TRAFFIC_VIS.meshHeight, 2 * TRAFFIC.halfLength);
      }

      wrecks.update(TIMESTEP, rival.distance, player.distance);
      expect(mesh.visible).toBe(true);
      // The obstacle lies ahead of the player at -(its distance - the player's).
      expect(Math.abs(middleZ(mesh) + (obstacle.distance - player.distance))).toBeLessThan(8);
    }
  }
});

it("NEONDRIFT-T138 the rival's pieces come closer as the player drives up and fade", () => {
  const random = vi.spyOn(Math, 'random');
  const rivalSpeed = MP_CRASH.crashSpeed;
  const playerSpeed = VEHICLE.maxSpeedCap;
  for (const lessMotion of [false, true]) {
    const rng = new Rng(123);
    random.mockImplementation(() => rng.next());
    const scene = new THREE.Scene();
    const wrecks = new HitWrecks(scene, true);
    const mesh = scene.children[0] as ShardMesh;
    const rival = raceGame(60);
    plant(rival, ObstacleKind.Mover);
    update(rival, intent, TIMESTEP);
    wrecks.note(rival, lessMotion);
    const start = rival.distance;
    wrecks.update(TIMESTEP, start, 0);
    const frames = Math.ceil(JUICE.shardLifetime / TIMESTEP);
    for (let frame = 1; frame < frames - 1; frame++) {
      const before = middleZ(mesh);
      const opacity = mesh.material.opacity;
      const rivalAt = start + frame * TIMESTEP * rivalSpeed;
      const playerAt = frame * TIMESTEP * playerSpeed;
      wrecks.update(TIMESTEP, rivalAt, playerAt);
      expect(middleZ(mesh)).toBeGreaterThan(before);
      expect(mesh.material.opacity).toBeLessThan(opacity);
      const pieces = matrices(mesh);
      if (lessMotion) {
        const rotation = new THREE.Matrix4();
        const identity = new THREE.Matrix4();
        for (const piece of pieces) expect(rotation.extractRotation(piece).equals(identity)).toBe(true);
      }
      const drift = mesh.position.z;
      const still = mesh.material.opacity;
      wrecks.update(0, rivalAt + 1, playerAt + 1);
      expect(matrices(mesh)).toEqual(pieces);
      expect(mesh.position.z).toBe(drift);
      expect(mesh.material.opacity).toBe(still);
    }
    wrecks.update(TIMESTEP, start + (frames - 1) * TIMESTEP * rivalSpeed, (frames - 1) * TIMESTEP * playerSpeed);
    expect(frames * TIMESTEP).toBeLessThan(1);
    expect(mesh.visible).toBe(false);
    expect(mesh.material.opacity).toBe(0);
  }
});

it('NEONDRIFT-T138 a rival that is far away or gone shows no pieces', () => {
  const range = HIT_WRECK.rivalRange;
  // The rival ahead of the player, then behind.
  for (const [rivalAt, playerAt] of [[range - 1, 0], [range + 1, 0], [0, range - 1], [0, range + 1]]) {
    const { mesh, wrecks, rival } = rivalVan(rivalAt);
    expect(mesh.visible).toBe(true);
    wrecks.update(TIMESTEP, rival.distance, playerAt);
    expect(mesh.visible).toBe(Math.abs(rivalAt - playerAt) <= range);
    expect(mesh.material.opacity).toBeCloseTo(mesh.visible ? 1 - TIMESTEP / JUICE.shardLifetime : 0, 9);
  }

  const { mesh, wrecks, rival } = rivalVan(60);
  wrecks.update(TIMESTEP, rival.distance, 0);
  expect(mesh.visible).toBe(true);
  wrecks.clear();
  expect(mesh.visible).toBe(false);
  expect(mesh.material.opacity).toBe(0);
  expect(mesh.position.z).toBe(0);

  const again = rivalVan(60);
  again.wrecks.update(TIMESTEP, again.rival.distance, 0);
  expect(again.mesh.visible).toBe(true);
  startRun(again.rival);
  again.wrecks.note(again.rival, false);
  expect(again.mesh.visible).toBe(false);
});

it('NEONDRIFT-T138 a van that the rival hit can still be seen and hit by the player', () => {
  const rival = raceGame(60);
  const van = plant(rival, ObstacleKind.Mover);
  const player = raceGame(rival.distance - 3);
  Object.assign(player.traffic.pool[0], van);
  player.traffic.nextId = rival.traffic.nextId;
  player.vehicle.lateral = van.lateral;

  const scene = new THREE.Scene();
  const rivalWrecks = new HitWrecks(scene, true);
  update(rival, intent, TIMESTEP);
  expect(rival.lastEvents.mpCrashed).toBe(true);
  rivalWrecks.note(rival, false);
  expect((scene.children[0] as ShardMesh).visible).toBe(true);

  // The rival's wrecks never apply(), so the player's picture keeps the van.
  const drawn = new DrawnGame();
  drawn.draw(player, 1);
  expect(drawn.traffic.pool[0]).toMatchObject({ active: true, id: van.id });
  expect(van.active).toBe(true);

  for (let step = 0; step < 10 && !player.lastEvents.mpCrashed; step++) update(player, intent, TIMESTEP);
  expect(player.lastEvents.mpCrashed).toBe(true);
  expect(player.vehicle.speed).toBe(MP_CRASH.crashSpeed);
});

it('NEONDRIFT-T138 a rival that passes a van while protected throws no new pieces', () => {
  for (const shield of [false, true]) {
    const scene = new THREE.Scene();
    const wrecks = new HitWrecks(scene, true);
    const mesh = scene.children[0] as ShardMesh;
    const rival = raceGame(60);
    rival.powerups.effects.shield = shield;
    plant(rival, ObstacleKind.Mover);
    update(rival, intent, TIMESTEP);
    wrecks.note(rival, false);
    wrecks.update(TIMESTEP, rival.distance, 0);
    wrecks.update(TIMESTEP, rival.distance, 0);
    const pieces = matrices(mesh);
    const opacity = mesh.material.opacity;
    expect(rival.powerups.effects.invulnTimer).toBeGreaterThan(0);

    // Its protection lets it drive through a second van, and nothing is hit.
    plant(rival, ObstacleKind.Mover, 0, 1);
    update(rival, intent, TIMESTEP);
    expect(rival.lastEvents.mpCrashed).toBe(false);
    expect(rival.powerups.effects.invulnTimer).toBeGreaterThan(0);
    wrecks.note(rival, false);
    expect(matrices(mesh)).toEqual(pieces);
    expect(mesh.material.opacity).toBe(opacity);
  }
});
