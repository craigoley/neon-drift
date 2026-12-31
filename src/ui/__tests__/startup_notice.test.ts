// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { orStartupNotice, STARTUP_NOTICE_TEXT } from '../startupNotice';

describe('orStartupNotice', () => {
  it('NEONDRIFT-T3 a failed start shows the notice and throws the same error', () => {
    const parent = document.createElement('div');
    const boom = new Error('Error creating WebGL context');
    let caught: unknown;
    try {
      orStartupNotice(parent, () => {
        throw boom;
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBe(boom);
    const alerts = parent.querySelectorAll('[role="alert"]');
    expect(alerts.length).toBe(1);
    expect(alerts[0].textContent).toContain('needs WebGL');
    expect(alerts[0].textContent).toContain('hardware acceleration');
  });

  it('NEONDRIFT-T3 a good start returns its value and adds nothing', () => {
    const parent = document.createElement('div');
    const value = { ok: true };
    expect(orStartupNotice(parent, () => value)).toBe(value);
    expect(parent.childNodes.length).toBe(0);
  });

  it('NEONDRIFT-T76 a device without WebGL reads only the WebGL message', () => {
    const parent = document.createElement('div');
    parent.innerHTML = '<p id="start-status" role="status">Loading Neon Drift…</p>';

    expect(() => orStartupNotice(parent, () => {
      throw new Error('Error creating WebGL context');
    })).toThrow('Error creating WebGL context');

    expect(parent.querySelector('#start-status')).toBeNull();
    expect(parent.children).toHaveLength(1);
    expect(parent.querySelector('[role="alert"]')?.textContent).toBe(STARTUP_NOTICE_TEXT);
  });
});
