'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pencil, Search, Trash2, X } from 'lucide-react';
import { EmptyCard, FeedbackBanner } from '@/components/money/shared';
import { db } from '@/lib/db';
import { formatNaira, nairaToKobo } from '@/lib/money';
import {
  isTransactionLinkedToCarWash,
  softDeleteLedgerTransactionEntry,
  updateLedgerTransactionEntry,
} from '@/lib/record-actions';
import type { Account, ExpenseMeta, LedgerTransaction } from '@/lib/types';

type TypeFilter = 'all' | 'expense' | 'income' | 'transfer' | 'adjustment';

const FILTERS: Array<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'expense', label: 'Expense' },
  { id: 'income', label: 'Income' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'adjustment', label: 'Adjust' },
];

export function TransactionsManager() {
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [desc, setDesc] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState('');
  const [timeInput, setTimeInput] = useState('');
  const [accId, setAccId] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [catInput, setCatInput] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [accounts, transactions, expenses, carWashes] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.expenses.toArray(),
      db.car_washes.toArray(),
    ]);
    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive),
      transactions: transactions
        .filter((t) => !t.isDeleted)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
      expenses: expenses.filter((e) => !e.isDeleted),
      carWashes: carWashes.filter((cw) => !cw.isDeleted),
    };
  }, []);

  const accountsById = useMemo(() => {
    const map = new Map<string, Account>();
    for (const acc of data?.accounts ?? []) map.set(acc.id, acc);
    return map;
  }, [data]);

  const metaByTx = useMemo(() => {
    const map = new Map<string, ExpenseMeta>();
    for (const meta of data?.expenses ?? []) map.set(meta.transactionId, meta);
    return map;
  }, [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.transactions ?? []).filter((tx) => {
      if (filter !== 'all' && tx.type !== filter) return false;
      if (!q) return true;
      const cat = tx.type === 'expense' ? metaByTx.get(tx.id)?.categoryNameSnapshot ?? '' : '';
      return (
        tx.description.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        tx.effectiveDate.includes(q)
      );
    });
  }, [data, filter, search, metaByTx]);

  const visible = showAll ? filtered : filtered.slice(0, 25);

  function startEdit(tx: LedgerTransaction) {
    setError(null);
    setNotice(null);
    setConfirmDeleteId(null);
    setEditingId(tx.id);
    setDesc(tx.description);
    setAmountInput(
      tx.type === 'adjustment' ? (tx.amountKobo / 100).toString() : (Math.abs(tx.amountKobo) / 100).toString(),
    );
    setDateInput(tx.effectiveDate);
    setTimeInput(tx.effectiveTime);
    setAccId(tx.accountId ?? '');
    setFromId(tx.fromAccountId ?? '');
    setToId(tx.toAccountId ?? '');
    setCatInput(tx.type === 'expense' ? metaByTx.get(tx.id)?.categoryNameSnapshot ?? '' : '');
  }

  async function saveEdit(tx: LedgerTransaction) {
    setError(null);
    setNotice(null);
    const num = Number(amountInput);
    if (!Number.isFinite(num) || num === 0) {
      setError('Enter a valid non-zero amount.');
      return;
    }
    const sign = num < 0 ? -1 : 1;
    const amountKobo = sign * nairaToKobo(Math.abs(num));

    setBusy(true);
    try {
      await updateLedgerTransactionEntry({
        transactionId: tx.id,
        description: desc,
        amountKobo,
        effectiveDate: dateInput,
        effectiveTime: timeInput,
        accountId: tx.type === 'transfer' ? undefined : accId,
        fromAccountId: tx.type === 'transfer' ? fromId : undefined,
        toAccountId: tx.type === 'transfer' ? toId : undefined,
        categoryName: tx.type === 'expense' ? catInput : undefined,
      });
      setEditingId(null);
      setNotice('Entry updated. Balances recalculated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update entry.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete(txId: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await softDeleteLedgerTransactionEntry(txId);
      setConfirmDeleteId(null);
      setNotice('Entry deleted. Balances recalculated.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete entry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900">Manage entries (edit / delete)</h2>
        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
          {filtered.length} shown
        </span>
      </div>

      <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
              filter === item.id
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search description, category, or YYYY-MM-DD"
          className="w-full rounded-xl border border-slate-300 pl-8 pr-3 py-2 text-xs text-slate-900"
        />
      </div>

      <FeedbackBanner error={error} notice={notice} />

      {visible.length === 0 ? (
        <EmptyCard text="No matching entries." />
      ) : (
        <div className="space-y-2">
          {visible.map((tx) => {
            const linkedToWash = isTransactionLinkedToCarWash(tx, data?.carWashes ?? []);
            const isEditing = editingId === tx.id;
            const isDeleting = confirmDeleteId === tx.id;
            const acc = tx.accountId ? accountsById.get(tx.accountId) : undefined;
            const cat = tx.type === 'expense' ? metaByTx.get(tx.id)?.categoryNameSnapshot : undefined;
            const subtitle =
              tx.type === 'transfer'
                ? `${accountsById.get(tx.fromAccountId ?? '')?.name ?? '?'} \u2192 ${accountsById.get(tx.toAccountId ?? '')?.name ?? '?'}`
                : tx.type === 'expense'
                  ? `${cat ?? 'Expense'} \u00B7 ${acc?.name ?? 'Account'}`
                  : `${tx.type.replace('_', ' ')} \u00B7 ${acc?.name ?? 'Account'}`;

            return (
              <div key={tx.id} className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2">
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-900">Edit {tx.type.replace('_', ' ')}</p>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="text-slate-500 p-1"
                        aria-label="Cancel edit"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={desc}
                      onChange={(e) => setDesc(e.target.value)}
                      placeholder="Description"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                    />
                    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder="Amount (NGN)"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                      />
                      {tx.type === 'expense' ? (
                        <input
                          type="text"
                          value={catInput}
                          onChange={(e) => setCatInput(e.target.value)}
                          placeholder="Category"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        />
                      ) : tx.type !== 'transfer' ? (
                        <select
                          value={accId}
                          onChange={(e) => setAccId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          {(data?.accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                    {tx.type === 'transfer' && (
                      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                        <select
                          value={fromId}
                          onChange={(e) => setFromId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          {(data?.accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>
                              From: {a.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={toId}
                          onChange={(e) => setToId(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          {(data?.accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>
                              To: {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                      <input
                        type="time"
                        value={timeInput}
                        onChange={(e) => setTimeInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => saveEdit(tx)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {busy ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 break-words">{tx.description}</p>
                        <p className="text-[10px] text-slate-500">
                          {subtitle} &middot; {tx.effectiveDate} {tx.effectiveTime}
                        </p>
                      </div>
                      <p className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                        {tx.type === 'expense' ? '-' : ''}
                        {formatNaira(tx.amountKobo)}
                      </p>
                    </div>

                    {isDeleting ? (
                      <div className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-rose-900">Delete this entry?</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => confirmDelete(tx.id)}
                            className="rounded-md bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : linkedToWash ? (
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          From WorkLog
                        </span>
                        <Link href="/worklog" className="text-[11px] font-semibold text-emerald-700 underline">
                          Edit in WorkLog
                        </Link>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => startEdit(tx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setConfirmDeleteId(tx.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {filtered.length > 25 && (
        <button
          type="button"
          onClick={() => setShowAll((s) => !s)}
          className="w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700"
        >
          {showAll ? 'Show latest 25' : `Show all ${filtered.length} entries`}
        </button>
      )}
    </section>
  );
}