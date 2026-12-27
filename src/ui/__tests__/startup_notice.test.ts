// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { orStartupNotice } from '../startupNotice';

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
});
