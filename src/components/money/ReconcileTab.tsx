'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Scale } from 'lucide-react';
import { EmptyCard, FeedbackBanner } from '@/components/money/shared';
import { db } from '@/lib/db';
import { calculateAccountBalanceKobo, evaluateReconciliation } from '@/lib/ledger';
import { formatNaira, nairaToKobo } from '@/lib/money';
import type { Account, LedgerTransaction, Reconciliation } from '@/lib/types';
import { DEFAULT_ACCOUNT_IDS, recordReconciliation } from '@/lib/washlog-service';

export function ReconcileTab({
  today,
  accounts,
  transactions,
  reconciliations,
  accountsById,
}: {
  today: string;
  accounts: Account[];
  transactions: LedgerTransaction[];
  reconciliations: Reconciliation[];
  accountsById: Map<string, Account>;
}) {
  const [accountId, setAccountId] = useState<string>(DEFAULT_ACCOUNT_IDS.cash);
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [actualInput, setActualInput] = useState('');
  const [recordAdjustment, setRecordAdjustment] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const expectedKobo = useMemo(
    () => calculateAccountBalanceKobo(accountId, transactions, effectiveDate),
    [accountId, transactions, effectiveDate],
  );

  const preview = useMemo(() => {
    if (actualInput.trim() === '') return null;
    const actualNaira = Number(actualInput);
    if (!Number.isFinite(actualNaira) || actualNaira < 0) return null;
    return evaluateReconciliation(expectedKobo, nairaToKobo(actualNaira));
  }, [actualInput, expectedKobo]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (actualInput.trim() === '') {
      setError('Enter the actual physical or bank balance you have.');
      return;
    }
    const actualNaira = Number(actualInput);
    if (!Number.isFinite(actualNaira) || actualNaira < 0) {
      setError('Actual amount must be \u20A60 or greater.');
      return;
    }
    const shouldAdjust = Boolean(preview && preview.differenceKobo !== 0 && recordAdjustment);
    if (shouldAdjust && !reason.trim()) {
      setError('Enter a reason before recording a balance adjustment.');
      return;
    }

    setSaving(true);
    try {
      const res = await recordReconciliation(db, {
        accountId,
        actualKobo: nairaToKobo(actualNaira),
        effectiveDate,
        recordAdjustment: shouldAdjust,
        adjustmentReason: reason.trim() || undefined,
      });

      if (res.reconciliation.status === 'matched') {
        setNotice('Account matches the ledger exactly (\u20A60 difference).');
      } else if (res.adjustmentTransaction) {
        setNotice(
          `Logged adjustment (${formatNaira(res.reconciliation.differenceKobo)}) with reason. Ledger now matches actual count.`,
        );
      } else {
        setNotice(
          `Discrepancy saved (${formatNaira(res.reconciliation.differenceKobo)}) for investigation. Ledger was NOT modified.`,
        );
      }
      setActualInput('');
      setReason('');
      setRecordAdjustment(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save reconciliation.');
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
        <h2 className="text-sm font-bold text-slate-900">Reconcile actual balance</h2>
        <p className="text-[11px] text-slate-500">
          Compare what WashLog expects against what you physically count. The ledger is never
          silently altered.
        </p>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Account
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
          <label className="text-xs font-semibold text-slate-700">
            As of date
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-center justify-between">
          <span className="text-xs text-slate-600">Expected balance (from ledger)</span>
          <span className="text-sm font-bold text-slate-900">{formatNaira(expectedKobo)}</span>
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Actual amount available ({'\u20A6'})
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={actualInput}
            onChange={(e) => setActualInput(e.target.value)}
            placeholder="Count your cash / check bank app"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900"
          />
        </label>

        {preview && (
          <div
            className={`rounded-lg border p-3 text-xs space-y-1.5 ${
              preview.status === 'matched'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <p className="font-bold flex items-center gap-1.5">
              {preview.status === 'matched' ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
              {preview.status === 'matched'
                ? 'Balanced \u2014 \u20A60 difference'
                : preview.status === 'shortage'
                  ? `Discrepancy warning: Shortage of ${formatNaira(preview.differenceKobo)}`
                  : `Discrepancy warning: Surplus of +${formatNaira(preview.differenceKobo)}`}
            </p>
            {preview.differenceKobo !== 0 && (
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={recordAdjustment}
                    onChange={(e) => setRecordAdjustment(e.target.checked)}
                  />
                  Record an explicit ledger adjustment with a reason
                </label>
                {recordAdjustment && (
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Required reason (e.g., Misplaced 500 change)"
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                )}
              </div>
            )}
          </div>
        )}

        <FeedbackBanner error={error} notice={notice} />

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Scale className="w-4 h-4" />
          {saving
            ? 'Saving...'
            : recordAdjustment
              ? 'Save check & adjustment'
              : 'Save reconciliation check'}
        </button>
      </form>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-slate-900">
          Reconciliation history ({reconciliations.length})
        </h3>
        {reconciliations.length === 0 ? (
          <EmptyCard text="No reconciliation checks recorded yet." />
        ) : (
          <div className="space-y-2">
            {reconciliations.map((rec) => {
              const accName = accountsById.get(rec.accountId)?.name ?? 'Account';
              const badge =
                rec.status === 'matched'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800';
              return (
                <div
                  key={rec.id}
                  className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      {accName} &middot; {rec.effectiveDate}
                    </p>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge}`}>
                      {rec.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Expected {formatNaira(rec.expectedKobo)} &middot; Actual{' '}
                    {formatNaira(rec.actualKobo)} &middot; Diff{' '}
                    <strong>
                      {rec.differenceKobo > 0
                        ? `+${formatNaira(rec.differenceKobo)}`
                        : formatNaira(rec.differenceKobo)}
                    </strong>
                  </p>
                  {rec.reason && <p className="text-[11px] text-slate-700">Reason: {rec.reason}</p>}
                  <p className="text-[10px] text-slate-500">
                    {rec.adjustmentTransactionId
                      ? 'Adjustment recorded on ledger'
                      : 'Check only \u2014 ledger untouched'}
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