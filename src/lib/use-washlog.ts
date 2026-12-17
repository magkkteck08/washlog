'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { db } from '@/lib/db';
import { seedDefaults } from '@/lib/washlog-service';

const emptySubscribe = () => () => {};

export function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function subscribeOnline(callback: () => void): () => void {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

let initPromise: Promise<void> | null = null;

export function useWashLogInit(): { ready: boolean; error: string | null } {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!initPromise) {
      initPromise = seedDefaults(db);
    }
    initPromise
      .then(() => {
        if (active) setReady(true);
      })
      .catch((err: unknown) => {
        initPromise = null;
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to open local database.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return { ready, error };
}