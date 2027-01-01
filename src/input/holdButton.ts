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
  // mouseup and mouseleave let go only a hold this mouse began: a cursor that merely crosses the
  // button must not clear a flag a key (or a finger) holds.
  let mouseHeld = false;
  const mouseRelease = () => {
    if (!mouseHeld) return;
    mouseHeld = false;
    set(false);
  };
  button.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    mouseHeld = true;
    press(true)(e);
  });
  button.addEventListener('mouseup', mouseRelease);
  button.addEventListener('mouseleave', mouseRelease);
}
