// @vitest-environment jsdom
/** A held steering key is let go when the page stops hearing the keyboard. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Controls } from '../../input/Controls';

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
