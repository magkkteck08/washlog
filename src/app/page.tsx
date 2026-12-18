'use client';
import { STAFF_PROFILE } from '@/lib/staff-profile';

import { ClientReady } from '@/components/ClientReady';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, Car, PiggyBank, Wallet } from 'lucide-react';
import {
  getLagosDateKey,
  getMonthRange,
  getWeekRange,
  getYearRange,
  type DateRange,
} from '@/lib/dates';
import { db } from '@/lib/db';
import { calculatePeriodSummary } from '@/lib/ledger';
import { formatNaira } from '@/lib/money';

type FilterPreset = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

const FILTER_OPTIONS: Array<{ id: FilterPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
];

function DashboardPageContent() {
  const today = getLagosDateKey();
  const [filter, setFilter] = useState<FilterPreset>('today');
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(today);

  const data = useLiveQuery(async () => {
    const [accounts, transactions, carWashes, allocations, savingsGoals] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.car_washes.toArray(),
      db.allocations.toArray(),
      db.savings_goals.toArray(),
    ]);
    return { accounts, transactions, carWashes, allocations, savingsGoals };
  }, []);

  const activeRange = useMemo<DateRange | undefined>(() => {
    switch (filter) {
      case 'today':
        return { startDate: today, endDate: today };
      case 'week':
        return getWeekRange(today);
      case 'month':
        return getMonthRange(today);
      case 'year':
        return getYearRange(today);
      case 'custom': {
        if (!customStart || !customEnd) return undefined;
        return customStart <= customEnd
          ? { startDate: customStart, endDate: customEnd }
          : { startDate: customEnd, endDate: customStart };
      }
      case 'all':
        return undefined;
    }
  }, [filter, today, customStart, customEnd]);

  const computed = useMemo(() => {
    if (!data) return null;
    const base = {
      accounts: data.accounts,
      transactions: data.transactions,
      carWashes: data.carWashes,
      allocations: data.allocations,
    };

    const selected = calculatePeriodSummary({ ...base, range: activeRange });
    const todaySum = calculatePeriodSummary({
      ...base,
      range: { startDate: today, endDate: today },
    });
    const weekSum = calculatePeriodSummary({ ...base, range: getWeekRange(today) });
    const monthSum = calculatePeriodSummary({ ...base, range: getMonthRange(today) });
    const lifetime = calculatePeriodSummary(base);

    const activeGoal =
      data.savingsGoals
        .filter((g) => !g.isDeleted && g.isActive && g.effectiveFrom <= today)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ??
      data.savingsGoals.find((g) => !g.isDeleted && g.isActive);

    return { selected, todaySum, weekSum, monthSum, lifetime, activeGoal };
  }, [data, activeRange, today]);

  if (!computed) {
    return <div className="py-10 text-center text-sm text-slate-500">Loading balances...</div>;
  }

  const { selected, todaySum, weekSum, monthSum, lifetime, activeGoal } = computed;
  const minTargetKobo = activeGoal?.minDailyKobo ?? 100_000;
  const preferredTargetKobo = activeGoal?.preferredDailyKobo ?? 150_000;
  const progressPct =
    preferredTargetKobo > 0
      ? Math.min(100, Math.max(0, Math.round((todaySum.netSavingsKobo / preferredTargetKobo) * 100)))
      : 0;
  const minMarkerPct =
    preferredTargetKobo > 0 ? Math.min(100, Math.round((minTargetKobo / preferredTargetKobo) * 100)) : 67;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-br from-emerald-800 via-emerald-900 to-slate-900 text-white p-4 shadow-md">
        <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-white/15">
          <div className="min-w-0">
            <p className="text-sm font-bold text-white leading-tight truncate">
              {STAFF_PROFILE.name}
            </p>
            <p className="text-[11px] text-emerald-100/85 leading-tight truncate">
              {STAFF_PROFILE.company}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-white/15 ring-1 ring-white/25 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-50">
            {STAFF_PROFILE.role}
          </span>
        </div>
        <p className="text-xs font-medium text-emerald-100">Core principle</p>
        <p className="mt-1 text-sm leading-snug">
          Where your money came from, where it went, what you saved, and what you actually have.
        </p>
        <div className="mt-3 flex gap-2">
          <Link
            href="/worklog"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-bold text-emerald-900 shadow-sm active:scale-[0.98] transition"
          >
            <Car className="w-3.5 h-3.5" />
            Log car wash
          </Link>
          <Link
            href="/money"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 ring-1 ring-white/25 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/20 active:scale-[0.98] transition"
          >
            <Wallet className="w-3.5 h-3.5" />
            Money
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Period Filters */}
      <section className="space-y-2">
        <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                filter === opt.id
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-white text-slate-700 border border-slate-200/80'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {filter === 'custom' && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3">
            <label className="text-xs text-slate-600">
              Start date
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
              />
            </label>
            <label className="text-xs text-slate-600">
              End date
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
              />
            </label>
          </div>
        )}
      </section>

      {/* Financial Overview */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Financial overview</h2>
          <span className="text-[11px] text-slate-500">
            {activeRange ? `${activeRange.startDate} to ${activeRange.endDate}` : 'All time'}
          </span>
        </div>

        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2.5">
          <MetricCard
            label="Personal earnings"
            value={formatNaira(selected.totalPersonalEarningsKobo)}
            tone="emerald"
          />
          <MetricCard label="Total expenses" value={formatNaira(selected.totalExpensesKobo)} tone="rose" />
          <MetricCard label="Savings (period)" value={formatNaira(selected.netSavingsKobo)} tone="sky" />
          <MetricCard
            label="Available (Cash + Bank)"
            value={formatNaira(selected.availableBalanceKobo)}
            tone="slate"
          />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
          <MiniStat label="Cash balance" value={formatNaira(selected.cashBalanceKobo)} />
          <MiniStat label="Bank balance" value={formatNaira(selected.bankBalanceKobo)} />
          <MiniStat label="Savings balance" value={formatNaira(selected.savingsBalanceKobo)} />
        </div>
      </section>

      {/* Revenue vs Personal Breakdown */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Car wash split (selected period)</h2>
          <span className="text-xs font-medium text-slate-600">{selected.carsWashedCount} {selected.carsWashedCount === 1 ? 'car' : 'cars'}</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-slate-500">Total customer revenue</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {formatNaira(selected.totalCustomerRevenueKobo)}
            </p>
          </div>
          <div className="rounded-lg bg-emerald-50 p-2.5">
            <p className="text-emerald-700">Your personal share</p>
            <p className="mt-0.5 text-sm font-bold text-emerald-900">
              {formatNaira(selected.carWashPersonalEarningsKobo)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-slate-500">Colleague share</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">
              {formatNaira(selected.colleagueEarningsKobo)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-slate-500">Business share</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800">
              {formatNaira(selected.businessEarningsKobo)}
            </p>
          </div>
        </div>
      </section>

      {/* Work Overview */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Work overview</h2>
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-lg border border-slate-100 p-2.5">
            <p className="text-slate-500">Today</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {todaySum.carsWashedCount} {todaySum.carsWashedCount === 1 ? 'car' : 'cars'}
            </p>
            <p className="text-emerald-700 font-semibold">
              {formatNaira(todaySum.totalPersonalEarningsKobo)} earned
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 p-2.5">
            <p className="text-slate-500">This week (Mon–Sun)</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {weekSum.carsWashedCount} {weekSum.carsWashedCount === 1 ? 'car' : 'cars'}
            </p>
            <p className="text-emerald-700 font-semibold">
              {formatNaira(weekSum.totalPersonalEarningsKobo)} earned
            </p>
          </div>
          <div className="col-span-2 rounded-lg border border-slate-100 p-2.5 flex items-center justify-between">
            <div>
              <p className="text-slate-500">This month</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {monthSum.carsWashedCount} {monthSum.carsWashedCount === 1 ? 'car washed' : 'cars washed'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-slate-500">Personal earnings</p>
              <p className="mt-0.5 text-sm font-bold text-emerald-700">
                {formatNaira(monthSum.totalPersonalEarningsKobo)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Savings Overview */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <PiggyBank className="w-4 h-4 text-sky-700" />
            Savings overview
          </h2>
          <span className="text-[11px] font-medium text-slate-500">
            Target {formatNaira(minTargetKobo)}–{formatNaira(preferredTargetKobo)}/day
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600">Saved today</span>
            <span className="font-bold text-slate-900">
              {formatNaira(todaySum.netSavingsKobo)} / {formatNaira(preferredTargetKobo)} ({progressPct}%)
            </span>
          </div>
          <div className="relative h-3 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-sky-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-slate-700"
              style={{ left: `${minMarkerPct}%` }}
              title={`Minimum target ${formatNaira(minTargetKobo)}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
          <MiniStat label="Weekly saved" value={formatNaira(weekSum.netSavingsKobo)} />
          <MiniStat label="Monthly saved" value={formatNaira(monthSum.netSavingsKobo)} />
          <MiniStat label="Lifetime saved" value={formatNaira(lifetime.netSavingsKobo)} />
        </div>
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'emerald' | 'rose' | 'sky' | 'slate';
}) {
  const styles = {
    emerald: 'bg-emerald-50 border-emerald-100 text-emerald-900',
    rose: 'bg-rose-50 border-rose-100 text-rose-900',
    sky: 'bg-sky-50 border-sky-100 text-sky-900',
    slate: 'bg-slate-50 border-slate-200 text-slate-900',
  }[tone];

  return (
    <div className={`rounded-xl border p-3 min-w-0 ${styles}`}>
      <p className="text-[11px] font-medium opacity-80">{label}</p>
      <p className="mt-1 text-base font-bold tracking-tight tabular-nums truncate">{value}</p>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] text-slate-500">{label}</p>
      <p className="text-xs font-bold text-slate-900 tabular-nums truncate">{value}</p>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <ClientReady
      fallback={
        <div className="py-10 text-center text-sm text-slate-500">Loading dashboard...</div>
      }
    >
      <DashboardPageContent />
    </ClientReady>
  );
}
