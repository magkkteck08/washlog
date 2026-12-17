'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const INSTALL_DISMISSED_KEY = 'washlog.pwa.installDismissed.v1';

export function ServiceWorkerRegister() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(true);
  const [showIosHint, setShowIosHint] = useState(false);
  const refreshingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const nav = window.navigator as Navigator & { standalone?: boolean };
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
    const wasDismissed = (() => {
      try {
        return window.localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
      } catch {
        return false;
      }
    })();

    setInstallDismissed(isStandalone || wasDismissed);

    if (!isStandalone && !wasDismissed && /iPad|iPhone|iPod/.test(window.navigator.userAgent)) {
      setShowIosHint(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (!isStandalone && !wasDismissed) {
        setInstallEvent(e as BeforeInstallPromptEvent);
      }
    };

    const onInstalled = () => {
      setInstallEvent(null);
      setShowIosHint(false);
      setInstallDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if (!('serviceWorker' in window.navigator) || process.env.NODE_ENV !== 'production') {
      return () => {
        window.removeEventListener('beforeinstallprompt', onBeforeInstall);
        window.removeEventListener('appinstalled', onInstalled);
      };
    }

    let cleanupSw = () => {};

    const onControllerChange = () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      window.location.reload();
    };

    window.navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    window.navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }

        const watchInstalling = (worker: ServiceWorker) => {
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && window.navigator.serviceWorker.controller) {
              setWaitingWorker(worker);
              setUpdateDismissed(false);
            }
          });
        };

        if (reg.installing) watchInstalling(reg.installing);

        const onUpdateFound = () => {
          if (reg.installing) watchInstalling(reg.installing);
        };
        reg.addEventListener('updatefound', onUpdateFound);

        const onVisibility = () => {
          if (document.visibilityState === 'visible' && window.navigator.onLine) {
            reg.update().catch(() => {});
          }
        };
        document.addEventListener('visibilitychange', onVisibility);

        const hourly = window.setInterval(() => {
          if (window.navigator.onLine) reg.update().catch(() => {});
        }, 60 * 60 * 1000);

        cleanupSw = () => {
          reg.removeEventListener('updatefound', onUpdateFound);
          document.removeEventListener('visibilitychange', onVisibility);
          window.clearInterval(hourly);
        };
      })
      .catch((err) => console.error('Service worker registration failed:', err));

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      cleanupSw();
    };
  }, []);

  function applyUpdate() {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }

  async function triggerInstall() {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallDismissed(true);
      }
    } finally {
      setInstallEvent(null);
    }
  }

  function dismissInstall() {
    setInstallDismissed(true);
    setShowIosHint(false);
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }

  const showUpdate = Boolean(waitingWorker) && !updateDismissed;
  const showAndroidInstall = Boolean(installEvent) && !installDismissed && !showUpdate;
  const showIosInstall = showIosHint && !installDismissed && !showUpdate && !showAndroidInstall;

  if (!showUpdate && !showAndroidInstall && !showIosInstall) return null;

  return (
    <div className="no-print fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-50 px-3 pointer-events-none">
      <div className="max-w-lg mx-auto pointer-events-auto">
        {showUpdate && (
          <div className="rounded-2xl bg-slate-900 text-white p-3 shadow-xl ring-1 ring-white/15 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
              <p className="text-xs font-medium leading-snug">
                A new version of WashLog is ready.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={applyUpdate}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
              >
                Update
              </button>
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
                aria-label="Dismiss update notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {showAndroidInstall && (
          <div className="rounded-2xl bg-emerald-900 text-white p-3 shadow-xl ring-1 ring-emerald-400/30 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Download className="w-4 h-4 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight">Install WashLog</p>
                <p className="text-[11px] text-emerald-100/85 leading-tight truncate">
                  Opens instantly from your home screen offline.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={triggerInstall}
                className="rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-emerald-950"
              >
                Install
              </button>
              <button
                type="button"
                onClick={dismissInstall}
                className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/10"
                aria-label="Dismiss install banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {showIosInstall && (
          <div className="rounded-2xl bg-emerald-900 text-white p-3 shadow-xl ring-1 ring-emerald-400/30 flex items-center justify-between gap-2">
            <p className="text-[11px] leading-snug text-emerald-50">
              Install WashLog on your home screen: tap <strong>Share</strong>, then{' '}
              <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={dismissInstall}
              className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/10 shrink-0"
              aria-label="Dismiss install tip"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}