'use client';

import { useMemo, useState } from 'react';
import { ArrowUpRight, Pencil, PiggyBank, Receipt } from 'lucide-react';
import { EmptyCard, FeedbackBanner, MiniMetric } from '@/components/money/shared';
import { getLagosTimeKey, getMonthRange, getWeekRange } from '@/lib/dates';
import { db } from '@/lib/db';
import { calculateBalancesByType, calculatePeriodSummary } from '@/lib/ledger';
import { formatNaira, koboToNaira, nairaToKobo } from '@/lib/money';
import {
  computeSavingsConsistency,
  getActiveGoalForDate,
  updateSavingsEntry,
  updateSavingsGoal,
} from '@/lib/money-service';
import type {
  Account,
  Allocation,
  CarWash,
  Category,
  LedgerTransaction,
  SavingsGoal,
} from '@/lib/types';
import {
  DEFAULT_ACCOUNT_IDS,
  recordExpense,
  recordSavings,
  recordTransfer,
} from '@/lib/washlog-service';

type SavingsMode = 'deposit' | 'withdraw' | 'expense';

export function SavingsTab({
  today,
  accounts,
  expenseCategories,
  transactions,
  savingsGoals,
  carWashes,
  allocations,
  accountsById,
}: {
  today: string;
  accounts: Account[];
  expenseCategories: Category[];
  transactions: LedgerTransaction[];
  savingsGoals: SavingsGoal[];
  carWashes: CarWash[];
  allocations: Allocation[];
  accountsById: Map<string, Account>;
}) {
  const sourceAccounts = accounts.filter((a) => a.type !== 'savings');
  const primarySavingsId =
    accounts.find((a) => a.type === 'savings')?.id ?? DEFAULT_ACCOUNT_IDS.savings;
  const savingsAccountIds = useMemo(
    () => new Set(accounts.filter((a) => a.type === 'savings').map((a) => a.id)),
    [accounts],
  );

  const [mode, setMode] = useState<SavingsMode>('deposit');
  const [amountInput, setAmountInput] = useState('1000');
  const [otherAccountId, setOtherAccountId] = useState<string>(
    sourceAccounts[0]?.id ?? DEFAULT_ACCOUNT_IDS.cash,
  );
  const [categoryId, setCategoryId] = useState<string>(
    expenseCategories[0]?.id ?? 'cat_exp_food',
  );
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [description, setDescription] = useState('Daily savings transfer');

  const activeGoal = useMemo(
    () => getActiveGoalForDate(savingsGoals, today),
    [savingsGoals, today],
  );
  const [editingGoal, setEditingGoal] = useState(false);
  const [minTargetInput, setMinTargetInput] = useState(
    String(koboToNaira(activeGoal.minDailyKobo)),
  );
  const [prefTargetInput, setPrefTargetInput] = useState(
    String(koboToNaira(activeGoal.preferredDailyKobo)),
  );

  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editFromAcc, setEditFromAcc] = useState<string>(DEFAULT_ACCOUNT_IDS.cash);
  const [editDate, setEditDate] = useState(today);
  const [editDesc, setEditDesc] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const savingsBalanceKobo = useMemo(
    () => calculateBalancesByType(accounts, transactions).savingsBalanceKobo,
    [accounts, transactions],
  );

  const stats = useMemo(() => {
    const base = { accounts, transactions, carWashes, allocations };
    return {
      day: calculatePeriodSummary({ ...base, range: { startDate: today, endDate: today } }),
      week: calculatePeriodSummary({ ...base, range: getWeekRange(today) }),
      month: calculatePeriodSummary({ ...base, range: getMonthRange(today) }),
      lifetime: calculatePeriodSummary(base),
      consistency: computeSavingsConsistency({
        savingsAccountIds,
        transactions,
        goals: savingsGoals,
        today,
      }),
    };
  }, [accounts, transactions, carWashes, allocations, today, savingsAccountIds, savingsGoals]);

  const savingsEntries = useMemo(
    () =>
      transactions.filter((t) => {
        if (t.type === 'transfer') {
          return Boolean(
            (t.toAccountId && savingsAccountIds.has(t.toAccountId)) ||
              (t.fromAccountId && savingsAccountIds.has(t.fromAccountId)),
          );
        }
        if (t.type === 'expense') {
          return Boolean(t.accountId && savingsAccountIds.has(t.accountId));
        }
        return false;
      }),
    [transactions, savingsAccountIds],
  );

  const progressPct =
    activeGoal.preferredDailyKobo > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((stats.day.netSavingsKobo / activeGoal.preferredDailyKobo) * 100)),
        )
      : 0;

  const parsedAmount = Number(amountInput);
  const exceedsBalance =
    (mode === 'withdraw' || mode === 'expense') &&
    amountInput.trim() !== '' &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    nairaToKobo(parsedAmount) > savingsBalanceKobo;

  function switchMode(next: SavingsMode) {
    setMode(next);
    setError(null);
    setNotice(null);
    if (next === 'deposit') {
      setAmountInput('1000');
      setDescription('Daily savings transfer');
    } else if (next === 'withdraw') {
      setAmountInput('');
      setDescription('Savings withdrawal');
    } else {
      setAmountInput('');
      setDescription('');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const naira = Number(amountInput);
    if (!Number.isFinite(naira) || naira <= 0) {
      setError('Enter a valid amount greater than \u20A60.');
      return;
    }

    const amountKobo = nairaToKobo(naira);
    const effectiveTime = getLagosTimeKey();
    const occurred = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
    const occurredAt = Number.isFinite(occurred.getTime())
      ? occurred.toISOString()
      : new Date().toISOString();

    setSaving(true);
    try {
      if (mode === 'deposit') {
        await recordSavings(db, {
          amountKobo,
          fromAccountId: otherAccountId,
          savingsAccountId: primarySavingsId,
          description: description.trim() || 'Daily savings transfer',
          effectiveDate,
        });
        setNotice(
          `Saved ${formatNaira(amountKobo)} to Savings (treated as a transfer, not an expense).`,
        );
        setAmountInput('');
      } else if (mode === 'withdraw') {
        await recordTransfer(db, {
          amountKobo,
          fromAccountId: primarySavingsId,
          toAccountId: otherAccountId,
          description: description.trim() || 'Savings withdrawal',
          effectiveDate,
          effectiveTime,
          occurredAt,
        });
        const destName = accountsById.get(otherAccountId)?.name ?? 'Account';
        setNotice(`Withdrew ${formatNaira(amountKobo)} from Savings \u2192 ${destName}.`);
        setAmountInput('');
      } else {
        const cleanDesc = description.trim();
        if (!cleanDesc) {
          setError('Enter what you bought from Savings (e.g., Lunch, Fuel, Data).');
          return;
        }
        const res = await recordExpense(db, {
          amountKobo,
          accountId: primarySavingsId,
          categoryId,
          description: cleanDesc,
          effectiveDate,
          effectiveTime,
          occurredAt,
        });
        setNotice(
          `Recorded ${formatNaira(amountKobo)} expense (${res.expense.categoryNameSnapshot}) paid from Savings.`,
        );
        setAmountInput('');
        setDescription('');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save entry.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveGoal() {
    setError(null);
    setNotice(null);
    const minN = Number(minTargetInput);
    const prefN = Number(prefTargetInput);
    if (!Number.isFinite(minN) || minN < 0 || !Number.isFinite(prefN) || prefN <= 0) {
      setError('Enter valid daily savings targets.');
      return;
    }
    try {
      await updateSavingsGoal(db, {
        minDailyKobo: nairaToKobo(minN),
        preferredDailyKobo: nairaToKobo(prefN),
        effectiveFrom: today,
      });
      setEditingGoal(false);
      setNotice(
        `Updated daily target: ${formatNaira(nairaToKobo(minN))}\u2013${formatNaira(nairaToKobo(prefN))}.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update savings targets.');
    }
  }

  function startEdit(tx: LedgerTransaction) {
    setEditingTxId(tx.id);
    setEditAmount(String(koboToNaira(tx.amountKobo)));
    setEditFromAcc(tx.fromAccountId ?? DEFAULT_ACCOUNT_IDS.cash);
    setEditDate(tx.effectiveDate);
    setEditDesc(tx.description);
    setError(null);
    setNotice(null);
  }

  async function handleCommitEdit() {
    if (!editingTxId) return;
    setError(null);
    setNotice(null);
    const naira = Number(editAmount);
    if (!Number.isFinite(naira) || naira <= 0) {
      setError('Enter a valid amount greater than \u20A60.');
      return;
    }
    try {
      await updateSavingsEntry(db, {
        transactionId: editingTxId,
        amountKobo: nairaToKobo(naira),
        fromAccountId: editFromAcc,
        effectiveDate: editDate,
        description: editDesc,
      });
      setEditingTxId(null);
      setNotice('Savings entry updated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update savings entry.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-sky-900">
              Daily target: {formatNaira(activeGoal.minDailyKobo)}&ndash;
              {formatNaira(activeGoal.preferredDailyKobo)}
            </p>
            <p className="text-[11px] text-sky-800/80">
              Current balance: <strong>{formatNaira(savingsBalanceKobo)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setMinTargetInput(String(koboToNaira(activeGoal.minDailyKobo)));
              setPrefTargetInput(String(koboToNaira(activeGoal.preferredDailyKobo)));
              setEditingGoal((prev) => !prev);
            }}
            className="text-[11px] font-semibold text-sky-800 underline"
          >
            {editingGoal ? 'Cancel' : 'Edit targets'}
          </button>
        </div>

        {editingGoal && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="text-[11px] text-sky-900">
              Minimum ({'\u20A6'})
              <input
                type="number"
                inputMode="decimal"
                value={minTargetInput}
                onChange={(e) => setMinTargetInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
            </label>
            <label className="text-[11px] text-sky-900">
              Preferred ({'\u20A6'})
              <input
                type="number"
                inputMode="decimal"
                value={prefTargetInput}
                onChange={(e) => setPrefTargetInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              />
            </label>
            <button
              type="button"
              onClick={handleSaveGoal}
              className="col-span-2 rounded-lg bg-sky-800 py-2 text-xs font-semibold text-white"
            >
              Save daily targets
            </button>
          </div>
        )}

        <div className="h-2.5 w-full rounded-full bg-white overflow-hidden">
          <div className="h-full bg-sky-600 transition-all" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2 text-center pt-1">
          <MiniMetric label="Today" value={formatNaira(stats.day.netSavingsKobo)} />
          <MiniMetric label="Week" value={formatNaira(stats.week.netSavingsKobo)} />
          <MiniMetric label="Month" value={formatNaira(stats.month.netSavingsKobo)} />
          <MiniMetric label="Lifetime" value={formatNaira(stats.lifetime.netSavingsKobo)} />
        </div>
        <p className="text-[11px] text-sky-900/80">
          Consistency since {stats.consistency.startDate ?? 'start'}:{' '}
          <strong>
            {stats.consistency.daysMetMin}/{stats.consistency.totalDays}
          </strong>{' '}
          days met min &middot; <strong>{stats.consistency.daysMetPreferred}</strong> met preferred
          &middot; streak: <strong>{stats.consistency.currentMinStreak}d</strong>.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5"
      >
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
          {(
            [
              { id: 'deposit', label: 'Save' },
              { id: 'withdraw', label: 'Withdraw' },
              { id: 'expense', label: 'Buy / Spend' },
            ] as Array<{ id: SavingsMode; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => switchMode(item.id)}
              className={`rounded-lg py-2 text-xs font-bold transition-colors ${
                mode === item.id
                  ? item.id === 'deposit'
                    ? 'bg-sky-700 text-white'
                    : item.id === 'withdraw'
                      ? 'bg-amber-700 text-white'
                      : 'bg-rose-700 text-white'
                  : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <h2 className="text-sm font-bold text-slate-900">
          {mode === 'deposit'
            ? 'Save money to Savings'
            : mode === 'withdraw'
              ? 'Withdraw from Savings to Cash/Bank'
              : 'Pay an expense straight from Savings'}
        </h2>

        {mode === 'deposit' && (
          <div className="flex flex-wrap gap-1.5">
            {[500, 1000, 1500, 2000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setAmountInput(String(val))}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
              >
                {'\u20A6'}
                {val.toLocaleString('en-NG')}
              </button>
            ))}
          </div>
        )}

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

          {mode === 'expense' ? (
            <label className="text-xs font-semibold text-slate-700">
              Category
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
              >
                {expenseCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="text-xs font-semibold text-slate-700">
              {mode === 'deposit' ? 'Move from' : 'Move to'}
              <select
                value={otherAccountId}
                onChange={(e) => setOtherAccountId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
              >
                {sourceAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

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
            {mode === 'expense' ? 'What did you buy?' : 'Note'}
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={mode === 'expense' ? 'e.g., Lunch, Fuel' : 'Optional note'}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
        </div>

        {exceedsBalance && (
          <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-medium text-amber-900">
            Heads up: this is higher than your current Savings balance (
            {formatNaira(savingsBalanceKobo)}).
          </p>
        )}

        <p className="text-[11px] text-slate-500">
          {mode === 'deposit'
            ? 'Moving money to Savings changes account balances only. Income: \u20A60 \u00B7 Expenses: \u20A60.'
            : mode === 'withdraw'
              ? 'Moves money back to Cash/Bank for later spending. Income: \u20A60 \u00B7 Expenses: \u20A60.'
              : 'Deducts directly from your Savings balance and counts as a categorized expense.'}
        </p>

        <FeedbackBanner error={error} notice={notice} />

        <button
          type="submit"
          disabled={saving}
          className={`w-full rounded-xl py-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50 ${
            mode === 'deposit'
              ? 'bg-sky-700'
              : mode === 'withdraw'
                ? 'bg-amber-700'
                : 'bg-rose-700'
          }`}
        >
          {mode === 'deposit' ? (
            <PiggyBank className="w-4 h-4" />
          ) : mode === 'withdraw' ? (
            <ArrowUpRight className="w-4 h-4" />
          ) : (
            <Receipt className="w-4 h-4" />
          )}
          {saving
            ? 'Saving...'
            : mode === 'deposit'
              ? 'Save to Savings account'
              : mode === 'withdraw'
                ? 'Withdraw from Savings'
                : 'Record expense from Savings'}
        </button>
      </form>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-slate-900">
          Savings activity ({savingsEntries.length})
        </h3>
        {savingsEntries.length === 0 ? (
          <EmptyCard text="No savings activity recorded yet." />
        ) : (
          <div className="space-y-2">
            {savingsEntries.map((tx) => {
              const isExpense = tx.type === 'expense';
              const isDeposit =
                !isExpense && Boolean(tx.toAccountId && savingsAccountIds.has(tx.toAccountId));
              const otherAccId = isDeposit ? tx.fromAccountId : tx.toAccountId;
              const otherName = otherAccId
                ? accountsById.get(otherAccId)?.name ?? 'Account'
                : 'Account';
              const isEditing = editingTxId === tx.id;

              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{tx.description}</p>
                      <p className="text-[11px] text-slate-500">
                        {isExpense
                          ? `Expense paid from Savings \u00B7 ${tx.effectiveDate}`
                          : `${
                              isDeposit
                                ? `${otherName} \u2192 Savings`
                                : `Savings \u2192 ${otherName}`
                            } \u00B7 ${tx.effectiveDate}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-2">
                      <p
                        className={`text-sm font-bold ${
                          isExpense
                            ? 'text-rose-700'
                            : isDeposit
                              ? 'text-sky-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {isDeposit ? '+' : '-'}
                        {formatNaira(tx.amountKobo)}
                      </p>
                      {isDeposit && !isEditing && (
                        <button
                          type="button"
                          onClick={() => startEdit(tx)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                          title="Edit savings entry"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                        <select
                          value={editFromAcc}
                          onChange={(e) => setEditFromAcc(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          {sourceAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              From {acc.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleCommitEdit}
                          className="rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Update
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTxId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}