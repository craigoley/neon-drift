export const PICTURE_LOST_TEXT =
  "Your device stopped drawing the game. It may come back by itself. If it doesn't, reload the page.";

export function watchPicture(
  canvas: HTMLCanvasElement,
  parent: HTMLElement,
  onLost: () => void,
  reload: () => void = () => window.location.reload(),
): void {
  let notice: HTMLDialogElement | null = null;
  const stopKeys = (event: KeyboardEvent) => event.stopPropagation();

  canvas.addEventListener('webglcontextlost', () => {
    if (notice) return;

    // A modal keeps the buttons behind it out of the Tab order and blocks their activation.
    notice = document.createElement('dialog');
    notice.setAttribute('aria-label', 'Picture lost');
    notice.addEventListener('cancel', (event) => event.preventDefault());
    notice.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:10000', 'margin:0', 'border:0',
      'width:100%', 'height:100%', 'max-width:none', 'max-height:none', 'box-sizing:border-box',
      'display:grid', 'place-items:center', 'background:#1a0033', 'color:#f2e9ff',
      'font:18px/1.5 system-ui,sans-serif', 'text-align:center', 'padding:24px',
      'padding:calc(24px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-right)) ' +
        'calc(24px + env(safe-area-inset-bottom)) calc(24px + env(safe-area-inset-left))',
    ].join(';');

    const alert = document.createElement('div');
    alert.setAttribute('role', 'alert');
    alert.style.cssText = 'display:grid;justify-items:center;gap:16px;max-width:40ch';
    const message = document.createElement('p');
    message.textContent = PICTURE_LOST_TEXT;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'RELOAD';
    button.style.cssText = 'min-height:48px;padding:0 24px;border:0;background:#00ffff;color:#1a0033;font:inherit;cursor:pointer';
    button.addEventListener('click', reload);

    alert.append(message, button);
    notice.append(alert);
    parent.append(notice);
    window.addEventListener('keydown', stopKeys, true);
    notice.showModal();
    button.focus();
    onLost();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    if (!notice) return;
    notice.remove();
    notice = null;
    window.removeEventListener('keydown', stopKeys, true);
  });
}
