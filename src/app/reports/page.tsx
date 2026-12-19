'use client';
import { OwnerDailyReportPanel } from '@/components/reports/OwnerDailyReportPanel';
import { ShareRoundupPanel } from '@/components/reports/ShareRoundupPanel';
import { STAFF_PROFILE } from '@/lib/staff-profile';

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, ChevronLeft, ChevronRight } from 'lucide-react';
import { ClientReady } from '@/components/ClientReady';
import { EmptyCard, MiniMetric } from '@/components/money/shared';
import {
  formatMonthTitle,
  formatShortDate,
  formatShortRange,
  shiftDays,
  shiftMonths,
  shiftYears,
} from '@/components/reports/date-nav';
import { type DateRange, getLagosDateKey, getMonthRange, getWeekRange, getYearRange } from '@/lib/dates';
import { db } from '@/lib/db';
import { calculatePeriodSummary } from '@/lib/ledger';
import { formatNaira } from '@/lib/money';
import type { ExpenseMeta } from '@/lib/types';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'lifetime';

const PERIODS: Array<{ id: ReportPeriod; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'lifetime', label: 'Lifetime' },
];

function ReportsPageContent() {
  const today = getLagosDateKey();
  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [anchor, setAnchor] = useState(today);

  const data = useLiveQuery(async () => {
    const [accounts, transactions, carWashes, allocations, expenses] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.car_washes.toArray(),
      db.allocations.toArray(),
      db.expenses.toArray(),
    ]);

    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive),
      transactions: transactions.filter((t) => !t.isDeleted),
      carWashes: carWashes.filter((cw) => !cw.isDeleted),
      allocations: allocations.filter((al) => !al.isDeleted),
      expenses: expenses.filter((e) => !e.isDeleted),
    };
  }, []);

  const range: DateRange | undefined = useMemo(() => {
    if (period === 'daily') return { startDate: anchor, endDate: anchor };
    if (period === 'weekly') return getWeekRange(anchor);
    if (period === 'monthly') return getMonthRange(anchor);
    if (period === 'yearly') return getYearRange(anchor);
    return undefined;
  }, [period, anchor]);

  const periodLabel = useMemo(() => {
    if (period === 'lifetime') return 'All recorded history';
    if (period === 'daily') return formatShortDate(anchor);
    if (period === 'monthly') return formatMonthTitle(anchor);
    if (period === 'yearly') return anchor.slice(0, 4);
    return range ? formatShortRange(range.startDate, range.endDate) : '';
  }, [period, anchor, range]);

  const summary = useMemo(() => {
    if (!data) return null;
    return calculatePeriodSummary({
      accounts: data.accounts,
      transactions: data.transactions,
      carWashes: data.carWashes,
      allocations: data.allocations,
      range,
    });
  }, [data, range]);

  const categoryBreakdown = useMemo(() => {
    if (!data) return [];
    const metaByTx = new Map<string, ExpenseMeta>();
    for (const meta of data.expenses) metaByTx.set(meta.transactionId, meta);

    const totals = new Map<string, { name: string; amountKobo: number; count: number }>();
    for (const tx of data.transactions) {
      if (tx.type !== 'expense') continue;
      if (range && (tx.effectiveDate < range.startDate || tx.effectiveDate > range.endDate)) {
        continue;
      }
      const name = metaByTx.get(tx.id)?.categoryNameSnapshot ?? 'Uncategorized';
      const prev = totals.get(name) ?? { name, amountKobo: 0, count: 0 };
      prev.amountKobo += tx.amountKobo;
      prev.count += 1;
      totals.set(name, prev);
    }

    return Array.from(totals.values()).sort((a, b) => b.amountKobo - a.amountKobo);
  }, [data, range]);

  function stepAnchor(dir: -1 | 1) {
    if (period === 'daily') setAnchor((a) => shiftDays(a, dir));
    else if (period === 'weekly') setAnchor((a) => shiftDays(a, dir * 7));
    else if (period === 'monthly') setAnchor((a) => shiftMonths(a, dir));
    else if (period === 'yearly') setAnchor((a) => shiftYears(a, dir));
  }

  if (!data || !summary) {
    return <div className="py-10 text-center text-sm text-slate-500">Loading reports...</div>;
  }

  const netAfterExpensesKobo = summary.totalPersonalEarningsKobo - summary.totalExpensesKobo;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-emerald-800 to-slate-900 text-white px-3.5 py-2.5 shadow-sm">
        <p className="text-xs font-bold truncate">
          {STAFF_PROFILE.name} <span className="font-normal text-emerald-100/85">&middot; {STAFF_PROFILE.company}</span>
        </p>
        <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-50">
          {STAFF_PROFILE.role}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <BarChart3 className="w-5 h-5 text-emerald-700" />
        <h1 className="text-lg font-bold text-slate-900">Reports</h1>
      </div>

      <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5 sm:grid sm:grid-cols-5">
        {PERIODS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPeriod(item.id)}
            className={`shrink-0 min-w-[66px] sm:min-w-0 whitespace-nowrap rounded-xl py-2 px-2.5 sm:px-1 text-[11px] font-semibold transition-colors ${
              period === item.id
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200/80'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm px-3 py-2.5 flex items-center justify-between gap-2">
        {period !== 'lifetime' ? (
          <button
            type="button"
            onClick={() => stepAnchor(-1)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="Previous period"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : (
          <span className="w-7" />
        )}
        <div className="text-center">
          <p className="text-sm font-bold text-slate-900">{periodLabel}</p>
          {period === 'weekly' && (
            <p className="text-[10px] text-slate-500">Monday &ndash; Sunday</p>
          )}
        </div>
        {period !== 'lifetime' ? (
          <div className="flex items-center gap-1">
            {anchor !== today && (
              <button
                type="button"
                onClick={() => setAnchor(today)}
                className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700"
              >
                Today
              </button>
            )}
            <button
              type="button"
              onClick={() => stepAnchor(1)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <span className="w-7" />
        )}
      </div>

      {/* Personal Cashflow */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2.5">
        <h2 className="text-sm font-bold text-slate-900">Personal cashflow</h2>
        <ReportRow label="Car wash share (yours)" value={formatNaira(summary.carWashPersonalEarningsKobo)} tone="pos" />
        <ReportRow label="Other income" value={formatNaira(summary.otherIncomeKobo)} tone="pos" />
        <ReportRow label="Total personal earnings" value={formatNaira(summary.totalPersonalEarningsKobo)} bold />
        <ReportRow label="Total expenses" value={`-${formatNaira(summary.totalExpensesKobo)}`} tone="neg" />
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-sm">
          <span className="font-bold text-slate-900">Net after expenses</span>
          <span className={`font-bold ${netAfterExpensesKobo >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
            {netAfterExpensesKobo > 0 ? '+' : ''}
            {formatNaira(netAfterExpensesKobo)}
          </span>
        </div>
        {summary.totalAdjustmentsKobo !== 0 && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            Reconciliation adjustments (excluded from income/expenses):{' '}
            <strong>
              {summary.totalAdjustmentsKobo > 0 ? '+' : ''}
              {formatNaira(summary.totalAdjustmentsKobo)}
            </strong>
          </p>
        )}
      </section>

      {/* Savings Flow */}
      <section className="rounded-2xl bg-sky-50 border border-sky-200/80 shadow-sm p-4 space-y-2">
        <h2 className="text-sm font-bold text-sky-900">Savings movement</h2>
        <ReportRow label="Transferred in" value={`+${formatNaira(summary.savingsTransferredInKobo)}`} tone="sky" />
        <ReportRow label="Withdrawn to Cash/Bank" value={`-${formatNaira(summary.savingsWithdrawnKobo)}`} tone="warn" />
        <ReportRow label="Spent directly from Savings" value={`-${formatNaira(summary.savingsSpentKobo)}`} tone="neg" />
        <div className="pt-2 border-t border-sky-200/80 flex items-center justify-between text-sm">
          <span className="font-bold text-sky-950">Net savings change</span>
          <span className={`font-bold ${summary.netSavingsKobo >= 0 ? 'text-sky-800' : 'text-rose-700'}`}>
            {summary.netSavingsKobo > 0 ? '+' : ''}
            {formatNaira(summary.netSavingsKobo)}
          </span>
        </div>
      </section>

      {/* Car wash work vs personal share */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2">
        <h2 className="text-sm font-bold text-slate-900">Car wash revenue breakdown</h2>
        <p className="text-[11px] text-slate-500">
          Customer revenue is tracked separately from your personal earnings.
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-[10px] text-slate-500">Cars washed</p>
            <p className="text-base font-bold text-slate-900">{summary.carsWashedCount}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5">
            <p className="text-[10px] text-slate-500">Customer revenue</p>
            <p className="text-base font-bold text-slate-900">{formatNaira(summary.totalCustomerRevenueKobo)}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 pt-1 text-center">
          <MiniMetric label="Your share" value={formatNaira(summary.carWashPersonalEarningsKobo)} />
          <MiniMetric label="Colleague" value={formatNaira(summary.colleagueEarningsKobo)} />
          <MiniMetric label="Business" value={formatNaira(summary.businessEarningsKobo)} />
        </div>
      </section>

      {/* Expense Breakdown */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Expenses by category</h2>
          <span className="text-xs font-semibold text-rose-700">
            {formatNaira(summary.totalExpensesKobo)}
          </span>
        </div>
        {categoryBreakdown.length === 0 ? (
          <EmptyCard text="No expenses recorded in this period." />
        ) : (
          <div className="space-y-2.5">
            {categoryBreakdown.map((item) => {
              const pct =
                summary.totalExpensesKobo > 0
                  ? Math.round((item.amountKobo / summary.totalExpensesKobo) * 100)
                  : 0;
              return (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {item.name} <span className="text-slate-400">({item.count})</span>
                    </span>
                    <span className="font-bold text-slate-900">
                      {formatNaira(item.amountKobo)}{' '}
                      <span className="font-normal text-slate-500">{pct}%</span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-rose-500 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Closing Balances */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-2.5">
        <h2 className="text-sm font-bold text-slate-900">
          Closing balances {range ? `(as of ${formatShortDate(range.endDate)})` : '(current)'}
        </h2>
        <div className="grid grid-cols-3 gap-2 text-center">
          <MiniMetric label="Cash" value={formatNaira(summary.cashBalanceKobo)} />
          <MiniMetric label="Bank" value={formatNaira(summary.bankBalanceKobo)} />
          <MiniMetric label="Savings" value={formatNaira(summary.savingsBalanceKobo)} />
        </div>
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-600">Available (Cash + Bank)</span>
          <strong className="text-slate-900">{formatNaira(summary.availableBalanceKobo)}</strong>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">Total money (all accounts)</span>
          <strong className="text-emerald-800">{formatNaira(summary.totalMoneyKobo)}</strong>
        </div>
      </section>
          <OwnerDailyReportPanel />
      <ShareRoundupPanel />
    </div>
  );
}

function ReportRow({
  label,
  value,
  tone,
  bold,
}: {
  label: string;
  value: string;
  tone?: 'pos' | 'neg' | 'sky' | 'warn';
  bold?: boolean;
}) {
  const color =
    tone === 'pos'
      ? 'text-emerald-700'
      : tone === 'neg'
        ? 'text-rose-700'
        : tone === 'sky'
          ? 'text-sky-800'
          : tone === 'warn'
            ? 'text-amber-700'
            : 'text-slate-900';

  return (
    <div className="flex items-center justify-between text-xs">
      <span className={bold ? 'font-bold text-slate-900' : 'text-slate-600'}>{label}</span>
      <span className={`${bold ? 'font-bold' : 'font-semibold'} ${color} tabular-nums`}>{value}</span>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <ClientReady
      fallback={<div className="py-10 text-center text-sm text-slate-500">Loading reports...</div>}
    >
      <ReportsPageContent />
    </ClientReady>
  );
}