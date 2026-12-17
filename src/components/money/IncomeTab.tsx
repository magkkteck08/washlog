'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { EmptyCard, FeedbackBanner } from '@/components/money/shared';
import { getLagosTimeKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { formatNaira, nairaToKobo } from '@/lib/money';
import type { Account, LedgerTransaction } from '@/lib/types';
import { DEFAULT_ACCOUNT_IDS, recordOtherIncome } from '@/lib/washlog-service';

export function IncomeTab({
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
  const [accountId, setAccountId] = useState<string>(accounts[0]?.id ?? DEFAULT_ACCOUNT_IDS.cash);
  const [description, setDescription] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [effectiveTime, setEffectiveTime] = useState(() => getLagosTimeKey());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const incomeTx = useMemo(
    () => transactions.filter((t) => t.type === 'income'),
    [transactions],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const naira = Number(amountInput);
    if (!Number.isFinite(naira) || naira <= 0) {
      setError('Enter a valid income amount greater than \u20A60.');
      return;
    }
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('Enter a description for this income (e.g., Tip, Side job, Gift).');
      return;
    }

    setSaving(true);
    try {
      const occurred = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
      const amountKobo = nairaToKobo(naira);
      await recordOtherIncome(db, {
        amountKobo,
        accountId,
        description: cleanDesc,
        effectiveDate,
        effectiveTime,
        occurredAt: Number.isFinite(occurred.getTime())
          ? occurred.toISOString()
          : new Date().toISOString(),
      });
      setNotice(`Recorded ${formatNaira(amountKobo)} other income.`);
      setAmountInput('');
      setDescription('');
      setEffectiveTime(getLagosTimeKey());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not record income.');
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
        <h2 className="text-sm font-bold text-slate-900">Record other income</h2>
        <p className="text-[11px] text-slate-500">
          Car wash earnings are added automatically from WorkLog. Use this form for tips, side
          jobs, or other income.
        </p>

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
              placeholder="e.g., 1000"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Received in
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

        <label className="block text-xs font-semibold text-slate-700">
          Description
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Customer tip"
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

        <FeedbackBanner error={error} notice={notice} />

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save income'}
        </button>
      </form>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-slate-900">
          Personal income history ({incomeTx.length})
        </h3>
        {incomeTx.length === 0 ? (
          <EmptyCard text="No personal income recorded yet." />
        ) : (
          <div className="space-y-2">
            {incomeTx.map((tx) => {
              const accName = tx.accountId
                ? accountsById.get(tx.accountId)?.name ?? 'Account'
                : 'Account';
              return (
                <div
                  key={tx.id}
                  className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3 flex items-start justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{tx.description}</p>
                    <p className="text-[11px] text-slate-500">
                      {tx.source === 'car_wash' ? 'Car wash share' : 'Other income'} &middot;{' '}
                      {accName} &middot; {tx.effectiveDate} {tx.effectiveTime}
                    </p>
                  </div>
                  <p className="text-sm font-bold text-emerald-700 shrink-0">
                    +{formatNaira(tx.amountKobo)}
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