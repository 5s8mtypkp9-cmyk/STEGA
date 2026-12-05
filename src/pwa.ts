type InstallEvent = Event & { prompt(): Promise<unknown>; userChoice: Promise<unknown> };

export function enablePwa(showStatus: (key: string) => void, showUpdate: (available: boolean) => void): void {
  const installButton = document.querySelector<HTMLButtonElement>('#install-button')!;
  const updateButton = document.querySelector<HTMLButtonElement>('#apply-update')!;
  let installEvent: InstallEvent | undefined;
  let waiting: ServiceWorker | undefined;
  let applyingUpdate = false;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as InstallEvent;
    installButton.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installEvent = undefined;
    installButton.hidden = true;
  });
  installButton.addEventListener('click', async () => {
    if (!installEvent) return;
    const event = installEvent;
    installEvent = undefined;
    installButton.hidden = true;
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      // Browser menus and the written instructions remain available.
    }
  });
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    showStatus('offlineUnavailable');
    return;
  }
  const workers = navigator.serviceWorker;
  workers.addEventListener('controllerchange', () => {
    if (applyingUpdate) {
      location.reload();
    } else if (workers.controller) {
      waiting = undefined;
      showUpdate(false);
      showStatus('offlineReady');
    }
  });
  updateButton.addEventListener('click', () => {
    if (!waiting) return;
    applyingUpdate = true;
    updateButton.disabled = true;
    waiting.postMessage({ type: 'ACTIVATE_RELEASE' });
  });
  void workers.register(new URL('./sw.js', import.meta.url), { updateViaCache: 'none' }).then((registration) => {
    const checkWaiting = () => {
      waiting = registration.waiting ?? undefined;
      showUpdate(Boolean(waiting && workers.controller));
    };
    if (workers.controller) showStatus('offlineReady');
    checkWaiting();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', checkWaiting);
    });
  }).catch(() => {
    if (!workers.controller) showStatus('offlineUnavailable');
  });
}
