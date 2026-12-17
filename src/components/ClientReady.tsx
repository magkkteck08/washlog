'use client';

import { useIsClient } from '@/lib/use-washlog';

export function ClientReady({
  children,
  fallback,
}: {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const isClient = useIsClient();
  if (!isClient) {
    return (
      fallback ?? (
        <div className="py-10 text-center text-sm text-slate-500">Loading...</div>
      )
    );
  }
  return <>{children}</>;
}