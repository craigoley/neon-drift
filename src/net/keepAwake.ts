function release(lock: WakeLockSentinel | undefined): void {
  if (lock && !lock.released) {
    void lock.release().catch(() => {
      // Releasing the screen lock must never interrupt leaving a race.
    });
  }
}

export function keepAwake(): () => void {
  const wakeLock = navigator.wakeLock;
  if (!wakeLock) return () => {};

  let lock: WakeLockSentinel | undefined;
  let stopped = false;
  let pending = false;
  let retryOnSettle = false;

  const acquire = async () => {
    if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    if (pending) {
      // The page can come back before its previous request settles.
      retryOnSettle = true;
      return;
    }

    pending = true;
    try {
      const acquired = await wakeLock.request('screen');
      if (stopped) release(acquired);
      else lock = acquired;
    } catch {
      // The browser can decline a request, for example to save battery.
    } finally {
      pending = false;
      if (retryOnSettle) {
        retryOnSettle = false;
        void acquire();
      }
    }
  };

  document.addEventListener('visibilitychange', acquire);
  void acquire();

  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', acquire);
    release(lock);
    lock = undefined;
  };
}
