// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import type { AudioEngine } from '../../audio/AudioEngine';
import { LeaderboardStore } from '../../state/Leaderboard';
import { SettingsStore } from '../../state/Settings';
import { UI } from '../../utils/constants';
import { watchBack, watchEsc } from '../backStep';
import { Shell } from '../Shell';

const backEntry = { neonBack: true };

function makeHistory(state: object | null = null) {
  const target = new EventTarget();
  const history = {
    state,
    pushState: vi.fn((entry: object) => {
      history.state = entry;
    }),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return {
    target: Object.assign(target, { history }) as unknown as Window,
    history,
    pop(state: object | null) {
      history.state = state;
      target.dispatchEvent(new PopStateEvent('popstate', { state }));
    },
  };
}

function makeShell(onScreen?: (atStart: boolean) => void) {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  const onPause = vi.fn();
  const onResume = vi.fn();
  const onMenu = vi.fn();
  const addListener = vi.spyOn(window, 'addEventListener');
  const shell = new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch: false,
    shareUrl: 'https://neon.example/',
    onScreen,
    onPlay: vi.fn(),
    onPause,
    onResume,
    onMenu,
    applyCar: vi.fn(),
    onCarPickerEnter: vi.fn(),
    onCarPickerCar: vi.fn(),
    onCarPickerExit: vi.fn(),
    daily: { today: () => null, history: () => [] },
    missions: {
      active: () => [],
      rank: () => ({ name: 'Rookie', completed: 0, nextName: null, toNext: 0, nextUnlock: null }),
      startBiomes: () => [],
      selectStartBiome: vi.fn(),
    },
    store: {
      balance: () => 0,
      cars: () => [],
      cosmetics: () => [],
      buyCar: vi.fn(),
      buyCosmetic: vi.fn(),
      equip: vi.fn(),
      onPreviewEnter: vi.fn(),
      onPreviewExit: vi.fn(),
      previewCosmetic: vi.fn(),
    },
  });
  const keydownListener = addListener.mock.calls.find(([type]) => type === 'keydown')?.[1];
  addListener.mockRestore();
  onTestFinished(() => {
    if (keydownListener) window.removeEventListener('keydown', keydownListener);
    document.body.classList.remove('playing');
  });
  return {
    shell,
    onPause,
    onResume,
    onMenu,
    screen: (selector: string) => parent.querySelector<HTMLElement>(selector)!,
  };
}

it('NEONDRIFT-T70 Back steps back while a screen is open and leaves the game from the start screen', () => {
  const { target, history, pop } = makeHistory();
  const onScreen = watchBack(target, () => shell.stepBack());
  const { shell, screen } = makeShell(onScreen);
  shell.showStart();
  screen('.shell-missions-open').click();
  pop(null);
  expect(screen('.shell-start').style.display).toBe('flex');
  expect(history.back).not.toHaveBeenCalled();
  expect(history.forward).not.toHaveBeenCalled();

  screen('.shell-missions-open').click();
  screen('.shell-close-missions').click();
  expect(history.back).not.toHaveBeenCalled();
  pop(null);
  expect(history.back).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T70 many screens add one history entry', () => {
  const { target, history, pop } = makeHistory();
  const stepBack = vi.fn(() => onScreen(true));
  const onScreen = watchBack(target, stepBack);
  onScreen(true);
  for (let i = 0; i < 3; i++) {
    onScreen(false);
    onScreen(false);
    onScreen(true);
  }
  expect(history.pushState).toHaveBeenCalledExactlyOnceWith(backEntry, '');

  onScreen(false);
  pop(null);
  expect(stepBack).toHaveBeenCalledOnce();
  pop(backEntry);
  onScreen(false);
  expect(stepBack).toHaveBeenCalledOnce();
  expect(history.pushState).toHaveBeenCalledOnce();

  const reloaded = makeHistory(history.state);
  watchBack(reloaded.target, vi.fn())(false);
  expect(reloaded.history.pushState).not.toHaveBeenCalled();
});

it('NEONDRIFT-T70 Back pauses a run, and Back on PAUSED quits to the menu', () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { target, history, pop } = makeHistory();
  const onScreen = watchBack(target, () => shell.stepBack());
  const { shell, screen, onPause, onResume, onMenu } = makeShell(onScreen);
  shell.showStart();
  screen('.shell-play').click();
  pop(null);
  expect(shell.isPaused).toBe(true);
  expect(onPause).toHaveBeenCalledOnce();
  expect(history.forward).toHaveBeenCalledOnce();
  expect(history.pushState).toHaveBeenCalledOnce();
  pop(backEntry);

  screen('.shell-resume').click();
  expect(screen('.shell-resume-count').hidden).toBe(false);
  pop(null);
  expect(shell.isPaused).toBe(true);
  expect(screen('.shell-resume-count').hidden).toBe(true);
  vi.advanceTimersByTime(UI.resumeCountFrom * UI.resumeCountStepMs);
  expect(onResume).not.toHaveBeenCalled();
  expect(history.forward).toHaveBeenCalledTimes(2);
  pop(backEntry);

  pop(null);
  expect(onMenu).toHaveBeenCalledOnce();
  expect(screen('.shell-start').style.display).toBe('flex');
  expect(history.forward).toHaveBeenCalledTimes(2);
  expect(history.pushState).toHaveBeenCalledOnce();
  expect(history.back).not.toHaveBeenCalled();
});

it('NEONDRIFT-T70 Back on every menu screen and on WIPEOUT opens the start screen', () => {
  const { shell, screen, onMenu } = makeShell();
  shell.showStart();
  for (const [button, panel] of [
    ['.shell-settings-open', '.shell-settings'],
    ['.shell-cars', '.shell-carpicker'],
    ['.shell-missions-open', '.shell-missions'],
    ['.shell-store-open', '.shell-store'],
    ['.shell-leaderboard-open', '.shell-leaderboard'],
    ['.shell-daily-open', '.shell-daily'],
  ]) {
    screen(button).click();
    expect(screen(panel).style.display).toBe('flex');
    shell.stepBack();
    expect(screen(panel).style.display).toBe('none');
    expect(screen('.shell-start').style.display).toBe('flex');
  }
  expect(onMenu).not.toHaveBeenCalled();

  shell.showCrash(100, 100, { score: 100, distance: 100 }, 1);
  shell.stepBack();
  expect(screen('.shell-crash').style.display).toBe('none');
  expect(screen('.shell-start').style.display).toBe('flex');
  expect(onMenu).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T70 the start screen alone adds no history entry', () => {
  const { target, history, pop } = makeHistory();
  const stepBack = vi.fn();
  const { shell } = makeShell(watchBack(target, stepBack));
  shell.showStart();
  shell.stepBack();
  pop(null);
  expect(history.pushState).not.toHaveBeenCalled();
  expect(history.back).not.toHaveBeenCalled();
  expect(stepBack).not.toHaveBeenCalled();
});

it('NEONDRIFT-T88 Esc steps back once from a place outside the shell', () => {
  const { target } = makeHistory();
  const stepBack = vi.fn();
  watchEsc(target, () => true, stepBack);

  const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  target.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(stepBack).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T88 Esc is left alone inside the shell', () => {
  const { target } = makeHistory();
  const stepBack = vi.fn();
  let outside = false;
  watchEsc(target, () => outside, stepBack);

  const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  target.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(false);

  outside = true;
  for (const init of [
    { key: 'Escape', repeat: true },
    { key: 'Escape', isComposing: true },
    { key: 'Enter' },
  ]) {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(stepBack).not.toHaveBeenCalled();
});
