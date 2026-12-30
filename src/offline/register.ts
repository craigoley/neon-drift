export function registerOffline(container: Pick<ServiceWorkerContainer, 'register'> | undefined = navigator.serviceWorker): void {
  if (!container) return;

  const register = async () => {
    try {
      await container.register('/sw.js');
    } catch (error) {
      console.warn('Could not register the offline game worker.', error);
    }
  };

  if (document.readyState === 'complete') {
    void register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
