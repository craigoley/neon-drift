import { expect, test, type Page } from '@playwright/test';
import { botIntent, createBotState } from '../../src/game/Bot';
import { createGameState, GameMode, Phase, startRun, update, type GameState } from '../../src/game/GameState';
import { createIntent } from '../../src/game/Input';
import { BIOMES, BOT_DIFFICULTY, TIMESTEP, TOUCH } from '../../src/utils/constants';
import { PlayRecorder } from './recorder';

// Plays whole runs the way a person does: steers around the traffic with the keys or a finger until the car
// crashes, reads the WIPEOUT screen and goes again, until it has had a good look at the second world. The canvas can't be read,
// so the player works out the traffic ahead with the game's own pure rules, from the seed and the position that
// `?debug=1` shows.
//
// GitHub draws the scene in software, eight frames or so a second, and nobody can steer by that. There the game's clock
// waits for the player: it moves one step, the player looks and steers, and it moves again. So a slow machine takes
// longer over a run, and does not play it worse.

/** How long between two looks at the road, and how far ahead the player steers for: the page shows where the car was. */
const STEPPED = { stepMs: 65, lookAheadS: 0.05 };
const REAL_TIME = { stepMs: 30, lookAheadS: 0.15 };
const STOP_AHEAD_MS = 1000;
/** A run that is still going after this long, with no picture left to take, is steered into the traffic to see how it ends. */
const LONGEST_RUN_MS = 45_000;
/** A run that crashes before both pictures of a new world is played again, but not after this many or this long on the wall. */
const MOST_RUNS = 5;
const LAST_START_MS = 120_000;
/** Two looks at a new world: what greets the player, and whether that has gone again. */
const NEW_WORLD_PICTURES_MS = [2000, 8000];
/** Below this the player leaves the keys alone, as a person does when the car is nearly right. */
const KEY_DEADBAND = 0.35;
const NO_MISTAKES = { ...BOT_DIFFICULTY.hard, mistakeRate: 0, dodgeJitter: 0 };

interface Seen {
  /** The page's own time, in ms. */
  now: number;
  mode: string;
  seed: number;
  distance: number;
  vehicle: { lateral: number; speed: number };
  zen?: { pos: { x: number; y: number; z: number } };
}
const look = (page: Page) =>
  page.evaluate(() => {
    const seen = (window as unknown as { __neonDebug?: Omit<Seen, 'now'> }).__neonDebug;
    return seen && { ...seen, now: performance.now() };
  });
const text = async (page: Page, selector: string) => (await page.locator(selector).textContent())?.trim() ?? '';

interface Hands {
  steer(steer: number): Promise<void>;
  letGo(): Promise<void>;
}

async function keys(page: Page): Promise<Hands> {
  let held: string | null = null;
  const hold = async (key: string | null) => {
    if (key === held) return;
    if (held) await page.keyboard.up(held);
    if (key) await page.keyboard.down(key);
    held = key;
  };
  return {
    steer: (steer) => hold(Math.abs(steer) < KEY_DEADBAND ? null : steer < 0 ? 'ArrowLeft' : 'ArrowRight'),
    letGo: () => hold(null),
  };
}

/** One finger on the road, dragged left and right. */
async function finger(page: Page): Promise<Hands> {
  const client = await page.context().newCDPSession(page);
  const size = page.viewportSize()!;
  const start = { x: size.width / 2, y: size.height * 0.7 };
  let down = false;
  return {
    steer: async (steer) => {
      if (!down) await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      down = true;
      const x = Math.round(start.x + steer * TOUCH.maxDragPx);
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, x }] });
    },
    letGo: async () => {
      if (down) await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      down = false;
    },
  };
}

/** The same course as the page's, driven forward to where the page's car is. */
function followCourse(seed: number, mode: GameMode, lookAheadS: number): (seen: Seen) => GameState {
  const course = createGameState(seed);
  startRun(course, undefined, undefined, seed, undefined, mode);
  const coast = createIntent();
  let last = { lateral: 0, distance: 0 };
  let sideways = 0;
  return (seen) => {
    while (course.distance < seen.distance) {
      course.vehicle.lateral = seen.vehicle.lateral;
      course.vehicle.speed = seen.vehicle.speed;
      update(course, coast, TIMESTEP);
      course.phase = Phase.Playing; // only the page's car can crash
    }
    const { distance, vehicle: { lateral, speed } } = seen;
    if (distance > last.distance) {
      sideways = ((lateral - last.lateral) * speed) / (distance - last.distance);
      last = { lateral, distance };
    }
    course.vehicle.lateral = lateral + sideways * lookAheadS;
    return course;
  };
}

