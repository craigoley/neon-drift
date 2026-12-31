/**
 * Make a button a hold-to-act control: `set(true)` while a finger or the left mouse button
 * holds it, `set(false)` when the finger lifts or is cancelled, the mouse button comes up, or
 * the pointer leaves the button.
 */
export function holdWhilePressed(button: HTMLElement, set: (held: boolean) => void): void {
  const press = (held: boolean) => (e: Event) => {
    e.preventDefault();
    set(held);
  };
  button.addEventListener('touchstart', press(true), { passive: false });
  button.addEventListener('touchend', press(false));
  button.addEventListener('touchcancel', press(false));
  // A finger's touchstart already called preventDefault, so the browser sends no mouse events after it.
  button.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    press(true)(e);
  });
  button.addEventListener('mouseup', () => set(false));
  button.addEventListener('mouseleave', () => set(false));
}
