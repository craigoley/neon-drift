// @vitest-environment jsdom
/** Which per-run goals the HUD lists in each mode. A Daily course has only gates and powerups. */
import { describe, expect, it } from 'vitest';
import { HUD } from '../HUD';
import { createGameState, GameMode, startRun, type GameState } from '../../game/GameState';
import { OBJECTIVES } from '../../utils/constants';

const NO_BEST = { distance: 0, score: 0 };

function start(game: GameState, mode: GameMode): GameState {
  return startRun(game, undefined, undefined, 1, undefined, mode);
}

function shownGoals(parent: HTMLElement): string[] {
  return Array.from(parent.querySelectorAll<HTMLElement>('.hud-objective'))
    .filter((row) => row.style.display !== 'none')
    .map((row) => row.textContent ?? '');
}

describe('HUD goals per mode', () => {
  it('NEONDRIFT-T7 a Daily run shows only the powerup goal', () => {
    const parent = document.createElement('div');
    new HUD(parent).sync(start(createGameState(1), GameMode.DailySlalom), NO_BEST);
    expect(shownGoals(parent)).toEqual(['Collect 3 powerups (0/3)']);
  });

  it('NEONDRIFT-T7 a Classic run after a Daily run shows all three goals', () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = createGameState(1);
    hud.sync(start(game, GameMode.DailySlalom), NO_BEST);
    hud.sync(start(game, GameMode.Classic), NO_BEST);
    expect(shownGoals(parent)).toHaveLength(OBJECTIVES.length);
  });

  it('NEONDRIFT-T41 a race lists no run goals, and the solo run after it does', () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = createGameState(1);
    const panel = parent.querySelector<HTMLElement>('.hud-objectives')!;

    hud.sync(startRun(game, undefined, undefined, 1, undefined, GameMode.Classic, undefined, true), NO_BEST);
    expect(panel.style.display).toBe('none');

    hud.sync(start(game, GameMode.Classic), NO_BEST);
    expect(panel.style.display).toBe('flex');
    expect(shownGoals(parent)).toHaveLength(OBJECTIVES.length);
  });
});