interface Clock {
  lookAheadS: number;
  start(): Promise<void>;
  step(): Promise<void>;
  /** Lets the game go on for this long, with the player's hands as they are. */
  wait(ms: number): Promise<void>;
  stop(): Promise<void>;
}

/** The game's clock while the player drives. Call it before the page loads. */
async function gameClock(page: Page): Promise<Clock> {
  const software = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return !gl || !info || /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
  });
  // A real graphics card keeps up, and there the recorder measures the frame rate: leave the time alone.
  if (!software) {
    const { stepMs, lookAheadS } = REAL_TIME;
    const wait = (ms: number) => page.waitForTimeout(ms);
    return { lookAheadS, start: async () => {}, step: () => wait(stepMs), wait, stop: async () => {} };
  }
  await page.clock.install();
  // One frame a step. `runFor` would draw every frame in between, which takes four times as long
  const step = () => page.clock.fastForward(STEPPED.stepMs);
  return {
    lookAheadS: STEPPED.lookAheadS,
    // The page goes on until the order reaches it, and it can only be stopped at a time that is still to come
    start: async () => page.clock.pauseAt((await page.evaluate(() => Date.now())) + STOP_AHEAD_MS),
    step,
    wait: async (ms) => {
      for (let gone = 0; gone < ms; gone += STEPPED.stepMs) await step();
    },
    stop: () => page.clock.resume(),
  };
}

interface Run {
  /** The game's own time. */
  ms: number;
  worlds: number;
  /** Whether it reached a new world and took both pictures of it. */
  pictured: boolean;
}

/** Drives until the run ends. */
async function drive(page: Page, recorder: PlayRecorder, clock: Clock, hands: Hands, mode: GameMode, played: number): Promise<Run> {
  // The page shows the course of the last run until its next frame, and that would be the wrong traffic
  await page.waitForFunction(() => (window as unknown as { __neonDebug?: { mode: string } }).__neonDebug?.mode === 'playing');
  const first = await look(page);
  if (!first) throw new Error('the page shows no position');
  // Told and not kept as a fact: each run and each day has another course, so it can't be compared
  recorder.saw(`run ${played} began, on course ${first.seed}`);
  const course = followCourse(first.seed, mode, clock.lookAheadS);
  const bot = createBotState(first.seed);
  const pictures = [{ at: 5000, caption: 'the run after 5 seconds' }];
  let world = 0;
  let worlds = 1;
  await clock.start();
  const startedAt = (await look(page))?.now ?? first.now;
  try {
    for (;;) {
      const seen = await look(page);
      if (!seen) throw new Error('the page shows no position');
      const lasted = seen.now - startedAt;
      if (seen.mode !== 'playing') {
        for (const { caption } of pictures) recorder.saw(`no picture, the car crashed first: ${caption}`);
        return { ms: lasted, worlds, pictured: worlds > 1 && pictures.length === 0 };
      }
      if (lasted > LONGEST_RUN_MS * 2) throw new Error('the run never ended');
      const road = course(seen);
      if (road.biome.from !== world) {
        world = road.biome.from;
        worlds++;
        const name = BIOMES[world].displayName;
        recorder.saw(`a new world: ${name}`);
        for (const later of NEW_WORLD_PICTURES_MS) pictures.push({ at: lasted + later, caption: `${name} after ${Math.round(later / 1000)} seconds` });
      }
      await hands.steer(lasted > LONGEST_RUN_MS && pictures.length === 0 ? 1 : botIntent(bot, road, NO_MISTAKES, TIMESTEP).steer);
      if (pictures.length > 0 && lasted >= pictures[0].at) await recorder.shot(pictures.shift()!.caption);
      await clock.step();
    }
  } finally {
    await clock.stop();
    await hands.letGo();
  }
}

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
// A small window, because the scene is drawn in software here and a large one leaves few frames to steer by
const COMPUTER = { viewport: { width: 960, height: 600 } };

type Facts = Record<string, string | number | boolean>;

