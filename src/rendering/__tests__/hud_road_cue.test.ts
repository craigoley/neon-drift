// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { HUD } from '../HUD';
import { createGameState, Phase, startRun } from '../../game/GameState';
import { CSS_PALETTE, ROAD_CUE } from '../../utils/constants';

it('NEONDRIFT-T23 the HUD road cue reads HEAVY TRAFFIC AHEAD and CLEAR ROAD', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const cue = parent.querySelector<HTMLElement>('.hud-roadcue')!;
  const game = startRun(createGameState(42));
  const best = { distance: 0, score: 0 };
  hud.sync(game, best);
  expect(cue.style.opacity).toBe('0');

  hud.showRoadCue('heavy');
  expect(cue.textContent).toBe('HEAVY TRAFFIC AHEAD');
  expect(cue.dataset.cue).toBe('heavy');
  const accent = document.createElement('span');
  accent.style.color = CSS_PALETTE.accent;
  expect(cue.style.color).toBe(accent.style.color);

  const cancel = vi.fn();
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options, cancel }));
  Object.defineProperty(cue, 'animate', { value: animate });
  hud.showRoadCue('clear');
  expect(cue.textContent).toBe('CLEAR ROAD');
  expect(cue.dataset.cue).toBe('clear');
  expect(cue.style.color).toBe('');
  expect(parent.querySelectorAll('.hud-roadcue')).toHaveLength(1);
  expect(animate.mock.calls[0][1].duration).toBe(ROAD_CUE.showMs);
  expect(animate.mock.calls[0][0].every((frame) => frame.opacity !== undefined && frame.transform === undefined)).toBe(true);

  game.phase = Phase.Crashed;
  hud.sync(game, best);
  expect(cue.style.display).toBe('none');
  expect(cancel).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T24 the HUD road cue reads THREAD THE GAP in the danger orange', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const cue = parent.querySelector<HTMLElement>('.hud-roadcue')!;
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options }));
  Object.defineProperty(cue, 'animate', { value: animate });

  hud.showRoadCue('gate');

  expect(cue.textContent).toBe('THREAD THE GAP');
  expect(cue.dataset.cue).toBe('gate');
  const accent = document.createElement('span');
  accent.style.color = CSS_PALETTE.accent;
  expect(cue.style.color).toBe(accent.style.color);
  const [frames, options] = animate.mock.calls[0];
  expect(options.duration).toBe(ROAD_CUE.showMs);
  expect(frames.every((frame) => frame.opacity !== undefined && frame.transform === undefined)).toBe(true);
});
