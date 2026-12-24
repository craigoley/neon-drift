import { expect, test, type Page } from '@playwright/test';
import { botIntent, createBotState } from '../../src/game/Bot';
import { createGameState, GameMode, Phase, startRun, update, type GameState } from '../../src/game/GameState';
import { createIntent } from '../../src/game/Input';
import { BOT_DIFFICULTY, TIMESTEP, TOUCH } from '../../src/utils/constants';
import { PlayRecorder } from './recorder';

// Plays whole runs the way a person does: steers around the traffic with the keys or a finger until the car
// crashes, reads the WIPEOUT screen and goes again. The canvas can't be read, so the player works out the
// traffic ahead with the game's own pure rules, from the seed and the position that `?debug=1` shows.

const STEP_MS = 30;
/** A run that is still going after this long is steered into the traffic, to see how a run ends. */
const LONGEST_RUN_MS = 60_000;
/** Below this the player leaves the keys alone, as a person does when the car is nearly right. */
const KEY_DEADBAND = 0.35;
/** The page shows where the car was a frame or two ago, so the player steers from where it will be. */
const LOOK_AHEAD_S = 0.15;
const NO_MISTAKES = { ...BOT_DIFFICULTY.hard, mistakeRate: 0, dodgeJitter: 0 };

interface Seen {
  mode: string;
  seed: number;
  distance: number;
  vehicle: { lateral: number; speed: number };
  zen?: { pos: { x: number; y: number; z: number } };
}
const look = (page: Page) => page.evaluate(() => (window as unknown as { __neonDebug?: Seen }).__neonDebug);
const text = async (page: Page, selector: string) => (await page.locator(selector).textContent())?.trim() ?? '';

type Steer = (steer: number) => Promise<void>;

async function keys(page: Page): Promise<Steer> {
  let held: string | null = null;
  return async (steer) => {
    const key = Math.abs(steer) < KEY_DEADBAND ? null : steer < 0 ? 'ArrowLeft' : 'ArrowRight';
    if (key === held) return;
    if (held) await page.keyboard.up(held);
    if (key) await page.keyboard.down(key);
    held = key;
  };
}

/** One finger on the road, dragged left and right. */
async function finger(page: Page): Promise<Steer> {
  const client = await page.context().newCDPSession(page);
  const size = page.viewportSize()!;
  const start = { x: size.width / 2, y: size.height * 0.7 };
  let down = false;
  return async (steer) => {
    if (!down) await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    down = true;
    const x = Math.round(start.x + steer * TOUCH.maxDragPx);
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, x }] });
  };
}

/** The same course as the page's, driven forward to where the page's car is. */
function followCourse(seed: number, mode: GameMode): (seen: Seen) => GameState {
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
    course.vehicle.lateral = lateral + sideways * LOOK_AHEAD_S;
    return course;
  };
}

/** Drives until the run ends. Returns how many seconds it lasted. */
async function drive(page: Page, recorder: PlayRecorder, steer: Steer, mode: GameMode, longestMs: number): Promise<number> {
  const startedAt = Date.now();
  const first = await look(page);
  if (!first) throw new Error('the page shows no position');
  const course = followCourse(first.seed, mode);
  const bot = createBotState(first.seed);
  let pictures = 0;
  for (;;) {
    const seen = await look(page);
    if (!seen || seen.mode !== 'playing') break;
    const lasted = Date.now() - startedAt;
    if (lasted > longestMs * 2) throw new Error('the run never ended');
    await steer(lasted > longestMs ? 1 : botIntent(bot, course(seen), NO_MISTAKES, TIMESTEP).steer);
    if (pictures < 2 && lasted > [5000, 25_000][pictures]) {
      pictures++;
      await recorder.shot(`the run after ${Math.round(lasted / 1000)} seconds`);
    }
    await page.waitForTimeout(STEP_MS);
  }
  return Math.round((Date.now() - startedAt) / 1000);
}

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
// A small window, because the scene is drawn in software here and a large one leaves few frames to steer by
const COMPUTER = { viewport: { width: 960, height: 600 } };

type Facts = Record<string, string | number | boolean>;

/** Opens the menu, lets the player play, and always leaves what it saw. */
async function session(page: Page, name: string, play: (recorder: PlayRecorder, facts: Facts) => Promise<string>): Promise<void> {
  const recorder = await PlayRecorder.start(page, name);
  // The race server is on the internet and not in this build. No player here opens a race.
  await page.route('**/api/**', (route) => route.abort('blockedbyclient'));
  const facts: Facts = {};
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
    outcome = await play(recorder, facts);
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
      session(page, player.name, async (recorder, facts) => {
        if (player.mode === GameMode.DailySlalom) {
          await page.locator('.shell-daily-open').click();
          await recorder.shot('the daily challenge');
          await page.locator('.shell-play-daily').click();
        } else {
          await page.locator('.shell-play').click();
        }
        await page.waitForFunction(() => document.body.classList.contains('playing'));
        recorder.saw('the run began');
        const steer = await player.hands(page);
        // Told and not kept as a fact: each run and each day has another course, so it can't be compared
        recorder.saw(`the course is ${(await look(page))?.seed ?? 'unknown'}`);
        facts['seconds the run lasted'] = await drive(page, recorder, steer, player.mode, LONGEST_RUN_MS);

        await page.locator('.shell-crash').waitFor();
        await page.waitForTimeout(1000);
        const score = await text(page, '.shell-crash-score');
        recorder.saw(`the car crashed: ${score}`);
        facts['the best, on the same screen'] = await text(page, '.shell-crash-best');
        await recorder.shot('the car crashed');
        await page.locator('.shell-play-again').click();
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
    session(page, 'computer, keyboard, zen', async (recorder, facts) => {
      await page.locator('.shell-zen-open').click();
      await page.locator('.zen-overlay').waitFor();
      await page.waitForTimeout(1500);
      await recorder.shot('zen at the start');
      const from = (await look(page))?.zen?.pos;
      await page.keyboard.down('ArrowUp');
      for (const [seconds, turn] of [[10, 'ArrowLeft'], [20, 'ArrowRight'], [30, null]] as const) {
        await page.waitForTimeout(8500);
        if (turn) await page.keyboard.press(turn, { delay: 1500 });
        await recorder.shot(`zen after ${seconds} seconds`);
      }
      await page.keyboard.up('ArrowUp');
      const to = (await look(page))?.zen?.pos;
      if (!from || !to) throw new Error('the page shows no position');
      facts['world units driven, in a straight line'] = Math.round(Math.hypot(to.x - from.x, to.z - from.z));
      await page.locator('.zen-exit').click();
      await page.locator('.shell-start').waitFor();
      await recorder.shot('back at the menu');
      return 'drove around and went back to the menu';
    }));
});
