// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createGameState, GameMode, pause, resume, returnToMenu, startRun } from '../../game/GameState';
import { grantPowerup } from '../../game/Powerups';
import { cssHex, POWERUP_DEFS, POWERUP_ORDER, PowerupKind, ROAD_CUE } from '../../utils/constants';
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
  return { parent, hud, cue, animate };
}

it('NEONDRIFT-T62 the first pickup of each kind says what it does', () => {
  const copy = {
    [PowerupKind.Shield]: 'SHIELD · SURVIVES ONE HIT',
    [PowerupKind.SlowMo]: 'SLOW-MO · PRESS SPACE',
    [PowerupKind.ScoreBoost]: 'SCORE ×2 · DOUBLE POINTS',
    [PowerupKind.Magnet]: 'MAGNET · PULLS POWERUPS',
  };
  for (const kind of POWERUP_ORDER) {
    const { hud, cue, animate } = setup();
    const game = startRun(createGameState(42));
    grantPowerup(game.powerups.effects, kind);
    hud.sync(game, best);
    hud.sync(game, best);

    expect(cue.textContent).toBe(copy[kind]);
    expect(cue.dataset.cue).toBe('pickup');
    const swatch = document.createElement('span');
    swatch.style.color = cssHex(POWERUP_DEFS[kind].color);
    expect(cue.style.color).toBe(swatch.style.color);
    expect(animate).toHaveBeenCalledOnce();
    const [frames, options] = animate.mock.calls[0];
    expect(frames.at(-1)?.opacity).toBe(0);
    expect(frames.every((frame) => frame.opacity !== undefined && frame.transform === undefined)).toBe(true);
    expect(options.duration).toBe(ROAD_CUE.showMs);

    animate.mock.results[0].value.playState = 'finished';
    hud.sync(returnToMenu(game), best);
    expect(cue.style.display).toBe('none');
    startRun(game);
    grantPowerup(game.powerups.effects, kind);
    hud.sync(game, best);
    expect(animate).toHaveBeenCalledOnce();
  }
});

it('NEONDRIFT-T62 the slow-mo hint names the control the player has', () => {
  for (const touch of [false, true]) {
    const { parent, hud, cue } = setup();
    if (touch) {
      const button = document.createElement('button');
      button.className = 'touch-slowmo';
      parent.appendChild(button);
    }
    const game = startRun(createGameState(42));
    grantPowerup(game.powerups.effects, PowerupKind.SlowMo);
    hud.sync(game, best);
    expect(cue.textContent).toBe(touch ? 'SLOW-MO · TAP THE BUTTON' : 'SLOW-MO · PRESS SPACE');
  }
});

it('NEONDRIFT-T62 two pickups at once are told one after the other', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  grantPowerup(game.powerups.effects, PowerupKind.Magnet);
  grantPowerup(game.powerups.effects, PowerupKind.Shield);

  hud.sync(game, best);
  expect(cue.textContent).toBe('SHIELD · SURVIVES ONE HIT');
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledOnce();

  animate.mock.results[0].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.textContent).toBe('MAGNET · PULLS POWERUPS');
  expect(animate).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T62 a hint cut short by a road warning comes back', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42));
  grantPowerup(game.powerups.effects, PowerupKind.Magnet);

  hud.sync(game, best);
  expect(cue.textContent).toBe('MAGNET · PULLS POWERUPS');
  const hint = animate.mock.results[0].value;

  hud.showRoadCue('heavy');
  expect(hint.cancel).toHaveBeenCalledOnce();
  expect(cue.textContent).toBe('HEAVY TRAFFIC AHEAD');
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(2);

  animate.mock.results[1].value.playState = 'finished';
  hud.sync(game, best);
  expect(cue.textContent).toBe('MAGNET · PULLS POWERUPS');
  expect(animate).toHaveBeenCalledTimes(3);

  hud.sync(pause(game), best);
  expect(animate.mock.results[2].value.cancel).toHaveBeenCalledOnce();
  expect(cue.style.display).toBe('none');
  hud.sync(resume(game), best);
  expect(cue.textContent).toBe('MAGNET · PULLS POWERUPS');
  expect(cue.style.display).toBe('');
  expect(animate).toHaveBeenCalledTimes(4);

  hud.sync(returnToMenu(game), best);
  expect(animate.mock.results[3].value.cancel).toHaveBeenCalledOnce();
  startRun(game);
  hud.sync(game, best);
  expect(animate).toHaveBeenCalledTimes(4);
  grantPowerup(game.powerups.effects, PowerupKind.Magnet);
  hud.sync(game, best);
  expect(cue.textContent).toBe('MAGNET · PULLS POWERUPS');
  expect(animate).toHaveBeenCalledTimes(5);
});

it('NEONDRIFT-T62 the x2 pickup says nothing in a Daily run', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, GameMode.DailySlalom);
  grantPowerup(game.powerups.effects, PowerupKind.ScoreBoost);
  hud.sync(game, best);
  expect(animate).not.toHaveBeenCalled();

  startRun(game);
  grantPowerup(game.powerups.effects, PowerupKind.ScoreBoost);
  hud.sync(game, best);
  expect(cue.textContent).toBe('SCORE ×2 · DOUBLE POINTS');
  expect(animate).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T62 no pickup is explained during a race', () => {
  const { hud, cue, animate } = setup();
  const game = startRun(createGameState(42), undefined, undefined, undefined, undefined, GameMode.Classic, undefined, true);
  for (const kind of POWERUP_ORDER) grantPowerup(game.powerups.effects, kind);

  hud.sync(game, best);
  expect(animate).not.toHaveBeenCalled();
  expect(cue.textContent).toBe('');
});
