// @vitest-environment jsdom
/** The best readout: a Daily run shows today's Daily best, a Classic run the best Classic run. */
import { describe, expect, it } from 'vitest';
import { HUD } from '../HUD';
import { createGameState, GameMode, startRun, type GameState } from '../../game/GameState';

function start(game: GameState, mode: GameMode): GameState {
  return startRun(game, undefined, undefined, 1, undefined, mode);
}

function bestText(parent: HTMLElement): string {
  return parent.querySelector('.hud-best')!.textContent ?? '';
}

describe('HUD best readout', () => {
  it("NEONDRIFT-T99 a Daily run shows today's best score", () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = createGameState(1);
    hud.sync(start(game, GameMode.DailySlalom), { distance: 0, score: 6400.4 });
    expect(bestText(parent)).toBe('today 6400');

    // Right after a Classic run it reads the Daily number again.
    hud.sync(start(game, GameMode.Classic), { distance: 0, score: 12000 });
    hud.sync(start(game, GameMode.DailySlalom), { distance: 0, score: 6400.4 });
    expect(bestText(parent)).toBe('today 6400');

    // It stays when the run passes it.
    game.slalomScore.score = 9000;
    hud.sync(game, { distance: 0, score: 6400.4 });
    expect(bestText(parent)).toBe('today 6400');
  });

  it('NEONDRIFT-T99 the first Daily run of a day shows no best', () => {
    const parent = document.createElement('div');
    new HUD(parent).sync(start(createGameState(1), GameMode.DailySlalom), { distance: 0, score: 0 });
    expect(bestText(parent)).toBe('');
  });

  it('NEONDRIFT-T99 a Classic run still shows the best Classic score', () => {
    const parent = document.createElement('div');
    const hud = new HUD(parent);
    const game = createGameState(1);
    hud.sync(start(game, GameMode.Classic), { distance: 0, score: 12000 });
    expect(bestText(parent)).toBe('best 12000');

    // Right after a Daily run it reads the Classic number again.
    hud.sync(start(game, GameMode.DailySlalom), { distance: 0, score: 6400 });
    hud.sync(start(game, GameMode.Classic), { distance: 0, score: 12000 });
    expect(bestText(parent)).toBe('best 12000');
  });
});
