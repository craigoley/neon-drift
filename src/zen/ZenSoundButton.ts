export function zenSoundButton(style: string, on: boolean, toggle: () => boolean): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'zen-sound';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-label', 'Sound');
  button.style.cssText = style;

  const render = (enabled: boolean): void => {
    button.textContent = enabled ? 'SOUND ON' : 'SOUND OFF';
    button.setAttribute('aria-checked', String(enabled));
  };
  render(on);

  // Keep mouse clicks from taking focus while allowing native keyboard activation.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => render(toggle()));
  return button;
}
