// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../Shell';
import { Controls } from '../../input/Controls';
import { holdWhilePressed } from '../../input/holdButton';
import { handsFor, playerHands, startHint, zenHint } from '../controlHints';
import { SettingsStore } from '../../state/Settings';
import { LeaderboardStore } from '../../state/Leaderboard';
import type { AudioEngine } from '../../audio/AudioEngine';

const PHONE_START = 'drag to steer · tap <span class="nowrap">SLOW-MO</span> to deploy a banked charge';
const KEYS_START = '← → / A D to steer · SPACE to deploy a banked <span class="nowrap">slow-mo</span>';
const BOTH_START =
  '← → or drag a finger to steer · SPACE or <span class="nowrap">SLOW-MO</span> to deploy a banked charge';
const PHONE_ZEN = 'drag to steer · hold GAS to cruise';
const KEYS_ZEN = '← → / A D to steer · ↑ ↓ to accelerate · Esc to leave';
const BOTH_ZEN = '← → or drag a finger to steer · ↑ or GAS to go · Esc to leave';

afterEach(() => vi.unstubAllGlobals());

function stubPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }));
  window.matchMedia = globalThis.matchMedia;
}

function shellHint(isTouch: boolean): string {
  const parent = document.createElement('div');
  const audio = { setEnabled() {}, setMuted() {} } as unknown as AudioEngine;
  new Shell(parent, new SettingsStore(), new LeaderboardStore(null), audio, {
    isTouch,
    shareUrl: 'https://neon.example/',
    onPlay: () => {},
    onPause: () => {},
    onResume: () => {},
    onMenu: () => {},
    applyCar: () => {},
    onCarPickerEnter: () => {},
    onCarPickerCar: () => {},
    onCarPickerExit: () => {},
  });
  return parent.querySelector('.shell-hint')!.innerHTML;
}

describe('control hints', () => {
  it('NEONDRIFT-T98 a touch laptop reads about keys and fingers', () => {
    expect(handsFor(false, false)).toBe('keys');
    expect(handsFor(false, true)).toBe('keys');
    expect(handsFor(true, true)).toBe('touch');
    expect(handsFor(true, false)).toBe('both');
    expect(startHint('both')).toBe(BOTH_START);
    expect(zenHint('both')).toBe(BOTH_ZEN);
    stubPointer(false);
    expect(playerHands(true)).toBe('both');
    expect(shellHint(true)).toBe(BOTH_START);
  });

  it('NEONDRIFT-T98 a phone still reads only about touch', () => {
    expect(startHint('touch')).toBe(PHONE_START);
    expect(zenHint('touch')).toBe(PHONE_ZEN);
    stubPointer(true);
    expect(shellHint(true)).toBe(PHONE_START);
  });

  it('NEONDRIFT-T98 a computer without a touch screen still reads only about keys', () => {
    expect(startHint('keys')).toBe(KEYS_START);
    expect(zenHint('keys')).toBe(KEYS_ZEN);
    stubPointer(false);
    expect(shellHint(false)).toBe(KEYS_START);
  });
});

describe('mouse on the buttons', () => {
  it('NEONDRIFT-T98 a mouse press on SLOW-MO asks for slow-mo once', () => {
    const controls = new Controls();
    const parent = document.createElement('div');
    controls.attachTouch(document.createElement('canvas'), parent);
    const button = parent.querySelector('button')!;

    const right = new MouseEvent('mousedown', { button: 2, cancelable: true });
    button.dispatchEvent(right);
    expect(controls.intent.deploySlowMo).toBe(false);
    expect(right.defaultPrevented).toBe(false);

    const left = new MouseEvent('mousedown', { button: 0, cancelable: true });
    button.dispatchEvent(left);
    expect(controls.intent.deploySlowMo).toBe(true);
    expect(left.defaultPrevented).toBe(true);

    controls.intent.deploySlowMo = false;
    const touch = new Event('touchstart', { cancelable: true });
    button.dispatchEvent(touch);
    expect(controls.intent.deploySlowMo).toBe(true);
    expect(touch.defaultPrevented).toBe(true);
  });

  function held() {
    const button = document.createElement('button');
    const calls: boolean[] = [];
    holdWhilePressed(button, (h) => calls.push(h));
    return { button, calls };
  }

  it('NEONDRIFT-T98 a button held with the mouse is let go again', () => {
    const a = held();
    a.button.dispatchEvent(new MouseEvent('mousedown', { button: 0, cancelable: true }));
    a.button.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    expect(a.calls).toEqual([true, false]);

    const b = held();
    b.button.dispatchEvent(new MouseEvent('mousedown', { button: 0, cancelable: true }));
    b.button.dispatchEvent(new MouseEvent('mouseleave'));
    expect(b.calls).toEqual([true, false]);

    const c = held();
    const right = new MouseEvent('mousedown', { button: 2, cancelable: true });
    c.button.dispatchEvent(right);
    expect(c.calls).toEqual([]);
    expect(right.defaultPrevented).toBe(false);

    // A cursor that only crosses the button, or a right press, must not let go of a hold it never began
    // (a held arrow key sets the same flag).
    let keyboardHeld = true;
    const dButton = document.createElement('button');
    const d = { button: dButton, calls: [] as boolean[] };
    holdWhilePressed(d.button, (isHeld) => {
      d.calls.push(isHeld);
      keyboardHeld = isHeld;
    });
    d.button.dispatchEvent(new MouseEvent('mouseleave'));
    d.button.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    d.button.dispatchEvent(new MouseEvent('mousedown', { button: 2, cancelable: true }));
    d.button.dispatchEvent(new MouseEvent('mouseleave'));
    expect(d.calls).toEqual([]);
    expect(keyboardHeld).toBe(true);
  });

  it('NEONDRIFT-T98 a button held with a finger is let go again', () => {
    const a = held();
    const start = new Event('touchstart', { cancelable: true });
    a.button.dispatchEvent(start);
    a.button.dispatchEvent(new Event('touchend'));
    expect(a.calls).toEqual([true, false]);
    expect(start.defaultPrevented).toBe(true);

    const b = held();
    b.button.dispatchEvent(new Event('touchstart', { cancelable: true }));
    b.button.dispatchEvent(new Event('touchcancel'));
    expect(b.calls).toEqual([true, false]);
  });
});
