// @vitest-environment jsdom
/** A held steering key is let go when the page stops hearing the keyboard. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Controls } from '../../input/Controls';
import { TOUCH } from '../../utils/constants';

const key = (type: 'keydown' | 'keyup', name: string) => window.dispatchEvent(new KeyboardEvent(type, { key: name }));

function attached(): Controls {
  const controls = new Controls();
  controls.attachKeyboard(window);
  return controls;
}

describe('Controls — held keys', () => {
  afterEach(() => vi.restoreAllMocks());

  it('NEONDRIFT-T5 a held key steers until its keyup', () => {
    const { intent } = attached();
    key('keydown', 'ArrowLeft');
    expect(intent.steer).toBe(-1);
    key('keyup', 'ArrowLeft');
    expect(intent.steer).toBe(0);
  });

  it('NEONDRIFT-T5 a blur lets go of a held steering key', () => {
    const { intent } = attached();
    key('keydown', 'ArrowRight');
    key('keydown', ' ');
    window.dispatchEvent(new Event('blur'));
    expect(intent.steer).toBe(0);
    expect(intent.deploySlowMo).toBe(false);
  });

  it('NEONDRIFT-T5 a hidden page lets go of a held steering key', () => {
    const { intent } = attached();
    key('keydown', 'd');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(intent.steer).toBe(1); // still visible: nothing is let go

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(intent.steer).toBe(0);
  });
});

describe('Controls — touch steering', () => {
  function attachTouch() {
    const controls = new Controls();
    const canvas = document.createElement('canvas');
    controls.attachTouch(canvas, document.createElement('div'));

    function touch(
      type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
      ...changedTouches: { identifier: number; clientX: number }[]
    ): boolean {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'changedTouches', { value: changedTouches });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    }

    return { controls, intent: controls.intent, touch };
  }

  const first = { identifier: 2, clientX: 200 };
  const second = { identifier: 1, clientX: 300 };
  const left = { ...first, clientX: first.clientX - TOUCH.maxDragPx };
  const right = { ...second, clientX: second.clientX + TOUCH.maxDragPx };

  it('NEONDRIFT-T113 the second thumb steers on when the first lets go', () => {
    for (const [release, together] of [['touchend', false], ['touchcancel', false], ['touchend', true]] as const) {
      const { intent, touch } = attachTouch();
      if (together) {
        touch('touchstart', first, second);
        touch('touchmove', right, left);
      } else {
        touch('touchstart', first);
        touch('touchmove', left);
        expect(intent.steer).toBe(-1);
        touch('touchstart', second);
        touch('touchmove', right);
      }
      expect(intent.steer).toBe(-1);
      touch(release, left);
      expect(intent.steer).toBe(1);
      touch('touchmove', second);
      expect(intent.steer).toBe(0);
    }
  });

  it('NEONDRIFT-T113 a second finger changes nothing while the first one steers', () => {
    const { intent, touch } = attachTouch();
    const half = { ...first, clientX: first.clientX + (TOUCH.maxDragPx + TOUCH.deadzonePx) / 2 };
    touch('touchstart', first);
    touch('touchmove', half);
    expect(intent.steer).toBe(0.5);
    touch('touchstart', second);
    expect(intent.steer).toBe(0.5);
    expect(touch('touchmove', right)).toBe(true);
    expect(intent.steer).toBe(0.5);
    touch('touchend', right);
    expect(intent.steer).toBe(0.5);
    touch('touchmove', left);
    expect(intent.steer).toBe(-1);
  });

  it('NEONDRIFT-T113 the car goes straight when the last finger lifts', () => {
    const { controls, intent, touch } = attachTouch();
    for (const release of ['touchend', 'touchcancel'] as const) {
      touch('touchstart', first, second);
      touch('touchmove', left, right);
      expect(intent.steer).toBe(-1);
      touch(release, left, right);
      expect(intent.steer).toBe(0);
    }

    controls.attachKeyboard(window);
    touch('touchstart', first);
    touch('touchmove', left);
    key('keydown', 'ArrowRight');
    expect(intent.steer).toBe(-1);
    touch('touchend', left);
    expect(intent.steer).toBe(1);
    key('keyup', 'ArrowRight');
    expect(intent.steer).toBe(0);

    touch('touchstart', left);
    expect(intent.steer).toBe(0);
    touch('touchmove', first);
    expect(intent.steer).toBe(1);
  });
});
