/**
 * BotRace (local vs-Computer) — end-to-end determinism + the anti-rubber-band
 * guarantee. A bot race is two GameStates on the same seed stepped at the fixed
 * timestep; the bot's intents come from botIntent (seeded, no player input), so the
 * whole race is reproducible AND the bot is provably independent of the player.
 */
import { describe, expect, it } from 'vitest';
import { BotRace } from '../BotRace';
import { createGameState, pause, resume } from '../../game/GameState';
import { createIntent, type InputIntent } from '../../game/Input';
import { BOT_DIFFICULTY, MP_RACE, RACE_START, TIMESTEP, VEHICLE } from '../../utils/constants';
import type { RaceView } from '../RaceHud';

const SEED = 99;

function runRace(seed: number, playerSteer: (t: number) => number, ticks: number) {
  const player = createGameState(seed);
  let last: RaceView | null = null;
  const race = new BotRace(BOT_DIFFICULTY.medium, { onRaceState: (v) => (last = v) });
  race.begin(player, seed, 'pulse', 'vapor');
  const botDist: number[] = [];
  const playerLat: number[] = [];
  for (let t = 0; t < ticks && !(last as RaceView | null)?.finished; t++) {
    const intent: InputIntent = createIntent();
    intent.steer = playerSteer(t);
    race.tick(intent, TIMESTEP);
    botDist.push(race.rivalGame!.distance);
    playerLat.push(player.vehicle.lateral);
  }
  return { last: last as RaceView | null, botDist, playerLat, playerDist: player.distance };
}

describe('BotRace — deterministic / replayable', () => {
  it('same seed + same player inputs → byte-identical race', () => {
    const a = runRace(SEED, () => 0, 600);
    const b = runRace(SEED, () => 0, 600);
    expect(a.botDist).toEqual(b.botDist);
    expect(a.playerDist).toBe(b.playerDist);
    expect(a.last?.localDistance).toBe(b.last?.localDistance);
    expect(a.last?.rivalDistance).toBe(b.last?.rivalDistance);
  });
});

describe('BotRace — anti-rubber-band (the bot ignores the player)', () => {
  it('the bot drives identically no matter how the player drives', () => {
    const cruise = runRace(SEED, () => 0, 600); // player holds centre
    const erratic = runRace(SEED, (t) => Math.sin(t * 0.3), 600); // player swerves
    // The player genuinely drove differently (different lateral trajectory)…
    expect(erratic.playerLat).not.toEqual(cruise.playerLat);
    // …yet the bot's trajectory is byte-identical — the player is not one of its inputs.
    expect(erratic.botDist).toEqual(cruise.botDist);
  });
});

it('NEONDRIFT-T117 a computer race calls back before each step and says how far the next one is', () => {
  const game = createGameState(SEED);
  const race = new BotRace(BOT_DIFFICULTY.medium);
  const intent = createIntent();
  const picture = 1 / 144;
  race.begin(game, SEED, 'pulse', 'vapor', RACE_START.countFrom);
  const rival = race.rivalGame!;
  const samples: number[][] = [];
  const beforeStep = () => { samples.push([game.distance, rival.distance]); };

  expect(race.stepShare()).toBe(1);
  race.tick(intent, picture, beforeStep);
  expect(race.stepShare()).toBe(1);
  race.tick(intent, RACE_START.countFrom * RACE_START.stepMs / 1000, beforeStep);
  expect(samples).toEqual([]);
  expect(game.distance).toBe(0);
  expect(rival.distance).toBe(0);
  expect(race.stepShare()).toBe(0);

  for (let frame = 1; frame <= 8; frame++) {
    const before = [game.distance, rival.distance];
    const count = samples.length;
    race.tick(intent, picture, beforeStep);
    const steps = Math.floor(frame * picture / TIMESTEP);
    expect(samples).toHaveLength(steps);
    if (steps > count) expect(samples[count]).toEqual(before);
    expect(race.stepShare()).toBeCloseTo(frame * picture / TIMESTEP - steps, 10);
  }

  const count = samples.length;
  pause(game);
  race.tick(intent, TIMESTEP, beforeStep);
  expect(race.stepShare()).toBe(1);
  expect(samples).toHaveLength(count);
  resume(game);
  const before = [game.distance, rival.distance];
  race.tick(intent, 2 * TIMESTEP, beforeStep);
  expect(samples).toHaveLength(count + 2);
  expect(samples[count]).toEqual(before);
  expect(samples[count + 1][0]).toBeGreaterThan(before[0]);
  expect(samples[count + 1][1]).toBeGreaterThan(before[1]);
  expect(samples[count + 1][0]).toBeLessThan(game.distance);
  expect(samples[count + 1][1]).toBeLessThan(rival.distance);

  game.distance = MP_RACE.finishDistance - VEHICLE.startSpeed * TIMESTEP / 2;
  race.tick(intent, TIMESTEP, beforeStep);
  expect(game.distance).toBeGreaterThanOrEqual(MP_RACE.finishDistance);
  expect(race.stepShare()).toBe(1);
  race.tick(intent, TIMESTEP, beforeStep);
  expect(samples).toHaveLength(count + 3);
});
