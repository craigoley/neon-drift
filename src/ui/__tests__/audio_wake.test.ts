// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { AUDIO } from '../../utils/constants';

function audioParam() {
  const param = {
    value: 0,
    setTargetAtTime: vi.fn((value: number) => { param.value = value; }),
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  };
  return param;
}

const contexts: StubAudioContext[] = [];
let canResume: boolean;

class StubAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48_000;
  readonly destination = {};
  readonly starts: number[] = [];

  constructor() {
    contexts.push(this);
  }

  resume = vi.fn(() => {
    // A request made without activation can stay pending until a valid gesture.
    if (!canResume) return new Promise<void>(() => {});
    this.state = 'running';
    return Promise.resolve();
  });

  private createNode = () => ({
    gain: audioParam(),
    frequency: audioParam(),
    delayTime: audioParam(),
    connect<T>(node: T) { return node; },
    start: (time = this.currentTime) => this.starts.push(time),
    stop() {},
  });

  createGain = vi.fn(this.createNode);
  createBiquadFilter = this.createNode;
  createOscillator = this.createNode;
  createDelay = this.createNode;
  createBufferSource = this.createNode;

  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
}

beforeEach(() => {
  contexts.length = 0;
  canResume = true;
  vi.stubGlobal('AudioContext', StubAudioContext);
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

it('NEONDRIFT-T42 a tap brings the sound back after the phone took it away', async () => {
  const audio = new AudioEngine();
  await audio.resume();
  const [ctx] = contexts;

  for (const state of ['interrupted', 'interrupted', 'suspended'] as const) {
    ctx.state = state;
    ctx.resume.mockClear();
    // A non-bubbling event can only reach the window listener in capture.
    document.body.dispatchEvent(new Event('pointerup'));
    expect(ctx.resume).toHaveBeenCalledOnce();
    expect(audio.started).toBe(true);

    document.body.dispatchEvent(new Event('click'));
    expect(ctx.resume).toHaveBeenCalledOnce();
  }
});

it('NEONDRIFT-T42 coming back to the page asks for the sound at once', async () => {
  const audio = new AudioEngine();
  await audio.resume();
  const [ctx] = contexts;
  ctx.state = 'interrupted';
  ctx.resume.mockClear();

  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(ctx.resume).not.toHaveBeenCalled();

  hidden.mockReturnValue(false);
  ctx.resume.mockRejectedValueOnce(new Error('A gesture is required'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(ctx.resume).toHaveBeenCalledOnce();
  expect(audio.started).toBe(false);

  window.dispatchEvent(new Event('keydown'));
  expect(ctx.resume).toHaveBeenCalledTimes(2);
  expect(audio.started).toBe(true);
});

it('NEONDRIFT-T42 a first touch that cannot unlock the sound is followed by one that can', () => {
  const audio = new AudioEngine();
  const resumeAudio = () => void audio.resume();
  window.addEventListener('pointerdown', resumeAudio, { once: true });
  window.addEventListener('touchstart', resumeAudio, { once: true });

  canResume = false;
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
  expect(contexts).toHaveLength(1);
  const [ctx] = contexts;
  expect(ctx.resume).toHaveBeenCalledTimes(2);
  expect(audio.started).toBe(false);

  canResume = true;
  document.body.dispatchEvent(new Event('touchend'));
  expect(ctx.resume).toHaveBeenCalledTimes(3);
  expect(audio.started).toBe(true);
});

it('NEONDRIFT-T42 sounds missed during an interruption do not all play later', async () => {
  const audio = new AudioEngine();
  await audio.resume();
  const [ctx] = contexts;
  const before = ctx.starts.length;
  ctx.state = 'interrupted';

  expect(audio.started).toBe(false);
  audio.playZenNote(0);
  audio.playZenMoment('boost');
  // Daily Slalom calls these two effects directly, outside main's started check.
  audio.playNearMiss();
  audio.playMilestone();
  expect(ctx.starts).toHaveLength(before);

  document.body.dispatchEvent(new Event('pointerup'));
  expect(audio.started).toBe(true);
  expect(ctx.starts).toHaveLength(before);
  ctx.currentTime = 2;
  audio.playZenNote(0);
  const afterNote = ctx.starts.length;
  expect(afterNote).toBeGreaterThan(before);
  audio.playZenMoment('boost');
  expect(ctx.starts.slice(afterNote)).toEqual([ctx.currentTime]);
});

it('NEONDRIFT-T42 sound that is off or paused stays silent after coming back', async () => {
  const audio = new AudioEngine();
  await audio.resume();
  const [ctx] = contexts;
  const master = ctx.createGain.mock.results[0].value.gain;
  expect(master.value).toBe(AUDIO.masterGain);

  audio.setEnabled(false);
  ctx.state = 'interrupted';
  document.body.dispatchEvent(new Event('pointerup'));
  expect(ctx.resume).toHaveBeenCalledTimes(2);
  expect(audio.started).toBe(true);
  expect(master.value).toBe(0);

  audio.setEnabled(true);
  expect(master.value).toBe(AUDIO.masterGain);
  audio.setMuted(true);
  ctx.state = 'interrupted';
  document.body.dispatchEvent(new Event('pointerup'));
  expect(ctx.resume).toHaveBeenCalledTimes(3);
  expect(audio.started).toBe(true);
  expect(master.value).toBe(0);
});

it('NEONDRIFT-T42 no sound starts before the first touch', () => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const audio = new AudioEngine();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(contexts).toHaveLength(0);
  expect(audio.started).toBe(false);
});
