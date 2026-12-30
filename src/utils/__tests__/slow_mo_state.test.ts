import { expect, it } from 'vitest';
import { createGameState, startRun } from '../../game/GameState';
import { collectPickups, deploySlowMo, tickEffects } from '../../game/Powerups';
import { POWERUP_DEFS, PowerupKind, TIMESTEP } from '../constants';
import { slowMoStarted, slowMoState } from '../slowMoState';

function collectSlowMo(game: ReturnType<typeof createGameState>): void {
  const pickup = game.powerups.pool[0];
  pickup.active = true;
  pickup.kind = PowerupKind.SlowMo;
  pickup.lateral = game.vehicle.lateral;
  pickup.distance = game.distance;
  collectPickups(game.powerups, game.vehicle.lateral, game.distance, game.lastEvents);
}

it('NEONDRIFT-T61 the slow-mo state follows the bank and the timer', () => {
  const game = startRun(createGameState());
  const { effects } = game.powerups;
  expect(slowMoState(effects)).toBe('empty');

  collectSlowMo(game);
  collectSlowMo(game);
  expect(slowMoState(effects)).toBe('ready');

  deploySlowMo(effects);
  expect(slowMoState(effects)).toBe('running');
  tickEffects(effects, POWERUP_DEFS.slowmo.duration);
  expect(slowMoState(effects)).toBe('ready');

  deploySlowMo(effects);
  expect(slowMoState(effects)).toBe('running');
  tickEffects(effects, POWERUP_DEFS.slowmo.duration);
  expect(slowMoState(effects)).toBe('empty');
});

it('NEONDRIFT-T61 slow-mo starts once for each charge spent', () => {
  const game = startRun(createGameState());
  const { effects } = game.powerups;
  function press(): boolean {
    const before = effects.slowMoTimer;
    deploySlowMo(effects);
    tickEffects(effects, TIMESTEP);
    return slowMoStarted(before, effects.slowMoTimer);
  }

  expect(press()).toBe(false);
  collectSlowMo(game);
  collectSlowMo(game);
  expect(press()).toBe(true);
  expect(press()).toBe(false);
  while (effects.slowMoTimer > 0) {
    const before = effects.slowMoTimer;
    tickEffects(effects, TIMESTEP);
    expect(slowMoStarted(before, effects.slowMoTimer)).toBe(false);
  }

  expect(press()).toBe(true);
  expect(slowMoStarted(effects.slowMoTimer, effects.slowMoTimer)).toBe(false);
  startRun(game);
  expect(slowMoStarted(effects.slowMoTimer, game.powerups.effects.slowMoTimer)).toBe(false);
});
