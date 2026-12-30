// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createGameState, pause, resume } from '../../game/GameState';
import { createIntent } from '../../game/Input';
import { BOT_DIFFICULTY, MP_RACE, RACE_START, TIMESTEP, VEHICLE } from '../../utils/constants';
import { BotRace } from '../BotRace';
import { mountBotRaceUI } from '../BotRaceUI';

const SEED = 123;
const STEP = RACE_START.stepMs / 1000;
const count = () => document.querySelector('.race-count');
const toast = () => document.querySelector<HTMLElement>('.race-toast')!;

function press(label: string) {
  Array.from(document.querySelectorAll('button')).find((button) => button.textContent === label)!.click();
}

let leave: (() => void) | undefined;

function mount() {
  const game = createGameState(SEED);
  const races: BotRace[] = [];
  const counts: number[] = [];
  leave = mountBotRaceUI(document.body, {
    game,
    localCarId: 'pulse',
    botCarId: 'vapor',
    makeSeed: () => SEED,
    onRacing: (race) => races.push(race),
    onStartCount: (left) => counts.push(left),
    onExit: () => {},
  });
  press('MEDIUM');
  return { game, races, counts, race: races[0] };
}

afterEach(() => {
  leave?.();
  leave = undefined;
  vi.useRealTimers();
});

it('NEONDRIFT-T59 a race against the computer counts 3, 2, 1 while both cars stand still', () => {
  const { race, game, counts } = mount();
  const rival = race.rivalGame!;
  const intent = { ...createIntent(), steer: 1 };
  const hud = document.querySelector('.race-hud')!;
  const place = hud.children[1];
  const finish = hud.children[2];

  for (const left of [3, 2, 1]) {
    expect(hud.firstElementChild).toBe(count());
    expect(count()?.textContent).toBe(String(left));
    expect(getComputedStyle(place).display).toBe('none');
    expect(getComputedStyle(finish).display).toBe('none');
    for (const car of [game, rival]) {
      expect(car.distance).toBe(0);
      expect(car.vehicle).toMatchObject({ lateral: 0, speed: 0 });
    }
    race.tick(intent, STEP / 2);
    expect(count()?.textContent).toBe(String(left));
    race.tick(intent, STEP / 2);
  }

  expect(counts).toEqual([3, 2, 1, 0]);
  expect(count()).toBeNull();
  expect(getComputedStyle(place).display).toBe('flex');
  expect(getComputedStyle(finish).display).not.toBe('none');
  expect(toast().textContent).toBe('GO!');
  expect(toast().style.opacity).toBe('1');
  for (const car of [game, rival]) {
    expect(car.distance).toBe(0);
    expect(car.vehicle.speed).toBe(VEHICLE.startSpeed);
  }
  race.tick(intent, TIMESTEP);
  expect(game.distance).toBeGreaterThan(0);
  expect(rival.distance).toBeGreaterThan(0);
  expect(counts).toEqual([3, 2, 1, 0]);
});

it('NEONDRIFT-T59 GO! leaves after its time', () => {
  vi.useFakeTimers();
  const { race } = mount();
  for (let i = 0; i < RACE_START.countFrom; i++) race.tick(createIntent(), STEP);
  expect(toast().textContent).toBe('GO!');
  vi.advanceTimersByTime(MP_RACE.toastDurationMs - 1);
  expect(toast().style.opacity).toBe('1');
  vi.advanceTimersByTime(1);
  expect(toast().style.opacity).toBe('0');
});

it('NEONDRIFT-T59 a pause holds the count, and a SLOW-MO press during it spends nothing', () => {
  const { race, game, counts } = mount();
  game.powerups.effects.slowMoCharges = 1;
  const intent = createIntent();
  race.tick(intent, STEP / 2);
  pause(game);
  race.tick(intent, 4 * STEP);
  expect(counts).toEqual([3]);
  expect(count()?.textContent).toBe('3');
  expect(game.vehicle.speed).toBe(0);

  resume(game);
  intent.deploySlowMo = true;
  race.tick(intent, STEP / 2);
  expect(count()?.textContent).toBe('2');
  expect(intent.deploySlowMo).toBe(false);
  race.tick(intent, STEP);
  intent.deploySlowMo = true;
  race.tick(intent, STEP);
  expect(counts).toEqual([3, 2, 1, 0]);
  expect(intent.deploySlowMo).toBe(false);
  race.tick(intent, TIMESTEP);
  expect(game.powerups.effects.slowMoCharges).toBe(1);
  expect(game.powerups.effects.slowMoTimer).toBe(0);
});

it('NEONDRIFT-T59 a rematch counts down again', () => {
  const { race, races, game, counts } = mount();
  for (let i = 0; i < RACE_START.countFrom; i++) race.tick(createIntent(), STEP);
  game.distance = MP_RACE.finishDistance;
  race.tick(createIntent(), TIMESTEP);
  press('REMATCH');

  expect(races).toHaveLength(2);
  expect(count()?.textContent).toBe('3');
  expect(toast().style.opacity).toBe('0');
  expect(game.vehicle.speed).toBe(0);
  expect(races[1].rivalGame?.vehicle.speed).toBe(0);
  for (let i = 0; i < RACE_START.countFrom; i++) races[1].tick(createIntent(), STEP);
  expect(counts).toEqual([3, 2, 1, 0, 3, 2, 1, 0]);
  expect(toast().textContent).toBe('GO!');
});

it('NEONDRIFT-T59 the race after the count is the same as one without it', () => {
  const { race, game } = mount();
  const controlGame = createGameState(SEED);
  const control = new BotRace(BOT_DIFFICULTY.medium);
  control.begin(controlGame, SEED, 'pulse', 'vapor');

  // The release tick has time left over, which must not advance the simulation.
  race.tick(createIntent(), RACE_START.countFrom * STEP + TIMESTEP * 2);
  for (let i = 0; i < 600; i++) {
    const intent = { ...createIntent(), steer: Math.sin(i / 20) };
    race.tick({ ...intent }, TIMESTEP);
    control.tick({ ...intent }, TIMESTEP);
  }
  expect(game.distance).toBe(controlGame.distance);
  expect(game.vehicle).toEqual(controlGame.vehicle);
  expect(race.rivalGame?.distance).toBe(control.rivalGame?.distance);
  expect(race.rivalGame?.vehicle).toEqual(control.rivalGame?.vehicle);
});
