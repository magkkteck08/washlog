'use client';
import { STAFF_PROFILE } from '@/lib/staff-profile';

import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database, Download, FileSpreadsheet, KeyRound, Lock, Printer, ShieldCheck, Upload } from 'lucide-react';
import { buildCarWashesCsv, buildTransactionsCsv, downloadTextFile } from '@/lib/exports';
import { calculatePeriodSummary } from '@/lib/ledger';
import { getMonthRange, getWeekRange } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { useAuth } from '@/components/AuthGate';
import { ClientReady } from '@/components/ClientReady';
import { FeedbackBanner } from '@/components/money/shared';
import { changePassword, MIN_PASSWORD_LENGTH } from '@/lib/auth';
import { getLagosDateKey } from '@/lib/dates';
import { db } from '@/lib/db';

interface BackupPayload {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  tables: Record<string, unknown[]>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function MyDataPageContent() {
  const { username, lock } = useAuth();
  const [storageText, setStorageText] = useState<string>('Checking...');
  const [busy, setBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    payload: BackupPayload;
    totalRows: number;
    tableCount: number;
  } | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwNotice, setPwNotice] = useState<string | null>(null);

  const exportData = useLiveQuery(async () => {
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

  const counts = useLiveQuery(async () => {
    const entries = await Promise.all(
      db.tables.map(async (table) => ({
        name: table.name,
        count: await table.count(),
      })),
    );
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }, []);

  useEffect(() => {
    let active = true;
    async function readEstimate() {
      try {
        if (!navigator.storage || !navigator.storage.estimate) {
          if (active) setStorageText('Unavailable in this browser');
          return;
        }
        const est = await navigator.storage.estimate();
        if (!active) return;
        const used = est.usage ?? 0;
        const quota = est.quota ?? 0;
        setStorageText(
          quota > 0 ? `${formatBytes(used)} used of ${formatBytes(quota)}` : `${formatBytes(used)} used`,
        );
      } catch {
        if (active) setStorageText('Unavailable');
      }
    }
    readEstimate();
    return () => {
      active = false;
    };
  }, [counts]);

  async function handleExportJson() {
    setBackupError(null);
    setBackupNotice(null);
    setBusy(true);
    try {
      const tables: Record<string, unknown[]> = {};
      let totalRows = 0;
      for (const table of db.tables) {
        const rows = await table.toArray();
        tables[table.name] = rows;
        totalRows += rows.length;
      }

      const payload: BackupPayload = {
        app: 'WashLog',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        tables,
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `washlog-backup-${getLagosDateKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setBackupNotice(`Exported ${totalRows} records across ${db.tables.length} tables.`);
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : 'Could not export backup.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    setBackupError(null);
    setBackupNotice(null);
    setPendingBackup(null);
    setConfirmRestore(false);

    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<BackupPayload>;
      if (parsed.app !== 'WashLog' || !parsed.tables || typeof parsed.tables !== 'object') {
        setBackupError('This file is not a valid WashLog JSON backup.');
        return;
      }

      let totalRows = 0;
      let tableCount = 0;
      for (const table of db.tables) {
        const rows = parsed.tables[table.name];
        if (Array.isArray(rows)) {
          tableCount += 1;
          totalRows += rows.length;
        }
      }

      if (tableCount === 0) {
        setBackupError('Backup file contains no matching WashLog tables.');
        return;
      }

      setPendingBackup({
        fileName: file.name,
        payload: parsed as BackupPayload,
        totalRows,
        tableCount,
      });
    } catch {
      setBackupError('Could not read JSON file. Make sure it is a valid WashLog backup.');
    }
  }

  async function handleConfirmRestore() {
    if (!pendingBackup || !confirmRestore) return;
    setBackupError(null);
    setBackupNotice(null);
    setBusy(true);
    try {
      const matchingTables = db.tables.filter((t) =>
        Array.isArray(pendingBackup.payload.tables[t.name]),
      );

      await db.transaction('rw', matchingTables, async () => {
        for (const table of matchingTables) {
          const rows = pendingBackup.payload.tables[table.name];
          await table.clear();
          if (rows.length > 0) {
            await table.bulkPut(rows);
          }
        }
      });

      setBackupNotice(
        `Restored ${pendingBackup.totalRows} records from ${pendingBackup.fileName}.`,
      );
      setPendingBackup(null);
      setConfirmRestore(false);
    } catch (err: unknown) {
      setBackupError(err instanceof Error ? err.message : 'Restore failed; existing data kept.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwNotice(null);

    if (!currentPw) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPw.length < MIN_PASSWORD_LENGTH) {
      setPwError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New passwords do not match.');
      return;
    }

    setPwBusy(true);
    try {
      await changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwNotice('Password updated. Your existing recovery key still works.');
    } catch (err: unknown) {
      setPwError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleExportWashesCsv() {
    setBackupError(null);
    setBackupNotice(null);
    if (!exportData) return;
    const csv = buildCarWashesCsv(exportData.carWashes, exportData.allocations);
    downloadTextFile(`washlog-washes-${getLagosDateKey()}.csv`, csv, 'text/csv;charset=utf-8');
    setBackupNotice(`Exported ${exportData.carWashes.length} car washes to CSV.`);
  }

  async function handleExportTxCsv() {
    setBackupError(null);
    setBackupNotice(null);
    if (!exportData) return;
    const csv = buildTransactionsCsv(exportData.transactions, exportData.accounts, exportData.expenses);
    downloadTextFile(`washlog-ledger-${getLagosDateKey()}.csv`, csv, 'text/csv;charset=utf-8');
    setBackupNotice(`Exported ${exportData.transactions.length} transactions to CSV.`);
  }

  function handlePrintPdf() {
    window.print();
  }

  const todayKey = getLagosDateKey();
  const lifetimeSum = exportData ? calculatePeriodSummary(exportData) : null;
  const monthSum = exportData ? calculatePeriodSummary({ ...exportData, range: getMonthRange(todayKey) }) : null;
  const weekSum = exportData ? calculatePeriodSummary({ ...exportData, range: getWeekRange(todayKey) }) : null;

  const totalRecords = (counts ?? []).reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center gap-2">
        <Database className="w-5 h-5 text-emerald-700" />
        <h1 className="text-lg font-bold text-slate-900">My Data</h1>
      </div>

      {/* Print-only PDF Report Sheet */}
      {lifetimeSum && monthSum && weekSum && exportData && (
        <div className="washlog-print-report hidden print:block text-black space-y-5 p-2">
          <div className="border-b border-black pb-2">
            <h1 className="text-xl font-bold">WashLog Financial Summary</h1>
            <p className="text-xs">Generated {todayKey} (Lagos) &middot; Offline Ledger Report</p>
            <p className="text-xs font-semibold mt-0.5">{STAFF_PROFILE.name} &middot; {STAFF_PROFILE.role} &middot; {STAFF_PROFILE.company}</p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-400 p-2">
              <p className="font-bold">This Week (Mon-Sun)</p>
              <p>Cars: {weekSum.carsWashedCount}</p>
              <p>Customer revenue: {formatNaira(weekSum.totalCustomerRevenueKobo)}</p>
              <p>Personal earned: {formatNaira(weekSum.totalPersonalEarningsKobo)}</p>
              <p>Expenses: {formatNaira(weekSum.totalExpensesKobo)}</p>
              <p>Net saved: {formatNaira(weekSum.netSavingsKobo)}</p>
            </div>
            <div className="border border-slate-400 p-2">
              <p className="font-bold">This Month</p>
              <p>Cars: {monthSum.carsWashedCount}</p>
              <p>Customer revenue: {formatNaira(monthSum.totalCustomerRevenueKobo)}</p>
              <p>Personal earned: {formatNaira(monthSum.totalPersonalEarningsKobo)}</p>
              <p>Expenses: {formatNaira(monthSum.totalExpensesKobo)}</p>
              <p>Net saved: {formatNaira(monthSum.netSavingsKobo)}</p>
            </div>
            <div className="border border-slate-400 p-2">
              <p className="font-bold">Lifetime</p>
              <p>Cars: {lifetimeSum.carsWashedCount}</p>
              <p>Customer revenue: {formatNaira(lifetimeSum.totalCustomerRevenueKobo)}</p>
              <p>Personal earned: {formatNaira(lifetimeSum.totalPersonalEarningsKobo)}</p>
              <p>Expenses: {formatNaira(lifetimeSum.totalExpensesKobo)}</p>
              <p>Net saved: {formatNaira(lifetimeSum.netSavingsKobo)}</p>
            </div>
          </div>
          <div className="border border-slate-400 p-2 text-xs">
            <p className="font-bold mb-1">Current Balances</p>
            <p>
              Cash: {formatNaira(lifetimeSum.cashBalanceKobo)} &middot; Bank: {formatNaira(lifetimeSum.bankBalanceKobo)} &middot; Savings: {formatNaira(lifetimeSum.savingsBalanceKobo)} &middot; Total: {formatNaira(lifetimeSum.totalMoneyKobo)}
            </p>
          </div>
          <div>
            <p className="font-bold text-xs mb-1">Recent Transactions (latest 40)</p>
            <table className="w-full text-[10px] border-collapse">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="py-1">Date</th>
                  <th className="py-1">Type</th>
                  <th className="py-1">Description</th>
                  <th className="py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {[...exportData.transactions]
                  .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
                  .slice(0, 40)
                  .map((tx) => (
                    <tr key={tx.id} className="border-b border-slate-200">
                      <td className="py-1">{tx.effectiveDate}</td>
                      <td className="py-1">{tx.type}</td>
                      <td className="py-1">{tx.description}</td>
                      <td className="py-1 text-right">{formatNaira(tx.amountKobo)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Local Storage Summary */}
      <section className="no-print rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Local database</h2>
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
            {totalRecords} records
          </span>
        </div>
        <p className="text-xs text-slate-500">Storage: {storageText}</p>
        <div className="grid grid-cols-2 min-[400px]:grid-cols-3 gap-2">
          {(counts ?? []).map((item) => (
            <div
              key={item.name}
              className="rounded-xl bg-slate-50 border border-slate-100 px-2.5 py-2 min-w-0"
            >
              <p className="text-[10px] text-slate-500 truncate">{item.name.replaceAll('_', ' ')}</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums">{item.count}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CSV & PDF Exports */}
      <section className="no-print rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Spreadsheet &amp; PDF exports</h2>
        <p className="text-xs text-slate-500">
          Download CSV files for Excel/Sheets, or open Print and choose <strong>Save as PDF</strong> for a clean summary report.
        </p>
        <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleExportWashesCsv}
            disabled={!exportData}
            className="rounded-xl border border-slate-300 bg-white py-2.5 px-2.5 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Washes CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportTxCsv}
            disabled={!exportData}
            className="rounded-xl border border-slate-300 bg-white py-2.5 px-2.5 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-sky-700 shrink-0" />
            <span>Ledger CSV</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={!exportData}
            className="rounded-xl bg-slate-900 py-2.5 px-2.5 text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Save PDF</span>
          </button>
        </div>
      </section>

      {/* Backup & Restore */}
      <section className="no-print rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Offline backup &amp; restore</h2>
        <p className="text-xs text-slate-500">
          Keep a JSON backup of your WashLog ledger on your phone or computer. Note: backups do not
          include your local login password.
        </p>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={busy}
            className="rounded-xl bg-emerald-700 py-3 px-3 text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export JSON backup
          </button>

          <label className="rounded-xl border border-slate-300 bg-white py-3 px-3 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer hover:bg-slate-50 active:scale-[0.98] transition">
            <Upload className="w-4 h-4" />
            Import JSON backup
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleFileSelected}
              className="hidden"
            />
          </label>
        </div>

        {pendingBackup && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2.5 text-xs text-amber-950">
            <p className="font-bold">Ready to restore: {pendingBackup.fileName}</p>
            <p>
              Contains <strong>{pendingBackup.totalRows}</strong> records across{' '}
              <strong>{pendingBackup.tableCount}</strong> tables (exported{' '}
              {pendingBackup.payload.exportedAt.slice(0, 10)}).
            </p>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={confirmRestore}
                onChange={(e) => setConfirmRestore(e.target.checked)}
                className="mt-0.5"
              />
              <span>Replace my current local records with this backup file.</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={!confirmRestore || busy}
                className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                {busy ? 'Restoring...' : 'Restore now'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingBackup(null);
                  setConfirmRestore(false);
                }}
                className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <FeedbackBanner error={backupError} notice={backupNotice} />
      </section>

      {/* Security & Login */}
      <section className="no-print rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">Security</h2>
              <p className="text-[11px] text-slate-500 leading-snug">
                {STAFF_PROFILE.name} &middot; {STAFF_PROFILE.role} at {STAFF_PROFILE.company} &middot; Login: <strong>{username || 'Admin'}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={lock}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock now
          </button>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-2.5 pt-2 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />
            Change password
          </p>
          <input
            type="password"
            autoComplete="current-password"
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            placeholder="Current password"
            className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
            <input
              type="password"
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder={`New (min ${MIN_PASSWORD_LENGTH} chars)`}
              className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new"
              className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </div>
          <FeedbackBanner error={pwError} notice={pwNotice} />
          <button
            type="submit"
            disabled={pwBusy}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {pwBusy ? 'Updating...' : 'Update password'}
          </button>
        </form>
      </section>
    </div>
  );
}

export default function MyDataPage() {
  return (
    <ClientReady
      fallback={<div className="py-10 text-center text-sm text-slate-500">Loading My Data...</div>}
    >
      <MyDataPageContent />
    </ClientReady>
  );
}