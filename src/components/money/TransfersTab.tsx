'use client';

import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { EmptyCard, FeedbackBanner } from '@/components/money/shared';
import { getLagosTimeKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { formatNaira, nairaToKobo } from '@/lib/money';
import type { Account, LedgerTransaction } from '@/lib/types';
import { DEFAULT_ACCOUNT_IDS, recordOpeningBalance, recordTransfer } from '@/lib/washlog-service';

export function TransfersTab({
  today,
  accounts,
  transactions,
  accountsById,
}: {
  today: string;
  accounts: Account[];
  transactions: LedgerTransaction[];
  accountsById: Map<string, Account>;
}) {
  const [amountInput, setAmountInput] = useState('');
  const [fromId, setFromId] = useState<string>(DEFAULT_ACCOUNT_IDS.cash);
  const [toId, setToId] = useState<string>(DEFAULT_ACCOUNT_IDS.bank);
  const [description, setDescription] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [effectiveTime, setEffectiveTime] = useState(() => getLagosTimeKey());

  const [showOpening, setShowOpening] = useState(false);
  const [openAccId, setOpenAccId] = useState<string>(DEFAULT_ACCOUNT_IDS.cash);
  const [openAmount, setOpenAmount] = useState('');
  const [openDate, setOpenDate] = useState(today);
  const [openNote, setOpenNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const naira = Number(amountInput);
    if (!Number.isFinite(naira) || naira <= 0) {
      setError('Enter a valid transfer amount greater than \u20A60.');
      return;
    }
    if (fromId === toId) {
      setError('Source and destination accounts must be different.');
      return;
    }

    setSaving(true);
    try {
      const occurred = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
      const amountKobo = nairaToKobo(naira);
      await recordTransfer(db, {
        amountKobo,
        fromAccountId: fromId,
        toAccountId: toId,
        description: description || undefined,
        effectiveDate,
        effectiveTime,
        occurredAt: Number.isFinite(occurred.getTime())
          ? occurred.toISOString()
          : new Date().toISOString(),
      });
      setNotice(
        `Transferred ${formatNaira(amountKobo)} (${accountsById.get(fromId)?.name ?? ''} \u2192 ${accountsById.get(toId)?.name ?? ''}). Total money unchanged.`,
      );
      setAmountInput('');
      setDescription('');
      setEffectiveTime(getLagosTimeKey());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not complete transfer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleOpeningBalance(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const naira = Number(openAmount);
    if (!Number.isFinite(naira) || naira < 0) {
      setError('Opening balance must be \u20A60 or greater.');
      return;
    }

    try {
      const amountKobo = nairaToKobo(naira);
      await recordOpeningBalance(db, {
        accountId: openAccId,
        amountKobo,
        effectiveDate: openDate,
        note: openNote.trim() || undefined,
      });
      setNotice(
        `Recorded ${formatNaira(amountKobo)} opening balance for ${accountsById.get(openAccId)?.name ?? 'account'}.`,
      );
      setOpenAmount('');
      setOpenNote('');
      setShowOpening(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not record opening balance.');
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleTransfer}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5"
      >
        <h2 className="text-sm font-bold text-slate-900">Transfer between accounts</h2>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            From account
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            To account
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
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

        <label className="block text-xs font-semibold text-slate-700">
          Amount ({'\u20A6'})
          <input
            type="number"
            inputMode="decimal"
            min="1"
            step="any"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="e.g., 1000"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900"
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
          Description (optional)
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Deposited cash at POS"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
        </label>

        <p className="text-[11px] text-slate-500">
          No double counting: Income {'\u20A6'}0 &middot; Expenses {'\u20A6'}0 &middot; Total money
          stays the same.
        </p>

        <FeedbackBanner error={error} notice={notice} />

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <ArrowLeftRight className="w-4 h-4" />
          {saving ? 'Transferring...' : 'Record transfer'}
        </button>
      </form>

      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Opening balance</h3>
          <button
            type="button"
            onClick={() => setShowOpening((prev) => !prev)}
            className="text-xs font-semibold text-emerald-700"
          >
            {showOpening ? 'Hide' : '+ Set opening balance'}
          </button>
        </div>
        {showOpening && (
          <form onSubmit={handleOpeningBalance} className="space-y-3 pt-1">
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Account
                <select
                  value={openAccId}
                  onChange={(e) => setOpenAccId(e.target.value)}
                  className="mt-1 w-full w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 bg-white"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Amount ({'\u20A6'})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={openAmount}
                  onChange={(e) => setOpenAmount(e.target.value)}
                  placeholder="e.g., 2000"
                  className="mt-1 w-full w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <input
                type="date"
                value={openDate}
                onChange={(e) => setOpenDate(e.target.value)}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
              <input
                type="text"
                value={openNote}
                onChange={(e) => setOpenNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-emerald-700 py-2.5 text-xs font-bold text-white"
            >
              Save opening balance
            </button>
          </form>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-slate-900">
          Canonical ledger (latest {Math.min(transactions.length, 30)})
        </h3>
        {transactions.length === 0 ? (
          <EmptyCard text="No ledger transactions yet." />
        ) : (
          <div className="space-y-1.5">
            {transactions.slice(0, 30).map((tx) => {
              const subtitle =
                tx.type === 'transfer'
                  ? `${accountsById.get(tx.fromAccountId ?? '')?.name ?? '?'} \u2192 ${accountsById.get(tx.toAccountId ?? '')?.name ?? '?'}`
                  : accountsById.get(tx.accountId ?? '')?.name ?? '?';

              const colorClass =
                tx.type === 'income' || tx.type === 'opening_balance'
                  ? 'text-emerald-700'
                  : tx.type === 'expense'
                    ? 'text-rose-700'
                    : tx.type === 'transfer'
                      ? 'text-sky-700'
                      : tx.amountKobo < 0
                        ? 'text-amber-700'
                        : 'text-emerald-700';

              const sign =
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
                  className="rounded-lg bg-white border border-slate-200 px-3 py-2.5 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{tx.description}</p>
                    <p className="text-[10px] text-slate-500">
                      {tx.type.replace('_', ' ')} &middot; {subtitle} &middot; {tx.effectiveDate}{' '}
                      {tx.effectiveTime}
                    </p>
                  </div>
                  <p className={`text-xs font-bold shrink-0 ${colorClass}`}>
                    {sign}
                    {formatNaira(tx.amountKobo)}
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