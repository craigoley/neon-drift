// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { BotRace } from '../BotRace';
import { mountBotRaceUI } from '../BotRaceUI';
import { mountMpRaceUI } from '../MpRaceUI';
import { createGameState, pause, resume } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { BOT_DIFFICULTY, TIMESTEP } from '../../utils/constants';

const SEED = 99;

afterEach(() => document.body.replaceChildren());

it('NEONDRIFT-T35 a paused race holds the rival and then gives the same race as one never paused', () => {
  const player = createGameState(SEED);
  const controlPlayer = createGameState(SEED);
  const race = new BotRace(BOT_DIFFICULTY.hard);
  const controlRace = new BotRace(BOT_DIFFICULTY.hard);
  race.begin(player, SEED, 'pulse', 'vapor');
  controlRace.begin(controlPlayer, SEED, 'pulse', 'vapor');
  const rival = race.rivalGame!;
  const controlRival = controlRace.rivalGame!;
  const tickBoth = (dt: number) => {
    race.tick(createIntent(), dt);
    controlRace.tick(createIntent(), dt);
  };

  for (let i = 0; i < 60; i++) tickBoth(TIMESTEP);
  tickBoth(TIMESTEP / 2);
  const playerAtPause = player.distance;
  const rivalAtPause = rival.distance;
  pause(player);
  for (let i = 0; i < 120; i++) race.tick(createIntent(), TIMESTEP);
  expect(player.distance).toBe(playerAtPause);
  expect(rival.distance).toBe(rivalAtPause);

  resume(player);
  tickBoth(TIMESTEP / 2);
  expect(player.distance).toBeGreaterThan(playerAtPause);
  expect(rival.distance).toBeGreaterThan(rivalAtPause);
  for (let i = 0; i < 120; i++) tickBoth(TIMESTEP);
  expect(player.distance).toBe(controlPlayer.distance);
  expect(rival.distance).toBe(controlRival.distance);
});

it('NEONDRIFT-T35 quitting a VS Computer race stops it, clears its HUD and reports no result', () => {
  const game = createGameState(SEED);
  const onRacing = vi.fn<(race: BotRace) => void>();
  const onLeaveRace = vi.fn();
  const onResult = vi.fn();
  const leave = mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => SEED,
    onRacing,
    onResult,
    onLeaveRace,
    onExit: vi.fn(),
  });
  const hard = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'HARD')!;
  hard.click();
  const [race] = onRacing.mock.calls[0];
  expect(race.isRacing).toBe(true);
  pause(game);

  leave();
  expect(race.isRacing).toBe(false);
  resume(game);
  const rival = race.rivalGame!;
  const rivalAtQuit = rival.distance;
  race.tick(createIntent(), TIMESTEP);
  expect(rival.distance).toBe(rivalAtQuit);
  expect(document.querySelector('.race-hud, .race-progress, .race-toast, .race-result, .bot-race-strip')).toBeNull();
  expect(onLeaveRace).toHaveBeenCalledTimes(1);
  expect(onResult).not.toHaveBeenCalled();
});

it('NEONDRIFT-T35 quitting a 2P race clears its HUD and leaves once', () => {
  const onLeaveRace = vi.fn();
  const onResult = vi.fn();
  const leave = mountMpRaceUI(document.body, {
    game: createGameState(SEED),
    localCarId: 'pulse',
    onRacing: vi.fn(),
    onResult,
    onLeaveRace,
    onExit: vi.fn(),
  });
  const hud = '.race-hud, .race-progress, .race-toast, .race-result, .mp-race-strip';
  expect(document.querySelectorAll(hud)).toHaveLength(5);

  leave();
  expect(document.querySelector(hud)).toBeNull();
  expect(onLeaveRace).toHaveBeenCalledTimes(1);
  expect(onResult).not.toHaveBeenCalled();
});

it('NEONDRIFT-T70 leaving closes a picker or lobby with no race yet', () => {
  const hud = '.race-hud, .race-progress, .race-toast, .race-result, .bot-race-strip, .mp-race-strip';
  for (const [mount, panel] of [
    [mountBotRaceUI, '.bot-race-ui'],
    [mountMpRaceUI, '.mp-race-ui'],
  ] as const) {
    const onLeaveRace = vi.fn();
    const onRacing = vi.fn();
    const onResult = vi.fn();
    const leave = mount(document.body, {
      game: createGameState(SEED),
      localCarId: 'pulse',
      botCarId: 'vapor',
      makeSeed: () => SEED,
      onRacing,
      onResult,
      onLeaveRace,
      onExit: vi.fn(),
    });
    expect(document.querySelector(panel)).not.toBeNull();
    expect(document.querySelectorAll(hud)).toHaveLength(5);

    leave();
    expect(document.querySelector(panel)).toBeNull();
    expect(document.querySelector(hud)).toBeNull();
    expect(onLeaveRace).toHaveBeenCalledOnce();
    expect(onRacing).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  }
});
