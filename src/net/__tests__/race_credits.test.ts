// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createGameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { MP_RACE, RACE_START, TIMESTEP } from '../../utils/constants';
import type { BotRace } from '../BotRace';
import { mountBotRaceUI, type BotRaceUIOptions } from '../BotRaceUI';

function press(label: string) {
  Array.from(document.querySelectorAll('button')).find((button) => button.textContent === label)!.click();
}

let close: (() => void) | undefined;

function mount(onResult: BotRaceUIOptions['onResult']) {
  const game = createGameState(1);
  const races: BotRace[] = [];
  let seed = 100;
  close = mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => ++seed,
    onRacing: (race) => races.push(race),
    onResult,
    onExit: () => {},
  });
  press('EASY');
  const card = document.querySelector<HTMLElement>('.race-result')!;
  const credits = card.querySelector<HTMLElement>('.race-credits')!;
  const finish = (winner: 'player' | 'bot' = 'player') => {
    const race = races.at(-1)!;
    race.tick(createIntent(), RACE_START.countFrom * RACE_START.stepMs / 1000);
    const winnerGame = winner === 'player' ? game : race.rivalGame!;
    winnerGame.distance = MP_RACE.finishDistance;
    race.tick(createIntent(), TIMESTEP);
  };
  return { card, credits, finish };
}

afterEach(() => {
  close?.();
  close = undefined;
  document.body.replaceChildren();
});

it('NEONDRIFT-T57 the card of a race against the computer shows what it paid and the new balance', () => {
  const { card, credits, finish } = mount((_view, showCredits) => showCredits(50, 340));
  expect(credits.hidden).toBe(true);
  finish();
  expect(card.style.display).toBe('flex');
  expect(credits.hidden).toBe(false);
  expect(credits.textContent).toBe('+50 credits · 340 total');

  press('MENU');
  expect(credits.isConnected).toBe(false);
});

it('NEONDRIFT-T57 the next race shows its own credits', () => {
  const onResult = vi.fn<NonNullable<BotRaceUIOptions['onResult']>>()
    .mockImplementationOnce((_view, showCredits) => showCredits(50, 340))
    .mockImplementationOnce((_view, showCredits) => showCredits(10, 350));
  const { card, credits, finish } = mount(onResult);
  finish();
  expect(credits.textContent).toBe('+50 credits · 340 total');

  press('REMATCH');
  expect(card.style.display).toBe('none');
  finish('bot');
  expect(card.style.display).toBe('flex');
  expect(credits.hidden).toBe(false);
  expect(credits.textContent).toBe('+10 credits · 350 total');
});

it('NEONDRIFT-T57 a card with no credits to show has no empty line', () => {
  const onResult = vi.fn<NonNullable<BotRaceUIOptions['onResult']>>()
    .mockImplementationOnce((_view, showCredits) => showCredits(50, 340));
  const { card, credits, finish } = mount(onResult);
  finish();
  expect(credits.hidden).toBe(false);

  press('REMATCH');
  finish();
  expect(card.style.display).toBe('flex');
  expect(credits.hidden).toBe(true);
  expect(credits.textContent).toBe('');
});
