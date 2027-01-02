// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { AUDIO } from '../../utils/constants';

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
    connect: vi.fn(<T>(node: T) => node),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

class StubAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 2;
  readonly sampleRate = 48_000;
  readonly destination = {};
  createGain = vi.fn(audioNode);
  createBiquadFilter = vi.fn(audioNode);
  createOscillator = vi.fn(audioNode);
  createDelay = audioNode;
  createBufferSource = vi.fn(audioNode);

  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }

  async resume() {
    this.state = 'running';
  }
}

async function setupAudio() {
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
  const master = ctx.createGain.mock.results[0].value;
  ctx.createGain.mockClear();
  ctx.createBiquadFilter.mockClear();
  ctx.createOscillator.mockClear();
  ctx.createBufferSource.mockClear();
  return { audio, ctx, master };
}

it('NEONDRIFT-T136 a boost climbs and ends by itself', async () => {
  const { audio, ctx, master } = await setupAudio();
  audio.playBoost();

  const { currentTime } = ctx;
  expect(ctx.createOscillator).toHaveBeenCalledOnce();
  expect(ctx.createBiquadFilter).toHaveBeenCalledTimes(2);
  expect(ctx.createGain).toHaveBeenCalledTimes(2);
  const [{ value: tone }] = ctx.createOscillator.mock.results;
  const [{ value: lowpass }, { value: band }] = ctx.createBiquadFilter.mock.results;
  const [{ value: toneGain }, { value: rushGain }] = ctx.createGain.mock.results;
  expect(tone.type).toBe('sawtooth');
  expect(tone.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.boostStartHz, currentTime);
  expect(tone.frequency.exponentialRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.boostEndHz, currentTime + AUDIO.boostClimb);
  expect(AUDIO.boostEndHz).toBeGreaterThan(AUDIO.boostStartHz);
  expect(lowpass.type).toBe('lowpass');
  expect(lowpass.frequency.value).toBe(AUDIO.boostLowpassHz);
  expect(toneGain.gain.setValueAtTime).toHaveBeenCalledExactlyOnceWith(AUDIO.boostGain, currentTime);
  expect(toneGain.gain.linearRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(0, currentTime + AUDIO.boostFade);
  expect(tone.start).toHaveBeenCalledExactlyOnceWith(currentTime);
  expect(tone.stop).toHaveBeenCalledExactlyOnceWith(currentTime + AUDIO.boostStop);
  expect(AUDIO.boostFade).toBeLessThan(AUDIO.boostStop);
  expect(tone.connect).toHaveBeenCalledWith(lowpass);
  expect(lowpass.connect).toHaveBeenCalledWith(toneGain);
  expect(toneGain.connect).toHaveBeenCalledWith(master);

  expect(ctx.createBufferSource).toHaveBeenCalledOnce();
  const [{ value: rush }] = ctx.createBufferSource.mock.results;
  const rushStartHz = AUDIO.whooshHz * AUDIO.boostRushPitch;
  expect(band.type).toBe('bandpass');
  expect(band.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(rushStartHz, currentTime);
  expect(band.frequency.exponentialRampToValueAtTime).toHaveBeenCalledExactlyOnceWith(
    rushStartHz * AUDIO.boostRushSweep, currentTime + AUDIO.whooshDecay,
  );
  expect(AUDIO.boostRushSweep).toBeGreaterThan(1);
  expect(rush.start).toHaveBeenCalledExactlyOnceWith(currentTime);
  expect(rush.stop).toHaveBeenCalledExactlyOnceWith(currentTime + AUDIO.whooshStop);
  expect(rush.connect).toHaveBeenCalledWith(band);
  expect(band.connect).toHaveBeenCalledWith(rushGain);
  expect(rushGain.connect).toHaveBeenCalledWith(master);
});

it('NEONDRIFT-T136 a boost makes no sound before the audio is awake', async () => {
  const { audio, ctx } = await setupAudio();
  ctx.state = 'suspended';
  audio.playBoost();

  expect(ctx.createOscillator).not.toHaveBeenCalled();
  expect(ctx.createBufferSource).not.toHaveBeenCalled();
  expect(ctx.createBiquadFilter).not.toHaveBeenCalled();
  expect(ctx.createGain).not.toHaveBeenCalled();
});
