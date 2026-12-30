// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { PICTURE_LOST_TEXT, watchPicture } from '../pictureNotice';

function setup() {
  const parent = document.createElement('div');
  const canvas = document.createElement('canvas');
  parent.append(canvas);
  document.body.append(parent);

  // jsdom exposes the dialog element but does not implement showModal.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.open = true; },
  });
  const lose = () => canvas.dispatchEvent(new Event('webglcontextlost'));
  const restore = () => canvas.dispatchEvent(new Event('webglcontextrestored'));
  const onLost = vi.fn();
  const reload = vi.fn();
  watchPicture(canvas, parent, onLost, reload);
  onTestFinished(() => {
    restore();
    parent.remove();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  });
  return { parent, onLost, reload, lose, restore };
}

it('NEONDRIFT-T46 a lost picture shows one notice with RELOAD and asks for a pause once', () => {
  const { parent, onLost, reload, lose } = setup();
  lose();
  lose();

  const alerts = parent.querySelectorAll('[role="alert"]');
  expect(alerts).toHaveLength(1);
  expect(alerts[0].textContent).toContain(PICTURE_LOST_TEXT);
  expect(onLost).toHaveBeenCalledOnce();
  const button = alerts[0].querySelector<HTMLButtonElement>('button[type="button"]')!;
  expect(button.textContent).toBe('RELOAD');
  expect(document.activeElement).toBe(button);
  button.click();
  expect(reload).toHaveBeenCalledOnce();
});

it('NEONDRIFT-T46 the notice leaves when the picture comes back', () => {
  const { parent, onLost, lose, restore } = setup();
  lose();
  restore();
  expect(parent.querySelector('[role="alert"]')).toBeNull();

  lose();
  expect(parent.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(onLost).toHaveBeenCalledTimes(2);
});

it('NEONDRIFT-T46 no key reaches the game while the notice shows', () => {
  const { lose, restore } = setup();
  const keydown = vi.fn();
  const keyup = vi.fn();
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  onTestFinished(() => {
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
  });

  lose();
  const down = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  document.body.dispatchEvent(down);
  document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  expect(keydown).not.toHaveBeenCalled();
  expect(down.defaultPrevented).toBe(false);
  expect(keyup).toHaveBeenCalledOnce();

  restore();
  document.body.dispatchEvent(down);
  document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  expect(keydown).toHaveBeenCalledOnce();
  expect(keyup).toHaveBeenCalledTimes(2);
});