/** Opens the menu, lets the player play, and always leaves what it saw. */
async function session(page: Page, name: string, play: (recorder: PlayRecorder, facts: Facts, clock: Clock) => Promise<string>): Promise<void> {
  const recorder = await PlayRecorder.start(page, name);
  // The race server is on the internet and not in this build. No player here opens a race.
  await page.route('**/api/**', (route) => route.abort('blockedbyclient'));
  const facts: Facts = {};
  const clock = await gameClock(page);
  let outcome = 'could not start';
  let finished = false;
  try {
    // Full sharpness: GitHub draws in software, so slow frames would blur the pictures.
    await page.goto('/?debug=1&sharpness=full');
    await page.waitForFunction(() => (window as unknown as { __READY__?: boolean }).__READY__ === true);
    // The debug panel lies over the game, and a player doesn't have it. Its own key would also start a run.
    await page.addStyleTag({ content: 'pre { visibility: hidden }' });
    await recorder.shot('the menu');
    outcome = 'started and did not get to the end';
    outcome = await play(recorder, facts, clock);
    finished = true;
  } catch (error) {
    recorder.saw(`stopped: ${String(error).split('\n')[0]}`);
    await recorder.shot('where it stopped').catch(() => {});
  } finally {
    const result = await recorder.finish({ outcome, finished, facts });
    // Everything else is written down for the fleet to judge. Only a game that can't be played fails.
    expect(result.crashes, 'uncaught errors').toEqual([]);
    expect(result.finished, result.outcome).toBe(true);
  }
}

for (const player of [
  { name: 'phone, touch, a classic run', device: PHONE, hands: finger, mode: GameMode.Classic },
  { name: 'computer, keyboard, the daily slalom', device: COMPUTER, hands: keys, mode: GameMode.DailySlalom },
]) {
  test.describe(player.name, () => {
    test.use(player.device);

    test('plays until the car crashes, and goes again', ({ page }) =>
      session(page, player.name, async (recorder, facts, clock) => {
        if (player.mode === GameMode.DailySlalom) {
          await page.locator('.shell-daily-open').click();
          await recorder.shot('the daily challenge');
          await page.locator('.shell-play-daily').click();
        } else {
          await page.locator('.shell-play').click();
        }
        const hands = await player.hands(page);
        const startedAt = Date.now();
        let longest: Run = { ms: 0, worlds: 0, pictured: false };
        let score: string;
        for (let played = 1; ; played++) {
          await page.waitForFunction(() => document.body.classList.contains('playing'));
          const run = await drive(page, recorder, clock, hands, player.mode, played);
          await page.locator('.shell-crash').waitFor();
          await page.waitForTimeout(1000);
          score = await text(page, '.shell-crash-score');
          recorder.saw(`the car crashed: ${score}`);
          if (run.ms > longest.ms) longest = run;
          facts['seconds the run lasted'] = Math.round(longest.ms / 1000);
          facts['worlds seen in one run'] = longest.worlds;
          facts['the best, on the same screen'] = await text(page, '.shell-crash-best');
          await recorder.shot('the car crashed');
          await page.locator('.shell-play-again').click();
          if (run.pictured || played === MOST_RUNS || Date.now() - startedAt > LAST_START_MS) break;
        }
        await page.waitForFunction(() => document.body.classList.contains('playing'));
        recorder.saw('the next run began');
        await page.waitForTimeout(1500);
        await recorder.shot('the next run');
        return `finished a run with ${score}`;
      }));
  });
}

test.describe('zen', () => {
  test.use(COMPUTER);

  test('drives around the open world', ({ page }) =>
    session(page, 'computer, keyboard, zen', async (recorder, facts, clock) => {
      await page.locator('.shell-zen-open').click();
      await page.locator('.zen-overlay').waitFor();
      await clock.start();
      await clock.wait(1500);
      await recorder.shot('zen at the start');
      const from = (await look(page))?.zen?.pos;
      await page.keyboard.down('ArrowUp');
      for (const [seconds, turn] of [[10, 'ArrowLeft'], [20, 'ArrowRight'], [30, null]] as const) {
        await clock.wait(8500);
        if (turn) {
          await page.keyboard.down(turn);
          await clock.wait(1500);
          await page.keyboard.up(turn);
        }
        await recorder.shot(`zen after ${seconds} seconds`);
      }
      await page.keyboard.up('ArrowUp');
      const to = (await look(page))?.zen?.pos;
      if (!from || !to) throw new Error('the page shows no position');
      await clock.stop();
      facts['world units driven, in a straight line'] = Math.round(Math.hypot(to.x - from.x, to.z - from.z));
      await page.locator('.zen-exit').click();
      await page.locator('.shell-start').waitFor();
      await recorder.shot('back at the menu');
      return 'drove around and went back to the menu';
    }));
});
