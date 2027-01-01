// @vitest-environment jsdom
/** Racing the computer again from the result card. */
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import type { BotRace } from '../BotRace';
import { mountBotRaceUI } from '../BotRaceUI';
import { RaceHud, type RaceView } from '../RaceHud';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { MP_RACE, RACE_START, TIMESTEP } from '../../utils/constants';

const buttons = (root: Element) => Array.from(root.querySelectorAll('button'));
const press = (label: string) => buttons(document.body).find((b) => b.textContent === label)!.click();
const card = () => document.querySelector<HTMLElement>('.race-result')!;
const cardActions = () => buttons(card()).filter((b) => !b.hidden).map((b) => b.textContent);

function mount(onLeaveRace?: () => void) {
  const game = createGameState(1);
  const races: BotRace[] = [];
  const results: RaceView[] = [];
  let seed = 100;
  const remove = mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => ++seed,
    onRacing: (race) => races.push(race),
    onResult: (view) => results.push(view),
    onExit: () => {},
    onLeaveRace,
  });
  onTestFinished(remove);
  const finish = (winner: 'player' | 'bot' = 'player') => {
    const race = races.at(-1)!;
    race.tick(createIntent(), RACE_START.countFrom * RACE_START.stepMs / 1000);
    const winnerGame = winner === 'player' ? game : race.rivalGame!;
    winnerGame.distance = MP_RACE.finishDistance;
    race.tick(createIntent(), TIMESTEP);
  };
  return { game, races, results, finish };
}

describe('VS Computer rematch', () => {
  afterEach(() => document.body.replaceChildren());

  it('NEONDRIFT-T8 rematch starts a new race with the same tier and a new seed', () => {
    const { game, races, finish } = mount();
    press('HARD');
    expect(game.seed).toBe(101);
    finish();
    press('REMATCH');

    expect(races).toHaveLength(2);
    expect(races[0].isRacing).toBe(false);
    expect(races[1].isRacing).toBe(true);
    expect(game.seed).toBe(102);
    expect(game.distance).toBe(0);
    expect(card().style.display).toBe('none');
    expect(document.querySelector('.bot-race-strip')!.textContent).toContain('HARD');
  });

  it('NEONDRIFT-T8 the second race shows and reports its own result', () => {
    const { races, results, finish } = mount();
    press('EASY');
    finish();
    press('REMATCH');
    expect(results).toHaveLength(1);
    finish();
    races[1].tick(createIntent(), TIMESTEP); // a later frame reports nothing more
    expect(results).toHaveLength(2);
    expect(card().style.display).toBe('flex');
  });

  it('NEONDRIFT-T8 a result card without a rematch shows only MENU', () => {
    const hud = new RaceHud(document.body, { onLeave: () => {} });
    onTestFinished(() => hud.remove());
    expect(buttons(card()).map((b) => b.textContent)).toEqual(['MENU']);
  });

  it('Enter on the focused REMATCH button does not leave for the menu', () => {
    let left = 0;
    const { finish, races } = mount(() => left++);
    press('HARD');
    finish();
    const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    const rematch = buttons(card()).find((b) => b.textContent === 'REMATCH')!;
    rematch.focus();
    rematch.dispatchEvent(enter());
    expect(left).toBe(0);
    expect(races).toHaveLength(1);
    window.dispatchEvent(enter());
    expect(races).toHaveLength(2);
    expect(left).toBe(0);
  });

  it('NEONDRIFT-T112 a win offers the next level and one tap starts it', () => {
    const { game, races, results, finish } = mount();
    press('EASY');
    expect(game.seed).toBe(101);
    finish();
    expect(cardActions()).toEqual(['RACE MEDIUM', 'REMATCH', 'MENU']);
    press('RACE MEDIUM');

    expect(races).toHaveLength(2);
    expect(races[0].isRacing).toBe(false);
    expect(races[1].isRacing).toBe(true);
    expect(game.seed).toBe(102);
    expect(card().style.display).toBe('none');
    expect(document.querySelector('.bot-race-strip')!.textContent).toContain('MEDIUM');
    expect(results.map((view) => view.result)).toEqual(['win']);

    finish();
    races[1].tick(createIntent(), TIMESTEP);
    expect(card().textContent).toContain('you beat the MEDIUM bot');
    expect(cardActions()).toEqual(['RACE HARD', 'REMATCH', 'MENU']);
    expect(results.map((view) => view.result)).toEqual(['win', 'win']);
  });

  it('NEONDRIFT-T112 REMATCH and Enter after a win keep the level', () => {
    const { races, finish } = mount();
    press('EASY');
    finish();
    expect(cardActions()).toContain('RACE MEDIUM');
    press('REMATCH');
    expect(races).toHaveLength(2);
    expect(document.querySelector('.bot-race-strip')!.textContent).toContain('EASY');

    finish();
    expect(cardActions()).toContain('RACE MEDIUM');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(races).toHaveLength(3);
    expect(document.querySelector('.bot-race-strip')!.textContent).toContain('EASY');
  });

  it('NEONDRIFT-T112 a defeat and a win on HARD offer no next level', () => {
    const { finish } = mount();
    press('EASY');
    finish();
    expect(cardActions()).toContain('RACE MEDIUM');
    press('REMATCH');

    finish('bot');
    expect(card().textContent).toContain('YOU LOSE');
    expect(cardActions()).toEqual(['REMATCH', 'MENU']);
    press('REMATCH');

    finish();
    press('RACE MEDIUM');
    finish();
    expect(cardActions()).toContain('RACE HARD');
    press('RACE HARD');

    finish();
    expect(card().textContent).toContain('you beat the HARD bot');
    expect(cardActions()).toEqual(['REMATCH', 'MENU']);
  });
});
