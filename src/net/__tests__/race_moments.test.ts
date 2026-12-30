import { expect, it } from 'vitest';
import { createGameState, GameMode, pause, resume, startRun, update } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { BOT_DIFFICULTY, handlingFor, MP_RACE, scoringFor, slowMoFor, TIMESTEP } from '../../utils/constants';
import { BotRace } from '../BotRace';
import type { RaceMoments } from '../raceMoments';

const SEED = 18;
const PLAYER_CAR = 'pulse';
const RIVAL_CAR = 'vapor';
const TICK_DT = 2 * TIMESTEP;
const EMPTY: RaceMoments = {
  nearMisses: 0,
  nearMissClosest: Infinity,
  collected: null,
  shieldBlocked: false,
  rampBoosts: 0,
};

function scriptedIntent(tick: number) {
  const intent = createIntent();
  intent.steer = Math.sin(tick * 0.08);
  return intent;
}

it('NEONDRIFT-T39 a race tick reports the close passes, pickups, ramps and shield saves of the player', () => {
  const game = createGameState(SEED);
  const race = new BotRace(BOT_DIFFICULTY.medium);
  race.begin(game, SEED, PLAYER_CAR, RIVAL_CAR);
  const reference = startRun(
    createGameState(SEED), handlingFor(PLAYER_CAR), 0, SEED, scoringFor(PLAYER_CAR),
    GameMode.Classic, slowMoFor(PLAYER_CAR), true,
  );
  const reused = race.tick(createIntent(), 0);
  const seen = { closePass: false, pickup: false, ramp: false, shieldSave: false };

  // This course and steering produce all four moments, including on first sub-steps.
  for (let tick = 0; tick < 600; tick++) {
    const expected = { ...EMPTY };
    const intent = scriptedIntent(tick);
    for (let step = 0; step < 2; step++) {
      update(reference, intent, TIMESTEP);
      const events = reference.lastEvents;
      expected.nearMisses += events.nearMisses;
      expected.nearMissClosest = Math.min(expected.nearMissClosest, events.nearMissClosest ?? Infinity);
      expected.collected = events.collected ?? expected.collected;
      expected.shieldBlocked ||= events.shieldBlocked === true;
      expected.rampBoosts += events.rampBoosts ?? 0;
    }
    const moments = race.tick(scriptedIntent(tick), TICK_DT);
    expect(moments, `race tick ${tick}`).toEqual(expected);
    expect(moments).toBe(reused);
    seen.closePass ||= moments.nearMisses > 0;
    seen.pickup ||= moments.collected !== null;
    seen.ramp ||= moments.rampBoosts > 0;
    seen.shieldSave ||= moments.shieldBlocked;
  }
  expect(seen).toEqual({ closePass: true, pickup: true, ramp: true, shieldSave: true });
});

it('NEONDRIFT-T39 a paused or finished race reports no moments', () => {
  const game = createGameState(SEED);
  let finished = false;
  const race = new BotRace(BOT_DIFFICULTY.medium, { onRaceState: (view) => { finished = view.finished; } });
  race.begin(game, SEED, PLAYER_CAR, RIVAL_CAR);
  const tickRace = (tick: number) => race.tick(scriptedIntent(tick), TICK_DT);

  const pauseAfter = 257; // The player's first close pass.
  for (let tick = 0; tick < pauseAfter; tick++) tickRace(tick);
  expect(tickRace(pauseAfter).nearMisses).toBeGreaterThan(0);
  pause(game);
  expect(tickRace(pauseAfter + 1)).toEqual(EMPTY);
  resume(game);

  // Have the rival finish on the same sub-step as another player close pass.
  const finishOn = 431;
  for (let tick = pauseAfter + 1; tick < finishOn; tick++) tickRace(tick);
  expect(finished).toBe(false);
  race.rivalGame!.distance = MP_RACE.finishDistance;
  expect(tickRace(finishOn).nearMisses).toBeGreaterThan(0);
  expect(finished).toBe(true);
  expect(tickRace(finishOn + 1)).toEqual(EMPTY);
});
