// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { zenSoundButton } from '../ZenSoundButton';

it('NEONDRIFT-T115 the sound button in Zen shows and changes the setting', () => {
  for (const on of [true, false]) {
    const toggle = vi.fn(() => !on);
    const button = zenSoundButton('position:absolute;', on, toggle);

    expect(button.type).toBe('button');
    expect(button.className).toBe('zen-sound');
    expect(button.style.position).toBe('absolute');
    expect(button.getAttribute('role')).toBe('switch');
    expect(button.getAttribute('aria-label')).toBe('Sound');
    expect(button.textContent).toBe(on ? 'SOUND ON' : 'SOUND OFF');
    expect(button.getAttribute('aria-checked')).toBe(String(on));
    expect(toggle).not.toHaveBeenCalled();

    button.click();
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe(on ? 'SOUND OFF' : 'SOUND ON');
    expect(button.getAttribute('aria-checked')).toBe(String(!on));

    button.click();
    expect(toggle).toHaveBeenCalledTimes(2);
    expect(button.getAttribute('aria-checked')).toBe(String(!on));
  }
});

it('NEONDRIFT-T115 a mouse click leaves no focus on the sound button', () => {
  const button = zenSoundButton('', true, () => false);
  const press = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true });

  button.dispatchEvent(press);

  expect(press.defaultPrevented).toBe(true);
  expect(button.tabIndex).toBe(0);
});
