const CACHE_PREFIX = 'neon-drift-';
const CACHE_NAME = `${CACHE_PREFIX}${self.OFFLINE_VERSION}`;
const FIXED_PAGES = new Set(self.OFFLINE_FILES);
const NAVIGATION_TIMEOUT_MS = 3_000;

self.addEventListener('install', (event) => {
  const files = self.OFFLINE_FILES.map((file) => new Request(new URL(file, self.location.origin), {
    cache: file === '/' ? 'reload' : 'default',
  }));
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(files)));
});

self.addEventListener('activate', (event) => {
  // The default lifecycle waits for old pages to close before removing their chunks.
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)),
  )));
});

async function storedFile(path) {
  try {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(new URL(path, self.location.origin));
  } catch (error) {
    // A storage error should leave the online game available.
    console.warn('Could not read the offline game cache.', error);
    return undefined;
  }
}

async function openPage(request) {
  const network = fetch(request);
  const stored = storedFile('/');
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(resolve, NAVIGATION_TIMEOUT_MS);
  }).then(() => stored);

  try {
    const response = (await Promise.race([network, deadline])) ?? await network;
    return response.status >= 500 ? (await stored) ?? response : response;
  } catch (error) {
    const page = await stored;
    if (page) return page;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate' && pathname === '/') {
    event.respondWith(openPage(request));
  } else if (pathname !== '/' && (pathname.startsWith('/assets/') || FIXED_PAGES.has(pathname))) {
    event.respondWith(storedFile(pathname).then((file) => file ?? fetch(request)));
  }
});
