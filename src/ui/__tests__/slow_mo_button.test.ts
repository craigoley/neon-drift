// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { Controls } from '../../input/Controls';
import { AUDIO } from '../../utils/constants';

function touchControls() {
  const controls = new Controls();
  const parent = document.createElement('div');
  controls.attachTouch(document.createElement('canvas'), parent);
  return { controls, button: parent.querySelector('button')! };
}

const states = ['empty', 'ready', 'running'] as const;

it('NEONDRIFT-T61 the touch button carries the slow-mo state', () => {
  const { controls, button } = touchControls();
  expect(button.dataset.state).toBe('empty');
  const observer = new MutationObserver(() => {});
  observer.observe(button, { attributes: true, attributeFilter: ['data-state'] });
  for (const state of ['ready', 'running', 'empty'] as const) {
    controls.showSlowMo(state);
    controls.showSlowMo(state);
    expect(button.dataset.state).toBe(state);
    expect(observer.takeRecords()).toHaveLength(1);
  }
  observer.disconnect();
});

it('NEONDRIFT-T61 a tap still asks for slow-mo whatever the button shows', () => {
  const { controls, button } = touchControls();
  for (const state of states) {
    controls.showSlowMo(state);
    controls.intent.deploySlowMo = false;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    button.dispatchEvent(new Event('touchstart', { cancelable: true }));
    expect(controls.intent.deploySlowMo).toBe(true);
  }
});

function audioParam() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

function audioNode() {
  return {
    type: '',
    gain: audioParam(),
    frequency: audioParam(),
    delayTime: audioParam(),
    connect: <T>(node: T) => node,
    start: vi.fn(),
    stop: vi.fn(),
  };
}

class StubAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48_000;
  readonly destination = {};
  createGain = vi.fn(audioNode);
  createBiquadFilter = audioNode;
  createOscillator = vi.fn(audioNode);
  createDelay = audioNode;

  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  async resume() {
    this.state = 'running';
  }
}

it('NEONDRIFT-T61 the slow-mo tone falls and ends by itself', async () => {
  const ctx = new StubAudioContext();
  vi.stubGlobal('AudioContext', class { constructor() { return ctx; } });
  const windowListeners = vi.spyOn(window, 'addEventListener');
  const documentListeners = vi.spyOn(document, 'addEventListener');
  onTestFinished(() => {
    for (const args of windowListeners.mock.calls) window.removeEventListener(...args);
    for (const args of documentListeners.mock.calls) document.removeEventListener(...args);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const audio = new AudioEngine();
  await audio.resume();
  ctx.createOscillator.mockClear();
  ctx.createGain.mockClear();
  ctx.currentTime = 2;
  audio.playSlowMo();

  expect(ctx.createOscillator).toHaveBeenCalledOnce();
  const [{ value: tone }] = ctx.createOscillator.mock.results;
  const [{ value: envelope }] = ctx.createGain.mock.results;
  const { currentTime } = ctx;
  expect(tone.type).toBe('triangle');
  expect(tone.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.slowMoStartHz, currentTime);
  expect(tone.frequency.exponentialRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.slowMoEndHz, currentTime + AUDIO.slowMoGlide);
  expect(AUDIO.slowMoEndHz).toBeLessThan(AUDIO.slowMoStartHz);
  expect(envelope.gain.setValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.slowMoGain, currentTime);
  expect(envelope.gain.linearRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(0, currentTime + AUDIO.slowMoGlide);
  expect(tone.start).toHaveBeenCalledExactlyOnceWith(currentTime);
  expect(tone.stop).toHaveBeenCalledExactlyOnceWith(currentTime + AUDIO.slowMoStop);

  ctx.state = 'suspended';
  audio.playSlowMo();
  expect(ctx.createOscillator).toHaveBeenCalledOnce();
});
