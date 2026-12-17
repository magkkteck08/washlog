'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { ClientReady } from '@/components/ClientReady';
import { EmptyCard, MiniMetric } from '@/components/money/shared';
import {
  formatMonthTitle,
  formatShortDate,
  getMonthCalendarCells,
  shiftMonths,
} from '@/components/reports/date-nav';
import { getLagosDateKey, getMonthRange } from '@/lib/dates';
import { db } from '@/lib/db';
import { calculatePeriodSummary } from '@/lib/ledger';
import { formatNaira } from '@/lib/money';
import { getActiveGoalForDate } from '@/lib/money-service';
import type { Account, ExpenseMeta } from '@/lib/types';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

interface DayTotals {
  incomeKobo: number;
  expenseKobo: number;
  savingsNetKobo: number;
  carsCount: number;
}

function CalendarPageContent() {
  const today = getLagosDateKey();
  const [monthAnchor, setMonthAnchor] = useState(`${today.slice(0, 7)}-01`);
  const [selectedDate, setSelectedDate] = useState(today);

  const data = useLiveQuery(async () => {
    const [accounts, transactions, carWashes, allocations, expenses, savingsGoals] =
      await Promise.all([
        db.accounts.toArray(),
        db.transactions.toArray(),
        db.car_washes.toArray(),
        db.allocations.toArray(),
        db.expenses.toArray(),
        db.savings_goals.toArray(),
      ]);

    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive),
      transactions: transactions
        .filter((t) => !t.isDeleted)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
      carWashes: carWashes.filter((cw) => !cw.isDeleted),
      allocations: allocations.filter((al) => !al.isDeleted),
      expenses: expenses.filter((e) => !e.isDeleted),
      savingsGoals: savingsGoals.filter((g) => !g.isDeleted && g.isActive),
    };
  }, []);

  const cells = useMemo(() => getMonthCalendarCells(monthAnchor), [monthAnchor]);
  const monthRange = useMemo(() => getMonthRange(monthAnchor), [monthAnchor]);

  const accountsById = useMemo(() => {
    const map = new Map<string, Account>();
    for (const acc of data?.accounts ?? []) map.set(acc.id, acc);
    return map;
  }, [data]);

  const savingsIds = useMemo(
    () => new Set((data?.accounts ?? []).filter((a) => a.type === 'savings').map((a) => a.id)),
    [data],
  );

  const expenseMetaByTxId = useMemo(() => {
    const map = new Map<string, ExpenseMeta>();
    for (const meta of data?.expenses ?? []) map.set(meta.transactionId, meta);
    return map;
  }, [data]);

  const dayTotals = useMemo(() => {
    const map = new Map<string, DayTotals>();
    if (!data) return map;

    const get = (dateKey: string): DayTotals => {
      const existing = map.get(dateKey);
      if (existing) return existing;
      const fresh: DayTotals = { incomeKobo: 0, expenseKobo: 0, savingsNetKobo: 0, carsCount: 0 };
      map.set(dateKey, fresh);
      return fresh;
    };

    for (const cw of data.carWashes) {
      if (cw.effectiveDate >= monthRange.startDate && cw.effectiveDate <= monthRange.endDate) {
        get(cw.effectiveDate).carsCount += 1;
      }
    }

    for (const tx of data.transactions) {
      if (tx.effectiveDate < monthRange.startDate || tx.effectiveDate > monthRange.endDate) {
        continue;
      }
      const d = get(tx.effectiveDate);
      if (tx.type === 'income') {
        d.incomeKobo += tx.amountKobo;
      } else if (tx.type === 'expense') {
        d.expenseKobo += tx.amountKobo;
        if (tx.accountId && savingsIds.has(tx.accountId)) {
          d.savingsNetKobo -= tx.amountKobo;
        }
      } else if (tx.type === 'transfer') {
        const fromSav = tx.fromAccountId ? savingsIds.has(tx.fromAccountId) : false;
        const toSav = tx.toAccountId ? savingsIds.has(tx.toAccountId) : false;
        if (!fromSav && toSav) d.savingsNetKobo += tx.amountKobo;
        else if (fromSav && !toSav) d.savingsNetKobo -= tx.amountKobo;
      }
    }

    return map;
  }, [data, monthRange, savingsIds]);

  const monthSummary = useMemo(() => {
    if (!data) return null;
    return calculatePeriodSummary({
      accounts: data.accounts,
      transactions: data.transactions,
      carWashes: data.carWashes,
      allocations: data.allocations,
      range: monthRange,
    });
  }, [data, monthRange]);

  const selectedSummary = useMemo(() => {
    if (!data) return null;
    return calculatePeriodSummary({
      accounts: data.accounts,
      transactions: data.transactions,
      carWashes: data.carWashes,
      allocations: data.allocations,
      range: { startDate: selectedDate, endDate: selectedDate },
    });
  }, [data, selectedDate]);

  const selectedGoal = useMemo(
    () => getActiveGoalForDate(data?.savingsGoals ?? [], selectedDate),
    [data, selectedDate],
  );

  const selectedTx = useMemo(
    () => (data?.transactions ?? []).filter((t) => t.effectiveDate === selectedDate),
    [data, selectedDate],
  );

  function goMonth(delta: -1 | 1) {
    setMonthAnchor((m) => shiftMonths(m, delta));
  }

  function jumpToday() {
    setMonthAnchor(`${today.slice(0, 7)}-01`);
    setSelectedDate(today);
  }

  if (!data || !monthSummary || !selectedSummary) {
    return <div className="py-10 text-center text-sm text-slate-500">Loading calendar...</div>;
  }

  let daysMetMin = 0;
  for (const [dateKey, totals] of dayTotals.entries()) {
    const goal = getActiveGoalForDate(data.savingsGoals, dateKey);
    if (totals.savingsNetKobo >= goal.minDailyKobo) daysMetMin += 1;
  }

  const metMin = selectedSummary.netSavingsKobo >= selectedGoal.minDailyKobo;
  const metPref = selectedSummary.netSavingsKobo >= selectedGoal.preferredDailyKobo;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-emerald-700" />
          <h1 className="text-lg font-bold text-slate-900">Calendar</h1>
        </div>
        <button
          type="button"
          onClick={jumpToday}
          className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
        >
          Today
        </button>
      </div>

      {/* Month header + Grid */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3 space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => goMonth(-1)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="Previous month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <p className="text-sm font-bold text-slate-900">{formatMonthTitle(monthAnchor)}</p>
          <button
            type="button"
            onClick={() => goMonth(1)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            aria-label="Next month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-500">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((dateKey, idx) => {
            if (!dateKey) return <div key={`blank-${idx}`} className="h-12" />;

            const dayNum = Number(dateKey.slice(8, 10));
            const totals = dayTotals.get(dateKey);
            const isSelected = dateKey === selectedDate;
            const isToday = dateKey === today;
            const hasIncome = Boolean(totals && (totals.incomeKobo > 0 || totals.carsCount > 0));
            const hasExpense = Boolean(totals && totals.expenseKobo > 0);
            const goal = getActiveGoalForDate(data.savingsGoals, dateKey);
            const hasSavingsHit = Boolean(totals && totals.savingsNetKobo >= goal.minDailyKobo);
            const hasSavingsDrop = Boolean(totals && totals.savingsNetKobo < 0);

            return (
              <button
                key={dateKey}
                type="button"
                onClick={() => setSelectedDate(dateKey)}
                className={`min-h-[44px] h-11 sm:h-12 rounded-xl flex flex-col items-center justify-center gap-1 border text-xs transition-colors ${
                  isSelected
                    ? 'bg-emerald-700 text-white border-emerald-700 font-bold shadow-sm'
                    : isToday
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-400 font-bold'
                      : 'bg-white text-slate-800 border-slate-100 hover:bg-slate-50'
                }`}
              >
                <span className="leading-none">{dayNum}</span>
                <span className="flex items-center gap-0.5 h-1.5">
                  {hasIncome && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                  {hasExpense && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                  {hasSavingsHit && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                  {hasSavingsDrop && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Earned
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> Spent
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-400" /> Min saved
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400" /> Savings down
          </span>
        </div>

        <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 text-center">
          <MiniMetric label="Earned" value={formatNaira(monthSummary.totalPersonalEarningsKobo)} />
          <MiniMetric label="Spent" value={formatNaira(monthSummary.totalExpensesKobo)} />
          <MiniMetric label="Net saved" value={formatNaira(monthSummary.netSavingsKobo)} />
          <MiniMetric label="Min hit" value={`${daysMetMin}d`} />
        </div>
      </section>

      {/* Selected Day Drill-Down */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">{formatShortDate(selectedDate)}</h2>
            <p className="text-[11px] text-slate-500">
              {selectedSummary.carsWashedCount} car{selectedSummary.carsWashedCount === 1 ? '' : 's'} washed &middot; Revenue {formatNaira(selectedSummary.totalCustomerRevenueKobo)}
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              metPref
                ? 'bg-sky-100 text-sky-800'
                : metMin
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            {metPref ? 'Preferred goal' : metMin ? 'Min goal met' : 'Below goal'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <MiniMetric label="Personal in" value={formatNaira(selectedSummary.totalPersonalEarningsKobo)} />
          <MiniMetric label="Expenses" value={formatNaira(selectedSummary.totalExpensesKobo)} />
          <MiniMetric label="Net saved" value={formatNaira(selectedSummary.netSavingsKobo)} />
        </div>

        {selectedSummary.savingsSpentKobo > 0 && (
          <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            Includes <strong>{formatNaira(selectedSummary.savingsSpentKobo)}</strong> spent straight from Savings.
          </p>
        )}

        <div className="space-y-1.5">
          {selectedTx.length === 0 ? (
            <EmptyCard text="No entries logged on this day." />
          ) : (
            selectedTx.map((tx) => {
              const expMeta = tx.type === 'expense' ? expenseMetaByTxId.get(tx.id) : undefined;
              const acc = tx.accountId ? accountsById.get(tx.accountId) : undefined;
              const fromSav = tx.type === 'expense' && acc?.type === 'savings';

              const subtitle =
                tx.type === 'transfer'
                  ? `${accountsById.get(tx.fromAccountId ?? '')?.name ?? '?'} \u2192 ${accountsById.get(tx.toAccountId ?? '')?.name ?? '?'}`
                  : tx.type === 'expense'
                    ? `${expMeta?.categoryNameSnapshot ?? 'Expense'} \u00B7 ${acc?.name ?? 'Account'}${fromSav ? ' (Savings)' : ''}`
                    : `${tx.type.replace('_', ' ')} \u00B7 ${acc?.name ?? 'Account'}`;

              const tone =
                tx.type === 'income' || tx.type === 'opening_balance'
                  ? 'text-emerald-700'
                  : tx.type === 'expense'
                    ? 'text-rose-700'
                    : tx.type === 'transfer'
                      ? 'text-sky-700'
                      : tx.amountKobo < 0
                        ? 'text-amber-700'
                        : 'text-emerald-700';

              const prefix =
                tx.type === 'expense'
                  ? '-'
                  : tx.type === 'income' || tx.type === 'opening_balance'
                    ? '+'
                    : tx.type === 'adjustment' && tx.amountKobo > 0
                      ? '+'
                      : '';

              return (
                <div
                  key={tx.id}
                  className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{tx.description}</p>
                    <p className="text-[10px] text-slate-500">
                      {subtitle} &middot; {tx.effectiveTime}
                    </p>
                  </div>
                  <p className={`text-xs font-bold shrink-0 ${tone}`}>
                    {prefix}
                    {formatNaira(tx.amountKobo)}
                  </p>
                </div>
              );
            })
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Link
            href="/worklog"
            className="rounded-xl border border-slate-200 py-2 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Open WorkLog
          </Link>
          <Link
            href="/money"
            className="rounded-xl bg-slate-900 py-2 text-center text-xs font-semibold text-white"
          >
            Open Money
          </Link>
        </div>
      </section>
    </div>
  );
}

export default function CalendarPage() {
  return (
    <ClientReady
      fallback={<div className="py-10 text-center text-sm text-slate-500">Loading calendar...</div>}
    >
      <CalendarPageContent />
    </ClientReady>
  );
}