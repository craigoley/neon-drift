// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createGameState, GameMode, type GameState, pause, Phase, resume, returnToMenu, startRun } from '../../game/GameState';
import { grantPowerup } from '../../game/Powerups';
import { integrateScore, registerNearMiss } from '../../game/Scoring';
import { threadGate } from '../../game/SlalomScore';
import { cssHex, CSS_PALETTE, OBSTACLE_DEFS, ObstacleKind, PowerupKind, ROAD_CUE } from '../../utils/constants';
import { HUD } from '../HUD';

const best = { distance: 0, score: 0 };

function setup() {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const cue = parent.querySelector<HTMLElement>('.hud-roadcue')!;
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const animation = {
      frames,
      options,
      playState: 'running' as AnimationPlayState,
      cancel: vi.fn(() => { animation.playState = 'idle'; }),
    };
    return animation;
  });
  Object.defineProperty(cue, 'animate', { value: animate });
  return { hud, cue, animate };
}

function placeRamp(game: GameState) {
  const ramp = game.traffic.pool.find((obstacle) => !obstacle.active)!;
  Object.assign(ramp, {
    active: true,
    kind: ObstacleKind.Ramp,
    distance: game.distance + ROAD_CUE.rampLookahead,
  });
  return ramp;
}

it('NEONDRIFT-T75 the first ramp says to drive over it and the line fades out', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  const ramp = placeRamp(game);
  hud.sync(game, best);
  hud.sync(game, best);

  expect(cue.textContent).toBe('RAMP · DRIVE OVER IT');
  expect(cue.dataset.cue).toBe('ramp');
  const swatch = document.createElement('span');
  swatch.style.color = cssHex(OBSTACLE_DEFS[ObstacleKind.Ramp].color);
  expect(cue.style.color).toBe(swatch.style.color);
  expect(animate).toHaveBeenCalledOnce();
  const [frames, options] = animate.mock.calls[0];
  expect(frames.at(-1)).toEqual({ opacity: 0 });
  expect(frames.every((frame) => frame.opacity !== undefined && frame.transform === undefined)).toBe(true);
  expect(options.duration).toBe(ROAD_CUE.showMs);

  animate.mock.results[0].value.playState = 'finished';
  game.distance = ramp.distance;
  placeRamp(game);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();

  hud.sync(returnToMenu(game), best);
  startRun(game);
  placeRamp(game);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T75 a ramp line cut short by a road warning comes back with the next ramp', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  const ramp = placeRamp(game);
  hud.sync(game, best);

  hud.showRoadCue('heavy');
  expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
  expect(cue.textContent).toBe('HEAVY TRAFFIC AHEAD');
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(2);

  game.distance = ramp.distance;
  animate.mock.results[1].value.playState = 'finished';
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(2);
  placeRamp(game);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('ramp');
  expect(animate).toHaveBeenCalledTimes(3);

  hud.sync(pause(game), best);
  expect(animate.mock.results[2].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
  hud.sync(resume(game), best);
  expect(animate).toHaveBeenCalledTimes(4);

  game.phase = Phase.Crashed;
  hud.sync(game, best);
  expect(animate.mock.results[3].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
  startRun(game);
  placeRamp(game);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(5);

  hud.sync(returnToMenu(game), best);
  expect(animate.mock.results[4].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
});

it('NEONDRIFT-T75 a ramp is told before a pickup and the pickup follows', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  placeRamp(game);
  grantPowerup(game.powerups.effects, PowerupKind.Shield);
  hud.sync(game, best);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('ramp');
  expect(animate).toHaveBeenCalledOnce();

  animate.mock.results[0].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('pickup');
  expect(cue.textContent).toBe('SHIELD · SURVIVES ONE HIT');
  expect(animate).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T75 a ramp says nothing in a race or in a Daily run', () => {
  const { hud, cue, animate } = setup();
  for (const [mode, mpRace] of [[GameMode.Classic, true], [GameMode.DailySlalom, false]] as const) {
    const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, mode, undefined, mpRace);
    placeRamp(game);
    hud.sync(game, best);
    expect(cue.textContent).toBe('');
    expect(animate).not.toHaveBeenCalled();
  }
});

