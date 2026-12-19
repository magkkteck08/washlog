'use client';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { STAFF_PROFILE } from '@/lib/staff-profile';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  CalendarDays,
  Car,
  Database,
  LayoutDashboard,
  Lock,
  Wallet,
  Wifi,
  WifiOff,
} from 'lucide-react';

let washlogNavTimer: ReturnType<typeof setTimeout> | null = null;

function handleWashlogNavClick(e: ReactMouseEvent<HTMLElement>) {
  if (washlogNavTimer !== null) {
    clearTimeout(washlogNavTimer);
    washlogNavTimer = null;
  }
  const target = e.target as Element | null;
  const anchor = target ? (target.closest('a[href]') as HTMLAnchorElement | null) : null;
  if (!anchor) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const hrefAttr = anchor.getAttribute('href') || '';
  if (!hrefAttr.startsWith('/')) return;
  const targetUrl = new URL(anchor.href, window.location.href);
  if (targetUrl.origin !== window.location.origin) return;
  const startPath = window.location.pathname;
  const dest = targetUrl.pathname + targetUrl.search + targetUrl.hash;
  if (targetUrl.pathname === startPath && targetUrl.search === window.location.search) {
    e.preventDefault();
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    e.preventDefault();
    e.stopPropagation();
    window.location.assign(dest);
    return;
  }
  washlogNavTimer = setTimeout(() => {
    washlogNavTimer = null;
    if (window.location.pathname === startPath && startPath !== targetUrl.pathname) {
      window.location.assign(dest);
    }
  }, 400);
}

import { AuthGate, useAuth } from '@/components/AuthGate';
import { getLagosDateKey } from '@/lib/dates';
import { useIsClient, useOnlineStatus, useWashLogInit } from '@/lib/use-washlog';

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: LayoutDashboard },
  { href: '/worklog', label: 'WorkLog', icon: Car },
  { href: '/money', label: 'Money', icon: Wallet },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/reports', label: 'Reports', icon: BarChart3 },
  { href: '/data', label: 'Data', icon: Database },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <AppShellInner>{children}</AppShellInner>
    </AuthGate>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isClient = useIsClient();
  const isOnline = useOnlineStatus();
  const { ready, error } = useWashLogInit();
  const { lock } = useAuth();

  const todayLabel = isClient ? getLagosDateKey() : '';

  return (
    <div className="min-h-[100dvh] washlog-canvas flex flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80 pt-[env(safe-area-inset-top)]">
        <div className="max-w-lg mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-sm">
              W
            </div>
            <div className="min-w-0">
              <p className="text-[15px] font-bold leading-tight text-slate-900 truncate">
                WashLog
              </p>
              <p className="text-[11px] leading-tight text-slate-500 truncate">
                {todayLabel ? `${STAFF_PROFILE.company} \u00B7 ${todayLabel}` : `${STAFF_PROFILE.company} \u00B7 ${STAFF_PROFILE.role}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[11px] font-semibold ${
                isOnline ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70' : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300/70'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden min-[380px]:inline">{isOnline ? 'Online' : 'Offline'}</span>
            </span>
            <button
              type="button"
              onClick={lock}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 active:scale-95 transition"
              title="Lock WashLog"
              aria-label="Lock WashLog"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-3 sm:px-4 pt-4 pb-28">
        {error ? (
          <div className="mb-3 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <p className="font-semibold">Local storage error</p>
            <p className="mt-0.5">{error}</p>
          </div>
        ) : !ready ? (
          <div className="mb-3 rounded-xl bg-white/80 border border-slate-200/70 px-3 py-2 text-[11px] text-slate-500">
            Initializing local database...
          </div>
        ) : null}
        {children}
      </main>

      <nav
        aria-label="Primary navigation"
        className="touch-manipulation pointer-events-auto fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)]"
       onClickCapture={handleWashlogNavClick}>
        <div className="max-w-lg mx-auto grid grid-cols-6 px-1 py-1 gap-0.5">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                prefetch={true}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 min-h-[54px] rounded-xl touch-manipulation select-none transition-transform duration-75 active:scale-95 ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-bold'
                    : 'text-slate-500 hover:text-slate-800 active:bg-emerald-50 active:text-emerald-800'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] sm:w-5 sm:h-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
                <span className="text-[10px] leading-tight tracking-tight whitespace-nowrap">
                  {label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}