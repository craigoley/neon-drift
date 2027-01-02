// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { HUD } from '../HUD';
import { createGameState, Phase, startRun } from '../../game/GameState';
import { CSS_PALETTE, JUICE, ROAD_CUE } from '../../utils/constants';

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

it('NEONDRIFT-T139 the HUD says ZIGZAG AHEAD and FOLLOW THE CURVE and the line fades out', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const cue = parent.querySelector<HTMLElement>('.hud-roadcue')!;
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options, cancel: vi.fn() }));
  Object.defineProperty(cue, 'animate', { value: animate });
  const accent = document.createElement('span');
  accent.style.color = CSS_PALETTE.accent;

  hud.showRoadCue('zigzag');
  expect(cue.textContent).toBe('ZIGZAG AHEAD');
  expect(cue.dataset.cue).toBe('zigzag');
  expect(cue.style.color).toBe(accent.style.color);

  hud.showRoadCue('weave');
  expect(cue.textContent).toBe('FOLLOW THE CURVE');
  expect(cue.dataset.cue).toBe('weave');
  expect(cue.style.color).toBe('');

  expect(animate).toHaveBeenCalledTimes(2);
  for (const [frames, options] of animate.mock.calls) {
    expect(options.duration).toBe(ROAD_CUE.showMs);
    expect(frames.every((frame) => frame.opacity !== undefined && frame.transform === undefined)).toBe(true);
    expect(frames.at(-1)?.opacity).toBe(0);
  }
});

it('NEONDRIFT-T26 the close-pass line sits under the powerup chips in one column', () => {
  const parent = document.createElement('div');
  new HUD(parent);
  const messages = parent.querySelector('.hud-messages')!;
  const classes = ['hud-powerups', 'hud-nearmiss', 'hud-toast', 'hud-roadcue'];

  expect(messages).not.toBeNull();
  expect(Array.from(messages.children, (child) => child.className)).toEqual(classes);
  for (const className of classes) {
    expect(parent.querySelectorAll(`.${className}`)).toHaveLength(1);
  }
});

it('NEONDRIFT-T26 a new callout replaces the one still showing and fades out', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const callout = parent.querySelector<HTMLElement>('.hud-nearmiss')!;
  const cancel = vi.fn();
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options, cancel: vi.fn() }));
  animate.mockImplementationOnce((frames, options) => ({ frames, options, cancel }));
  Object.defineProperty(callout, 'animate', { value: animate });

  hud.showNearMiss('CLEAN x3');
  expect(callout.textContent).toBe('CLEAN x3');
  hud.showNearMiss('MISS · 2 LEFT');

  expect(cancel).toHaveBeenCalledOnce();
  expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(animate.mock.invocationCallOrder[1]);
  expect(callout.textContent).toBe('MISS · 2 LEFT');
  const [frames, options] = animate.mock.calls[1];
  expect(frames.at(-1)?.opacity).toBe(0);
  expect(options.duration).toBe(JUICE.nearMissCalloutMs);
  expect(frames.map((frame) => frame.transform).join(' ')).not.toContain('-50%');
});

it('NEONDRIFT-T26 a close-pass callout leaves when the run ends', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const callout = parent.querySelector<HTMLElement>('.hud-nearmiss')!;
  const game = startRun(createGameState(42));
  const best = { distance: 0, score: 0 };
  const cancel = vi.fn();
  Object.defineProperty(callout, 'animate', { value: vi.fn(() => ({ cancel })) });

  hud.sync(game, best);
  hud.showNearMiss('CLOSE!');
  expect(cancel).not.toHaveBeenCalled();

  game.phase = Phase.Crashed;
  hud.sync(game, best);
  hud.sync(game, best);
  expect(cancel).toHaveBeenCalledOnce();
  expect(callout.style.opacity).toBe('0');
});

it('NEONDRIFT-T26 the toast fades out without leaving its column', () => {
  const parent = document.createElement('div');
  const hud = new HUD(parent);
  const toast = parent.querySelector<HTMLElement>('.hud-toast')!;
  const animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options }));
  Object.defineProperty(toast, 'animate', { value: animate });

  hud.showToast('POWERUPS COLLECTED!', CSS_PALETTE.ahead);

  const [frames, options] = animate.mock.calls[0];
  expect(frames.at(-1)?.opacity).toBe(0);
  expect(options.duration).toBe(JUICE.milestoneToastMs);
  expect(frames.map((frame) => frame.transform).join(' ')).not.toContain('-50%');
});
