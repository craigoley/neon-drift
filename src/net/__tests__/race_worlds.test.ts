// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameState, type GameState } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { BIOME_CYCLE, MP_RACE, RACE_START, TIMESTEP } from '../../utils/constants';
import type { BotRace } from '../BotRace';
import { mountBotRaceUI } from '../BotRaceUI';
import { RaceHud, type RaceView } from '../RaceHud';

const SEED = 123;
const span = BIOME_CYCLE.span;
const hold = MP_RACE.toastDurationMs;
const worlds = ['MIDNIGHT', 'TOXIC', 'DAWN'];
let leave: (() => void) | undefined;

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  leave?.();
  leave = undefined;
  vi.useRealTimers();
});

function press(label: string): void {
  Array.from(document.querySelectorAll('button')).find((button) => button.textContent === label)!.click();
}

function mountBot() {
  const game = createGameState(SEED);
  const races: BotRace[] = [];
  const onNewWorld = vi.fn();
  leave = mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => SEED,
    onRacing: (race) => races.push(race),
    onNewWorld,
    onExit: () => {},
  });
  press('MEDIUM');
  return { game, races, toast: document.querySelector<HTMLElement>('.race-toast')!, onNewWorld };
}

function runCountdown(race: BotRace): void {
  for (let i = 0; i < RACE_START.countFrom; i++) race.tick(createIntent(), RACE_START.stepMs / 1000);
}

function cross(race: BotRace, game: GameState, boundary: number): void {
  game.distance = boundary - 1;
  race.rivalGame!.distance = boundary - 100;
  for (let i = 0; i < 10 && game.distance < boundary; i++) race.tick(createIntent(), TIMESTEP);
  expect(game.distance).toBeGreaterThanOrEqual(boundary);
}

function mountHud() {
  const parent = document.createElement('div');
  const onNewWorld = vi.fn();
  const hud = new RaceHud(parent, { onLeave: vi.fn(), onNewWorld });
  leave = () => hud.remove();
  return { hud, toast: parent.querySelector<HTMLElement>('.race-toast')!, onNewWorld };
}

function live(localDistance: number, rivalDistance = localDistance): RaceView {
  return {
    localDistance, rivalDistance, finishDistance: MP_RACE.finishDistance, gap: localDistance - rivalDistance,
    localLeads: localDistance >= rivalDistance, finished: false, result: null, disconnected: false,
  };
}

it('NEONDRIFT-T114 a race against the computer names each world once', () => {
  const { game, races: [race], toast, onNewWorld } = mountBot();
  runCountdown(race);
  vi.advanceTimersByTime(hold);

  for (const [index, world] of worlds.entries()) {
    cross(race, game, (index + 1) * span);
    expect(toast.textContent).toBe(world);
    expect(toast.style.color).toBe('rgb(0, 255, 255)');
    expect(toast.style.opacity).toBe('1');
    expect(onNewWorld).toHaveBeenCalledTimes(index + 1);
    vi.advanceTimersByTime(hold - 1);
    race.tick(createIntent(), TIMESTEP);
    expect(toast.style.opacity).toBe('1');
    vi.advanceTimersByTime(1);
    race.tick(createIntent(), TIMESTEP);
    expect(toast.style.opacity).toBe('0');
    expect(onNewWorld).toHaveBeenCalledTimes(index + 1);
  }
});

it("NEONDRIFT-T114 a world's name waits for OVERTAKE! and never covers it", () => {
  const { hud, toast, onNewWorld } = mountHud();
  hud.flashLead(true);
  hud.render(live(span - 1, span + 1));
  expect(onNewWorld).not.toHaveBeenCalled();
  hud.render(live(span + 1));
  expect(onNewWorld).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(hold - 1);
  expect(toast.textContent).toBe('OVERTAKE!');
  expect(toast.style.opacity).toBe('1');
  vi.advanceTimersByTime(1);
  expect(toast.textContent).toBe('MIDNIGHT');
  vi.advanceTimersByTime(hold - 1);
  expect(toast.style.opacity).toBe('1');
  vi.advanceTimersByTime(1);
  expect(toast.style.opacity).toBe('0');

  hud.render(live(2 * span + 1));
  expect(toast.textContent).toBe('TOXIC');
  hud.flashLead(false);
  expect(toast.textContent).toBe('PASSED');
  hud.render(live(2 * span + 2));
  vi.advanceTimersByTime(hold);
  expect(toast.textContent).toBe('PASSED');
  expect(toast.style.opacity).toBe('0');

  hud.showStartCount(0);
  hud.render(live(3 * span + 1));
  expect(toast.textContent).toBe('GO!');
  expect(onNewWorld).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(hold);
  expect(toast.textContent).toBe('DAWN');
});

it('NEONDRIFT-T114 a name that waits is gone when the race ends', () => {
  for (const endRace of [
    (hud: RaceHud) => hud.render({ ...live(MP_RACE.finishDistance), finished: true, result: 'win' }),
    (hud: RaceHud) => hud.raceAgain(),
    (hud: RaceHud) => hud.showStartCount(RACE_START.countFrom),
    (hud: RaceHud) => hud.remove(),
  ]) {
    const { hud, toast } = mountHud();
    hud.flashLead(true);
    hud.render(live(span + 1));
    endRace(hud);
    vi.runAllTimers();
    expect(toast.textContent).toBe('OVERTAKE!');
    expect(toast.style.opacity).toBe('0');
    hud.remove();
  }
});

it('NEONDRIFT-T114 the start of a race and of a rematch names no world', () => {
  const { game, races, toast, onNewWorld } = mountBot();
  runCountdown(races[0]);
  expect(toast.textContent).toBe('GO!');
  expect(onNewWorld).not.toHaveBeenCalled();
  vi.advanceTimersByTime(hold);
  for (let world = 1; world <= worlds.length; world++) {
    cross(races[0], game, world * span);
    vi.advanceTimersByTime(hold);
  }
  expect(toast.textContent).toBe('DAWN');
  game.distance = MP_RACE.finishDistance;
  races[0].tick(createIntent(), TIMESTEP);
  press('REMATCH');

  expect(races).toHaveLength(2);
  expect(game.distance).toBe(0);
  expect(toast.style.opacity).toBe('0');
  runCountdown(races[1]);
  expect(toast.textContent).toBe('GO!');
  expect(onNewWorld).toHaveBeenCalledTimes(worlds.length);
  vi.advanceTimersByTime(hold);
  cross(races[1], game, span);
  expect(toast.textContent).toBe('MIDNIGHT');
  expect(toast.style.opacity).toBe('1');
  expect(onNewWorld).toHaveBeenCalledTimes(worlds.length + 1);
});
