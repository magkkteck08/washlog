'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { EmptyCard, FeedbackBanner } from '@/components/money/shared';
import { getLagosTimeKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { formatNaira, nairaToKobo } from '@/lib/money';
import { addCustomCategory } from '@/lib/money-service';
import type { Account, Category, ExpenseMeta, LedgerTransaction } from '@/lib/types';
import { DEFAULT_ACCOUNT_IDS, recordExpense } from '@/lib/washlog-service';

export function ExpensesTab({
  today,
  accounts,
  categories,
  transactions,
  expenses,
  accountsById,
}: {
  today: string;
  accounts: Account[];
  categories: Category[];
  transactions: LedgerTransaction[];
  expenses: ExpenseMeta[];
  accountsById: Map<string, Account>;
}) {
  const [amountInput, setAmountInput] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? 'cat_exp_food');
  const [accountId, setAccountId] = useState<string>(
    accounts.find((a) => a.type !== 'savings')?.id ?? accounts[0]?.id ?? DEFAULT_ACCOUNT_IDS.cash,
  );
  const [description, setDescription] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [effectiveTime, setEffectiveTime] = useState(() => getLagosTimeKey());
  const [linkedEarningDate, setLinkedEarningDate] = useState('');

  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isPayingFromSavings = accountsById.get(accountId)?.type === 'savings';

  const expenseMetaByTxId = useMemo(() => {
    const map = new Map<string, ExpenseMeta>();
    for (const meta of expenses) map.set(meta.transactionId, meta);
    return map;
  }, [expenses]);

  const expenseTx = useMemo(
    () => transactions.filter((t) => t.type === 'expense'),
    [transactions],
  );

  async function handleAddCategory() {
    setError(null);
    setNotice(null);
    try {
      const cat = await addCustomCategory(db, {
        name: newCatName,
        description: newCatDesc,
        kind: 'expense',
      });
      setCategoryId(cat.id);
      setNewCatName('');
      setNewCatDesc('');
      setShowNewCat(false);
      setNotice(`Added custom category "${cat.name}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not add category.');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const naira = Number(amountInput);
    if (!Number.isFinite(naira) || naira <= 0) {
      setError('Enter a valid expense amount greater than \u20A60.');
      return;
    }
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('Enter a short description (e.g., Lunch, Bottled water, MTN data).');
      return;
    }

    setSaving(true);
    try {
      const occurred = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
      const amountKobo = nairaToKobo(naira);
      const res = await recordExpense(db, {
        amountKobo,
        accountId,
        categoryId,
        description: cleanDesc,
        linkedEarningDate: linkedEarningDate || undefined,
        effectiveDate,
        effectiveTime,
        occurredAt: Number.isFinite(occurred.getTime())
          ? occurred.toISOString()
          : new Date().toISOString(),
      });
      setNotice(
        `Saved expense: ${res.expense.categoryNameSnapshot} \u00B7 ${formatNaira(amountKobo)}${isPayingFromSavings ? ' (from Savings)' : ''}.`,
      );
      setAmountInput('');
      setDescription('');
      setLinkedEarningDate('');
      setEffectiveTime(getLagosTimeKey());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not record expense.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5"
      >
        <h2 className="text-sm font-bold text-slate-900">Record expense</h2>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Amount ({'\u20A6'})
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="e.g., 500"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Paid from
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {isPayingFromSavings && (
          <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
            Paid straight from Savings: this reduces your Savings balance and logs as a categorized expense.
          </p>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700">Category</label>
            <button
              type="button"
              onClick={() => setShowNewCat((prev) => !prev)}
              className="text-[11px] font-semibold text-emerald-700"
            >
              {showNewCat ? 'Cancel' : '+ Custom category'}
            </button>
          </div>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
          >
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
                {cat.description ? ` \u2014 ${cat.description}` : ''}
              </option>
            ))}
          </select>

          {showNewCat && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New category name (e.g., Laundry)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Examples / note (optional)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={handleAddCategory}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Save category
              </button>
            </div>
          )}
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Description
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What did you buy?"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
        </label>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Date
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Time (Lagos)
            <input
              type="time"
              value={effectiveTime}
              onChange={(e) => setEffectiveTime(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Linked earning day (optional)
          <input
            type="date"
            value={linkedEarningDate}
            onChange={(e) => setLinkedEarningDate(e.target.value)}
            className="mt-1 w-full w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
          />
        </label>

        <FeedbackBanner error={error} notice={notice} />

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-rose-700 py-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save expense'}
        </button>
      </form>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-slate-900">
          Recorded expenses ({expenseTx.length})
        </h3>
        {expenseTx.length === 0 ? (
          <EmptyCard text="No expenses recorded yet." />
        ) : (
          <div className="space-y-2">
            {expenseTx.map((tx) => {
              const meta = expenseMetaByTxId.get(tx.id);
              const acc = tx.accountId ? accountsById.get(tx.accountId) : undefined;
              const accName = acc?.name ?? 'Account';
              const isFromSavings = acc?.type === 'savings';
              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{tx.description}</p>
                    <p className="text-[11px] text-slate-500">
                      {meta?.categoryNameSnapshot ?? 'Expense'} &middot;{' '}
                      <span className={isFromSavings ? 'font-semibold text-amber-700' : ''}>
                        {accName}
                      </span>{' '}
                      &middot;{' '}
                      {tx.effectiveDate} {tx.effectiveTime}
                    </p>
                    {meta?.linkedEarningDate && (
                      <p className="text-[10px] text-slate-500">
                        Linked to {meta.linkedEarningDate}
                      </p>
                    )}
                  </div>
                  <p className="text-sm font-bold text-rose-700 shrink-0">
                    -{formatNaira(tx.amountKobo)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}