// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import html from '../../../index.html?raw';

const failure = "Neon Drift couldn't start. Check your connection, then reload the page. If that doesn't help, update your browser.";
let frame: HTMLIFrameElement;
let page: Window & typeof globalThis;
let status: HTMLParagraphElement;

beforeEach(() => {
  frame = document.createElement('iframe');
  document.body.append(frame);
  page = frame.contentWindow as Window & typeof globalThis;
  page.document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  status = page.document.querySelector<HTMLParagraphElement>('#app > #start-status')!;
});

afterEach(() => frame.remove());

function start() {
  const script = page.document.querySelector('script:not([type])')!;
  new page.Function(script.textContent!)();
}

it('NEONDRIFT-T76 the page says that the game is loading', () => {
  expect(status.hidden).toBe(true);
  expect(status.getAttribute('role')).toBe('status');
  start();
  expect(status.hidden).toBe(false);
  expect(status.textContent).toBe('Loading Neon Drift…');
});

it('NEONDRIFT-T76 a script that fails to load leaves a sentence and RELOAD', () => {
  start();
  const module = page.document.querySelector('script[type="module"][src]')!;
  module.dispatchEvent(new page.Event('error'));

  expect(status.textContent).toContain(failure);
  const button = status.querySelector('button');
  expect(button?.textContent).toBe('RELOAD');

  module.dispatchEvent(new page.Event('error'));
  expect(status.querySelectorAll('button')).toHaveLength(1);
  expect(status.querySelector('button')).toBe(button);
});

it('NEONDRIFT-T76 an error while the game starts leaves the same sentence', () => {
  start();
  page.dispatchEvent(new page.ErrorEvent('error', { message: 'Start failed' }));
  expect(status.textContent).toContain(failure);
  expect(status.querySelector('button')?.textContent).toBe('RELOAD');
});

it('NEONDRIFT-T76 an error after the start changes nothing', () => {
  start();
  const image = page.document.createElement('img');
  page.document.body.append(image);
  image.dispatchEvent(new page.Event('error'));
  expect(status.textContent).toBe('Loading Neon Drift…');

  status.remove();
  page.dispatchEvent(new page.ErrorEvent('error', { message: 'Later error' }));
  expect(page.document.querySelector('#start-status')).toBeNull();
  expect(status.textContent).toBe('Loading Neon Drift…');
});
