// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { AUDIO, SCORING, UI } from '../../utils/constants';
import { Shell } from '../Shell';

function makeShell() {
  const parent = document.createElement('div');
  const settings = new SettingsStore();
  const leaderboard = new LeaderboardStore(null);
  const onPlay = vi.fn();
  const shell = new Shell(parent, settings, leaderboard, new AudioEngine(), {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onPlay,
    onPause() {},
    onResume() {},
    onMenu() {},
    applyCar() {},
    onCarPickerEnter() {},
    onCarPickerCar() {},
    onCarPickerExit() {},
  });
  const run = { score: 700, distance: 700, carId: settings.get('selectedCarId') };
  const showCrash = (unlockedNames: string[] = []) => {
    const placement = leaderboard.submit(run);
    shell.showCrash(run.score, run.distance, leaderboard.bestRun(), SCORING.baseCombo, unlockedNames, [], placement);
  };
  return { parent, onPlay, showCrash };
}

beforeEach(() => {
  vi.spyOn(window, 'addEventListener');
  vi.spyOn(document, 'addEventListener');
});

afterEach(() => {
  for (const [type, listener, options] of vi.mocked(window.addEventListener).mock.calls) {
    window.removeEventListener(type, listener, options);
  }
  for (const [type, listener, options] of vi.mocked(document.addEventListener).mock.calls) {
    document.removeEventListener(type, listener, options);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('NEONDRIFT-T55 the wait before WIPEOUT is one value that the screen hands to the stylesheet', () => {
  const { parent, showCrash } = makeShell();
  showCrash();
  const screen = parent.querySelector<HTMLElement>('.shell-crash')!;
  expect(screen.style.display).toBe('flex');
  expect(UI.crashRevealMs).toBe(600);
  expect(screen.style.getPropertyValue('--crash-reveal')).toBe(`${UI.crashRevealMs}ms`);
});

it('NEONDRIFT-T55 a key goes on only once WIPEOUT has been there for a moment', () => {
  const crashAt = 1500;
  const now = vi.spyOn(performance, 'now').mockReturnValue(crashAt);
  const { onPlay, showCrash } = makeShell();
  showCrash();

  now.mockReturnValue(crashAt + 700);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  expect(onPlay).not.toHaveBeenCalled();

  expect(UI.crashRetryDelayMs - UI.crashRevealMs).toBeGreaterThanOrEqual(400);
  now.mockReturnValue(crashAt + UI.crashRetryDelayMs);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  expect(onPlay).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T55 the badge and the unlock line pop when WIPEOUT is there', () => {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  const animate = vi.fn<Element['animate']>();
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate });
  onTestFinished(() => {
    if (original) Object.defineProperty(Element.prototype, 'animate', original);
    else Reflect.deleteProperty(Element.prototype, 'animate');
  });

  const { parent, showCrash } = makeShell();
  showCrash(['Vapor']);

  expect(animate.mock.contexts).toEqual([
    parent.querySelector('.shell-crash-placement'),
    parent.querySelector('.shell-crash-unlock'),
  ]);
  for (const [, options] of animate.mock.calls) {
    expect(options).toMatchObject({ delay: UI.crashRevealMs, fill: 'backwards' });
  }
});

it('NEONDRIFT-T55 a wipeout fanfare can wait for the screen', async () => {
  const currentTime = 2;
  const start = vi.fn<(time?: number) => void>();
  const stop = vi.fn<(time: number) => void>();
  const createNode = () => ({
    gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    frequency: { value: 0 },
    delayTime: { value: 0 },
    connect<T>(node: T) { return node; },
    start,
    stop,
  });
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = currentTime;
    sampleRate = 48_000;
    destination = {};
    createGain = createNode;
    createBiquadFilter = createNode;
    createOscillator = createNode;
    createDelay = createNode;

    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }
  });

  const audio = new AudioEngine();
  await audio.resume();
  const delay = UI.crashRevealMs / 1000;
  for (const [play, notes] of [
    [audio.playRankUp.bind(audio), AUDIO.rankUpHz],
    [audio.playMilestone.bind(audio), AUDIO.milestoneHz],
  ] as const) {
    start.mockClear();
    stop.mockClear();
    play(delay);
    const starts = notes.map((_, index) => currentTime + delay + index * AUDIO.milestoneNoteGap);
    expect(start.mock.calls).toEqual(starts.map((time) => [time]));
    expect(stop.mock.calls).toEqual(starts.map((time) => [time + AUDIO.milestoneStop]));

    start.mockClear();
    play();
    expect(start).toHaveBeenNthCalledWith(1, currentTime);
  }
});
