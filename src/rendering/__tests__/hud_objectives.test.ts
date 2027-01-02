// @vitest-environment jsdom
/** Which per-run goals and top bar readings the HUD shows in each mode. */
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

function shownReadings(parent: HTMLElement): string[] {
  const stats = parent.querySelector<HTMLElement>('.hud-stats')!;
  if (stats.style.display === 'none') return [];
  return Array.from(stats.querySelectorAll<HTMLElement>(':scope > *'))
    .filter((child) => child.style.display !== 'none')
    .map((child) => child.textContent ?? '');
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

  it('NEONDRIFT-T137 a race shows the speed and no points', () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = startRun(createGameState(1), undefined, undefined, 1, undefined, GameMode.Classic, undefined, true);
    const best = { distance: 0, score: 12000 };

    hud.sync(game, best);
    expect(shownReadings(parent)).toEqual([expect.stringMatching(/^\d+ MPH$/)]);

    game.score.combo = 3.5;
    hud.sync(game, best);
    expect(hud.comboText()).toBe('x3.5');
    hud.sync(game, best);
    expect(shownReadings(parent)).toEqual([expect.stringMatching(/^\d+ MPH$/)]);
  });

  it('NEONDRIFT-T137 a solo run after a race shows all its readings', () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = createGameState(1);
    const best = { distance: 0, score: 12000 };
    const race = () => startRun(game, undefined, undefined, 1, undefined, GameMode.Classic, undefined, true);

    hud.sync(race(), best);
    hud.sync(start(game, GameMode.Classic), best);
    expect(shownReadings(parent)).toEqual([
      expect.stringMatching(/^\d+ MPH$/), '0 ft', '0 PTS', 'x1.0', 'best 12000',
    ]);

    hud.sync(race(), best);
    expect(shownReadings(parent)).toHaveLength(1);

    hud.sync(start(game, GameMode.DailySlalom), { distance: 0, score: 800 });
    expect(shownReadings(parent)).toEqual([
      expect.stringMatching(/^\d+ MPH$/), '0 gates', '0 PTS', 'CLEAN x1', 'today 800',
    ]);
  });
});
