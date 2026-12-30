import { afterEach, expect, it, vi } from 'vitest';
import { offlineFiles } from '../../offline/files';
import { registerOffline } from '../../offline/register';
import worker from '../../offline/sw.js?raw';

const origin = 'https://neon-drift.example';
const cacheName = 'neon-drift-current';

function runWorker(files = offlineFiles(['assets/index-abc.js'])) {
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    OFFLINE_VERSION: 'current',
    OFFLINE_FILES: files,
    location: { origin },
    addEventListener: listeners.set.bind(listeners),
  };
  const saved = new Map<string, string>();
  const cache = {
    addAll: vi.fn(async (requests: Request[]) => {
      requests.forEach(({ url }) => saved.set(new URL(url).pathname, `stored ${new URL(url).pathname}`));
    }),
    match: vi.fn(async (url: URL) => {
      const body = saved.get(url.pathname);
      return body === undefined ? undefined : new Response(body);
    }),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => [cacheName, 'neon-drift-old', 'neon-drift-older', 'unrelated']),
    delete: vi.fn(async () => true),
  };
  const fetch = vi.fn<(request: unknown) => Promise<Response>>();
  const startWorker = new Function('self', 'caches', 'fetch', worker);
  startWorker(self, caches, fetch);

  function lifecycle(type: 'install' | 'activate'): Promise<unknown> {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
    listeners.get(type)!({ waitUntil });
    expect(waitUntil).toHaveBeenCalledTimes(1);
    return waitUntil.mock.calls[0][0];
  }

  function request(path: string, mode: RequestMode = 'navigate', method = 'GET') {
    const request = { url: new URL(path, origin).href, mode, method };
    const respondWith = vi.fn<(promise: Promise<Response>) => void>();
    listeners.get('fetch')!({ request, respondWith });
    return respondWith.mock.calls[0]?.[0];
  }

  return { cache, caches, fetch, lifecycle, request, saved };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('NEONDRIFT-T47 the stored files are the page and every script of the build, Zen too', async () => {
  const files = offlineFiles([
    'assets/index-abc.js', 'assets/ZenSession-def.js', 'assets/index-ghi.css', 'assets/shared-jkl.js',
    'assets/index-abc.js', 'assets/ZenSession-def.js.map', 'index.html', 'og-image.png', 'icon-192.png',
  ]);
  expect(files).toEqual([
    '/', '/assets/ZenSession-def.js', '/assets/index-abc.js', '/assets/index-ghi.css',
    '/assets/shared-jkl.js', '/favicon.svg', '/manifest.webmanifest',
  ]);
  const { cache, caches, lifecycle, saved } = runWorker(files);
  await lifecycle('install');
  expect(caches.open).toHaveBeenCalledWith(cacheName);
  expect([...saved.keys()]).toEqual(files);
  expect(cache.addAll.mock.calls[0][0][0].cache).toBe('reload');

  cache.addAll.mockRejectedValueOnce(new Error('Missing build asset'));
  await expect(lifecycle('install')).rejects.toThrow('Missing build asset');
});

it('NEONDRIFT-T47 with no network the stored game answers', async () => {
  vi.useFakeTimers();
  const { fetch, lifecycle, request, saved } = runWorker();
  await lifecycle('install');
  fetch.mockRejectedValue(new TypeError('offline'));

  const read = async (response: Promise<Response> | undefined) => (await response)?.text();
  await expect(read(request('/?seed=1'))).resolves.toBe('stored /');
  await expect(read(request('/assets/index-abc.js', 'same-origin'))).resolves.toBe('stored /assets/index-abc.js');
  expect(fetch).toHaveBeenCalledTimes(1);

  const unavailable = new Response(null, { status: 503 });
  fetch.mockResolvedValueOnce(unavailable);
  await expect(read(request('/?seed=1'))).resolves.toBe('stored /');

  fetch.mockReturnValueOnce(new Promise(() => {}));
  const answered = vi.fn();
  const slow = read(request('/?seed=1')).then(answered);
  await vi.advanceTimersByTimeAsync(2_999);
  expect(answered).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await slow;
  expect(answered).toHaveBeenCalledWith('stored /');

  saved.delete('/');
  fetch.mockResolvedValueOnce(unavailable);
  await expect(request('/')).resolves.toBe(unavailable);

  let finishRequest!: (page: Response) => void;
  fetch.mockReturnValueOnce(new Promise((resolve) => { finishRequest = resolve; }));
  const latePage = request('/');
  await vi.advanceTimersByTimeAsync(3_000);
  const onlinePage = new Response('late online page');
  finishRequest(onlinePage);
  await expect(latePage).resolves.toBe(onlinePage);
});

it('NEONDRIFT-T47 a new version deletes the old copy', async () => {
  const { caches, lifecycle } = runWorker();
  await lifecycle('activate');
  expect(caches.delete.mock.calls).toEqual([['neon-drift-old'], ['neon-drift-older']]);
});

it('NEONDRIFT-T47 with a network the newest page opens', async () => {
  const { fetch, lifecycle, request } = runWorker();
  await lifecycle('install');
  const newest = new Response('newest page');
  fetch.mockResolvedValueOnce(newest);
  await expect(request('/?seed=1')).resolves.toBe(newest);
  expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ url: `${origin}/?seed=1` }));

  const newerChunk = new Response('newer build chunk');
  fetch.mockResolvedValueOnce(newerChunk);
  await expect(request('/assets/ZenSession-new.js', 'cors')).resolves.toBe(newerChunk);
});

it('NEONDRIFT-T47 the 2P server is never answered from the device', async () => {
  // Even a future change to the manifest cannot bring an API request into scope.
  const { fetch, lifecycle, request } = runWorker(['/api/signal', '/', '/assets/index-abc.js']);
  await lifecycle('install');
  expect(request('/api/signal?code=ABCD&role=host', 'cors')).toBeUndefined();
  expect(request('/api/signal', 'cors', 'POST')).toBeUndefined();
  expect(request('/assets/index-abc.js', 'cors', 'POST')).toBeUndefined();
  expect(request('https://elsewhere.example/assets/index-abc.js', 'cors')).toBeUndefined();
  expect(request('/robots.txt', 'cors')).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it('NEONDRIFT-T47 a browser without service workers starts as before', async () => {
  const window = new EventTarget();
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', { readyState: 'loading' });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const listen = vi.spyOn(window, 'addEventListener');
  expect(() => registerOffline()).not.toThrow();
  expect(listen).not.toHaveBeenCalled();

  const refusal = new Error('Service workers disabled');
  const register = vi.fn<ServiceWorkerContainer['register']>().mockRejectedValue(refusal);
  expect(() => registerOffline({ register })).not.toThrow();
  expect(register).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('load'));
  window.dispatchEvent(new Event('load'));
  await Promise.resolve();
  expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js');
  expect(warn).toHaveBeenCalledWith(expect.any(String), refusal);
});