it('NEONDRIFT-T116 the first close pass says what it earns and the line fades out', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  hud.sync(game, best);
  expect(cue.textContent).toBe('');
  expect(animate).not.toHaveBeenCalled();

  registerNearMiss(game.score);
  hud.sync(game, best);
  hud.sync(game, best);

  expect(cue.textContent).toBe('CLOSE PASS · MORE POINTS');
  expect(cue.dataset.cue).toBe('closePass');
  const swatch = document.createElement('span');
  swatch.style.color = CSS_PALETTE.cyan;
  expect(cue.style.color).toBe(swatch.style.color);
  expect(animate).toHaveBeenCalledOnce();
  const [frames, options] = animate.mock.calls[0];
  expect(frames.at(-1)).toEqual({ opacity: 0 });
  expect(frames.every((frame) => Object.keys(frame).every((key) => key === 'opacity' || key === 'offset'))).toBe(true);
  expect(options.duration).toBe(ROAD_CUE.showMs);

  animate.mock.results[0].value.playState = 'finished';
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();
  registerNearMiss(game.score);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();

  hud.sync(returnToMenu(game), best);
  startRun(game);
  registerNearMiss(game.score);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T116 a close-pass line cut short by a road warning comes back', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  registerNearMiss(game.score);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('closePass');

  hud.showRoadCue('heavy');
  expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
  expect(cue.textContent).toBe('HEAVY TRAFFIC AHEAD');
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(2);

  animate.mock.results[1].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('closePass');
  expect(animate).toHaveBeenCalledTimes(3);

  hud.showRoadCue('clear');
  integrateScore(game.score, game.vehicle.speed, game.score.comboTimer);
  animate.mock.results[3].value.playState = 'finished';
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(4);

  registerNearMiss(game.score);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('closePass');
  expect(animate).toHaveBeenCalledTimes(5);

  hud.sync(pause(game), best);
  expect(animate.mock.results[4].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
  hud.sync(resume(game), best);
  expect(cue.dataset.cue).toBe('closePass');
  expect(animate).toHaveBeenCalledTimes(6);
});

it('NEONDRIFT-T116 a close pass is told after a ramp and before a pickup', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  placeRamp(game);
  registerNearMiss(game.score);
  grantPowerup(game.powerups.effects, PowerupKind.Shield);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('ramp');
  expect(animate).toHaveBeenCalledOnce();

  animate.mock.results[0].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('closePass');
  expect(animate).toHaveBeenCalledTimes(2);

  animate.mock.results[1].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('pickup');
  expect(cue.textContent).toBe('SHIELD · SURVIVES ONE HIT');
  expect(animate).toHaveBeenCalledTimes(3);
});

it('NEONDRIFT-T116 a close pass says nothing in a race or in a Daily run', () => {
  for (const [mode, mpRace] of [[GameMode.Classic, true], [GameMode.DailySlalom, false]] as const) {
    const { hud, cue, animate } = setup();
    const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, mode, undefined, mpRace);
    registerNearMiss(game.score);
    hud.sync(game, best);
    expect(cue.textContent).toBe('');
    expect(animate).not.toHaveBeenCalled();
  }
});

it('NEONDRIFT-T125 the first gate of a Daily run says that the middle earns more and the line fades out', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  hud.sync(game, best);
  expect(cue.textContent).toBe('');
  expect(animate).not.toHaveBeenCalled();

  threadGate(game.slalomScore, 0.5);
  hud.sync(game, best);
  hud.sync(game, best);

  expect(cue.textContent).toBe('AIM CENTER · MORE POINTS');
  expect(cue.dataset.cue).toBe('gateCenter');
  const swatch = document.createElement('span');
  swatch.style.color = CSS_PALETTE.cyan;
  expect(cue.style.color).toBe(swatch.style.color);
  expect(animate).toHaveBeenCalledOnce();
  const [frames, options] = animate.mock.calls[0];
  expect(frames.at(-1)).toEqual({ opacity: 0 });
  expect(frames.every((frame) => Object.keys(frame).every((key) => key === 'opacity' || key === 'offset'))).toBe(true);
  expect(options.duration).toBe(ROAD_CUE.showMs);

  animate.mock.results[0].value.playState = 'finished';
  threadGate(game.slalomScore, 0.5);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();

  hud.sync(returnToMenu(game), best);
  startRun(game, undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  threadGate(game.slalomScore, 0.5);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T125 a line about the middle that a pause cuts short comes back', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  threadGate(game.slalomScore, 0.5);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('gateCenter');
  expect(animate).toHaveBeenCalledOnce();

  hud.sync(pause(game), best);
  expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');

  hud.sync(resume(game), best);
  expect(animate).toHaveBeenCalledTimes(2);
  expect(cue.dataset.cue).toBe('gateCenter');
  expect(cue.style.display).toBe('');

  game.phase = Phase.Crashed;
  hud.sync(game, best);
  expect(animate.mock.results[1].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');

  startRun(game, undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(2);
  threadGate(game.slalomScore, 0.5);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(3);
  expect(cue.dataset.cue).toBe('gateCenter');

  hud.sync(returnToMenu(game), best);
  expect(animate.mock.results[2].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
});

it('NEONDRIFT-T125 the middle is told before a pickup and the pickup follows', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  threadGate(game.slalomScore, 0.5);
  grantPowerup(game.powerups.effects, PowerupKind.Shield);
  hud.sync(game, best);
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('gateCenter');
  expect(animate).toHaveBeenCalledOnce();

  animate.mock.results[0].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.dataset.cue).toBe('pickup');
  expect(cue.textContent).toBe('SHIELD · SURVIVES ONE HIT');
  expect(animate).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T125 a gate says nothing about its middle in Classic or in a race', () => {
  for (const [mode, mpRace] of [[GameMode.Classic, false], [GameMode.DailySlalom, true]] as const) {
    const { hud, cue, animate } = setup();
    const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, mode, undefined, mpRace);
    threadGate(game.slalomScore, 0.5);
    hud.sync(game, best);
    expect(cue.textContent).toBe('');
    expect(animate).not.toHaveBeenCalled();
  }
});
