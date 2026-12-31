/**
 * Start-up guard: when a device cannot create a WebGL context, building the
 * renderer throws and the page would stay empty. This shows a readable message
 * instead, then re-throws the SAME error so the console still names the cause.
 * Imports nothing from three.
 */
export const STARTUP_NOTICE_TEXT =
  'Neon Drift needs WebGL to draw. Turn on hardware acceleration in your browser settings, or open the game in another browser.';

/** Returns start(). If start throws, adds one role="alert" notice to parent and re-throws. */
export function orStartupNotice<T>(parent: HTMLElement, start: () => T): T {
  try {
    return start();
  } catch (err) {
    parent.querySelector('#start-status')?.remove();
    const notice = document.createElement('div');
    notice.setAttribute('role', 'alert');
    notice.textContent = STARTUP_NOTICE_TEXT;
    // Inline style: readable light text on the dark page background, centred.
    notice.style.cssText = [
      'position:absolute',
      'inset:0',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'text-align:center',
      'padding:24px',
      'box-sizing:border-box',
      'color:#f2e9ff',
      'font:18px/1.5 system-ui,sans-serif',
    ].join(';');
    parent.appendChild(notice);
    throw err;
  }
}
