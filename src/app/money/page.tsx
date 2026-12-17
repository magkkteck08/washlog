'use client';
import { TransactionsManager } from '@/components/money/TransactionsManager';
import { ClientReady } from '@/components/ClientReady';

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeftRight, PiggyBank, Receipt, Scale, TrendingUp, Wallet } from 'lucide-react';
import { ExpensesTab } from '@/components/money/ExpensesTab';
import { IncomeTab } from '@/components/money/IncomeTab';
import { ReconcileTab } from '@/components/money/ReconcileTab';
import { SavingsTab } from '@/components/money/SavingsTab';
import { TransfersTab } from '@/components/money/TransfersTab';
import { getLagosDateKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { calculateBalancesByType } from '@/lib/ledger';
import { formatNaira } from '@/lib/money';
import type { Account } from '@/lib/types';

type MoneyTab = 'expenses' | 'savings' | 'income' | 'transfers' | 'reconcile';

const TABS: Array<{ id: MoneyTab; label: string; icon: typeof Wallet }> = [
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'savings', label: 'Savings', icon: PiggyBank },
  { id: 'income', label: 'Income', icon: TrendingUp },
  { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
  { id: 'reconcile', label: 'Reconcile', icon: Scale },
];

function MoneyPageContent() {
  const [tab, setTab] = useState<MoneyTab>('expenses');
  const today = getLagosDateKey();

  const data = useLiveQuery(async () => {
    const [
      accounts,
      transactions,
      categories,
      expenses,
      savingsGoals,
      reconciliations,
      carWashes,
      allocations,
    ] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.categories.toArray(),
      db.expenses.toArray(),
      db.savings_goals.toArray(),
      db.reconciliations.toArray(),
      db.car_washes.toArray(),
      db.allocations.toArray(),
    ]);

    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive),
      transactions: transactions
        .filter((t) => !t.isDeleted)
        .sort((a, b) => {
          const cmp = b.effectiveDate.localeCompare(a.effectiveDate);
          if (cmp !== 0) return cmp;
          return b.occurredAt.localeCompare(a.occurredAt);
        }),
      expenseCategories: categories
        .filter((c) => !c.isDeleted && c.isActive && c.kind === 'expense')
        .sort((a, b) =>
          a.isDefault === b.isDefault ? a.name.localeCompare(b.name) : a.isDefault ? -1 : 1,
        ),
      expenses: expenses.filter((e) => !e.isDeleted),
      savingsGoals: savingsGoals.filter((g) => !g.isDeleted && g.isActive),
      reconciliations: reconciliations
        .filter((r) => !r.isDeleted)
        .sort((a, b) => {
          const cmp = b.effectiveDate.localeCompare(a.effectiveDate);
          if (cmp !== 0) return cmp;
          return b.createdAt.localeCompare(a.createdAt);
        }),
      carWashes,
      allocations,
    };
  }, []);

  const balances = useMemo(() => {
    if (!data) return null;
    return calculateBalancesByType(data.accounts, data.transactions);
  }, [data]);

  const accountsById = useMemo(() => {
    const map = new Map<string, Account>();
    for (const acc of data?.accounts ?? []) map.set(acc.id, acc);
    return map;
  }, [data]);

  if (!data || !balances) {
    return <div className="py-10 text-center text-sm text-slate-500">Loading Money ledger...</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Wallet className="w-5 h-5 text-emerald-700" />
        <h1 className="text-lg font-bold text-slate-900">Money</h1>
      </div>

      <section className="rounded-2xl bg-gradient-to-br from-emerald-800 via-emerald-900 to-slate-900 text-white p-4 shadow-md space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-emerald-100/80">Available (Cash + Bank)</span>
          <span className="text-lg sm:text-xl font-bold tabular-nums">
            {formatNaira(balances.availableBalanceKobo)}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-xl bg-white/10 px-2.5 py-2 min-w-0">
            <p className="text-[10px] text-emerald-100/75">Cash</p>
            <p className="font-bold tabular-nums truncate">{formatNaira(balances.cashBalanceKobo)}</p>
          </div>
          <div className="rounded-xl bg-white/10 px-2.5 py-2 min-w-0">
            <p className="text-[10px] text-emerald-100/75">Bank</p>
            <p className="font-bold tabular-nums truncate">{formatNaira(balances.bankBalanceKobo)}</p>
          </div>
          <div className="rounded-xl bg-sky-400/20 ring-1 ring-sky-300/25 px-2.5 py-2 min-w-0">
            <p className="text-[10px] text-sky-100/85">Savings</p>
            <p className="font-bold text-sky-100 tabular-nums truncate">{formatNaira(balances.savingsBalanceKobo)}</p>
          </div>
        </div>
        <p className="text-[11px] text-emerald-100/80 flex items-center justify-between gap-2 pt-0.5">
          <span>Total money (all accounts)</span>
          <strong className="text-white tabular-nums">{formatNaira(balances.totalMoneyKobo)}</strong>
        </p>
      </section>

      <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5 sm:grid sm:grid-cols-5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 min-w-[66px] sm:min-w-0 min-h-[54px] flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1.5 text-[10px] font-semibold transition-colors ${
                active
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200/80'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'expenses' && (
        <ExpensesTab
          today={today}
          accounts={data.accounts}
          categories={data.expenseCategories}
          transactions={data.transactions}
          expenses={data.expenses}
          accountsById={accountsById}
        />
      )}

      {tab === 'savings' && (
        <SavingsTab
          today={today}
          accounts={data.accounts}
          expenseCategories={data.expenseCategories}
          transactions={data.transactions}
          savingsGoals={data.savingsGoals}
          carWashes={data.carWashes}
          allocations={data.allocations}
          accountsById={accountsById}
        />
      )}

      {tab === 'income' && (
        <IncomeTab
          today={today}
          accounts={data.accounts.filter((a) => a.type !== 'savings')}
          transactions={data.transactions}
          accountsById={accountsById}
        />
      )}

      {tab === 'transfers' && (
        <TransfersTab
          today={today}
          accounts={data.accounts}
          transactions={data.transactions}
          accountsById={accountsById}
        />
      )}

      {tab === 'reconcile' && (
        <ReconcileTab
          today={today}
          accounts={data.accounts}
          transactions={data.transactions}
          reconciliations={data.reconciliations}
          accountsById={accountsById}
        />
      )}
          <TransactionsManager />
    </div>
  );
}

export default function MoneyPage() {
  return (
    <ClientReady
      fallback={
        <div className="py-10 text-center text-sm text-slate-500">Loading Money ledger...</div>
      }
    >
      <MoneyPageContent />
    </ClientReady>
  );
}
