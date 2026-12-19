'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { FeedbackBanner } from '@/components/money/shared';
import { getLagosDateKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { formatNaira } from '@/lib/money';
import {
  buildOwnerReportEmail,
  buildOwnerWhatsAppUrl,
  computeDailyOwnerReport,
  formatOwnerReportWhatsAppText,
  formatPct,
  isLikelyShopExpense,
  normalizeWhatsAppNumber,
  shiftDateKey,
  type ExpenseRule,
  type ReportExpenseLine,
} from '@/lib/owner-report';
import {
  getOwnerReportImageFilename,
  ownerReportCanvasToBlob,
  renderOwnerReportToCanvas,
} from '@/lib/owner-report-image';

const EMAIL_KEY = 'washlog.ownerReport.email.v1';
const WHATSAPP_KEY = 'washlog.ownerReport.whatsapp.v1';
const RULE_KEY = 'washlog.ownerReport.expenseRule.v1';
const SHOP_EXPENSES_KEY = 'washlog.ownerReport.shopExpenses.v1';
const EXCLUDED_JOBS_KEY = 'washlog.ownerReport.excludedJobs.v1';

interface SavedShopExpense {
  id: string;
  label: string;
  amountKobo: number;
}

export function OwnerDailyReportPanel() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const today = getLagosDateKey();
  const yesterday = shiftDateKey(today, -1);

  const [selectedDate, setSelectedDate] = useState(today);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerWhatsApp, setOwnerWhatsApp] = useState('');
  const [expenseRule, setExpenseRule] = useState<ExpenseRule>('from_business');
  const [shopExpensesByDate, setShopExpensesByDate] = useState<Record<string, SavedShopExpense[]>>({});
  const [excludedJobsByDate, setExcludedJobsByDate] = useState<Record<string, string[]>>({});
  const [ledgerToggleOverrides, setLedgerToggleOverrides] = useState<Record<string, boolean>>({});

  const [expLabel, setExpLabel] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [includeWorkSummary, setIncludeWorkSummary] = useState(true);
  const [includeItemizedList, setIncludeItemizedList] = useState(true);
  const [includeWorkerBreakdown, setIncludeWorkerBreakdown] = useState(true);
  const [note, setNote] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [showImagePreview, setShowImagePreview] = useState(true);

  const [imageBusy, setImageBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      const savedEmail = window.localStorage.getItem(EMAIL_KEY);
      if (savedEmail) setOwnerEmail(savedEmail);

      const savedWhatsApp = window.localStorage.getItem(WHATSAPP_KEY);
      if (savedWhatsApp) setOwnerWhatsApp(savedWhatsApp);

      const savedRule = window.localStorage.getItem(RULE_KEY);
      if (savedRule === 'from_business' || savedRule === 'before_split') {
        setExpenseRule(savedRule);
      }

      const rawExpenses = window.localStorage.getItem(SHOP_EXPENSES_KEY);
      if (rawExpenses) {
        const parsed = JSON.parse(rawExpenses) as Record<string, SavedShopExpense[]>;
        if (parsed && typeof parsed === 'object') setShopExpensesByDate(parsed);
      }

      const rawExcluded = window.localStorage.getItem(EXCLUDED_JOBS_KEY);
      if (rawExcluded) {
        const parsed = JSON.parse(rawExcluded) as Record<string, string[]>;
        if (parsed && typeof parsed === 'object') setExcludedJobsByDate(parsed);
      }
    } catch {
      // Ignore storage access failures
    }
  }, []);

  const dbData = useLiveQuery(async () => {
    const [carWashes, allocations, transactions, expenseMeta] = await Promise.all([
      db.car_washes.toArray(),
      db.allocations.toArray(),
      db.transactions.toArray(),
      db.expenses.toArray(),
    ]);
    return { carWashes, allocations, transactions, expenseMeta };
  }, []);

  const ledgerExpensesForDay = useMemo(() => {
    if (!dbData) return [];
    const catByTxId = new Map<string, string>();
    for (const meta of dbData.expenseMeta) {
      if (!meta.isDeleted && meta.transactionId) {
        catByTxId.set(meta.transactionId, meta.categoryNameSnapshot || '');
      }
    }
    return dbData.transactions
      .filter(
        (tx) =>
          !tx.isDeleted &&
          tx.type === 'expense' &&
          tx.effectiveDate === selectedDate,
      )
      .map((tx) => {
        const category = catByTxId.get(tx.id) || '';
        const defaultIncluded = isLikelyShopExpense(tx.description || '', category);
        const overrideKey = `${selectedDate}:${tx.id}`;
        const included =
          overrideKey in ledgerToggleOverrides
            ? ledgerToggleOverrides[overrideKey]
            : defaultIncluded;
        return {
          id: tx.id,
          label: tx.description || category || 'Expense',
          category,
          amountKobo: tx.amountKobo,
          included,
        };
      });
  }, [dbData, selectedDate, ledgerToggleOverrides]);

  const savedShopExpenses = useMemo(
    () => shopExpensesByDate[selectedDate] ?? [],
    [shopExpensesByDate, selectedDate],
  );

  const includedExpenses = useMemo<ReportExpenseLine[]>(() => {
    const fromLedger: ReportExpenseLine[] = ledgerExpensesForDay
      .filter((e) => e.included)
      .map((e) => ({
        id: `ledger:${e.id}`,
        label: e.label,
        amountKobo: e.amountKobo,
        source: 'ledger',
      }));
    const fromShop: ReportExpenseLine[] = savedShopExpenses.map((e) => ({
      id: `shop:${e.id}`,
      label: e.label,
      amountKobo: e.amountKobo,
      source: 'shop',
    }));
    return [...fromLedger, ...fromShop];
  }, [ledgerExpensesForDay, savedShopExpenses]);

  // All recorded jobs for the selected day (for the on-card checklist)
  const allDaySummary = useMemo(() => {
    return computeDailyOwnerReport({
      dateKey: selectedDate,
      carWashes: dbData?.carWashes ?? [],
      allocations: dbData?.allocations ?? [],
      expenses: [],
      expenseRule,
    });
  }, [dbData, selectedDate, expenseRule]);

  const excludedSet = useMemo(
    () => new Set(excludedJobsByDate[selectedDate] ?? []),
    [excludedJobsByDate, selectedDate],
  );

  const includedCarWashes = useMemo(() => {
    const all = dbData?.carWashes ?? [];
    if (excludedSet.size === 0) return all;
    return all.filter((cw) => !(cw.effectiveDate === selectedDate && excludedSet.has(cw.id)));
  }, [dbData, selectedDate, excludedSet]);

  const summary = useMemo(() => {
    return computeDailyOwnerReport({
      dateKey: selectedDate,
      carWashes: includedCarWashes,
      allocations: dbData?.allocations ?? [],
      expenses: includedExpenses,
      expenseRule,
    });
  }, [includedCarWashes, dbData, selectedDate, includedExpenses, expenseRule]);

  const excludedCount = Math.max(0, allDaySummary.totalWashes - summary.totalWashes);

  // Keep canvas in sync so Save PNG & Share image + text work instantaneously
  useEffect(() => {
    if (!canvasRef.current) return;
    renderOwnerReportToCanvas(canvasRef.current, {
      summary,
      includeWorkSummary,
      includeItemizedList,
      includeWorkerBreakdown,
      note,
    });
  }, [summary, includeWorkSummary, includeItemizedList, includeWorkerBreakdown, note]);

  const emailDraft = useMemo(
    () =>
      buildOwnerReportEmail({
        summary,
        includeWorkSummary,
        includeItemizedList,
        includeWorkerBreakdown,
        note,
      }),
    [summary, includeWorkSummary, includeItemizedList, includeWorkerBreakdown, note],
  );

  const mailtoUrl = useMemo(() => {
    const to = encodeURIComponent(ownerEmail.trim());
    const subj = encodeURIComponent(emailDraft.subject);
    const body = encodeURIComponent(emailDraft.body);
    return `mailto:${to}?subject=${subj}&body=${body}`;
  }, [ownerEmail, emailDraft]);

  const normalizedWa = useMemo(
    () => normalizeWhatsAppNumber(ownerWhatsApp),
    [ownerWhatsApp],
  );
  const hasTypedWa = ownerWhatsApp.trim().length > 0;
  const waIsInvalid = hasTypedWa && normalizedWa.length < 7;

  const whatsappText = useMemo(
    () => formatOwnerReportWhatsAppText(emailDraft.subject, emailDraft.body),
    [emailDraft],
  );

  const whatsappUrl = useMemo(
    () => buildOwnerWhatsAppUrl(ownerWhatsApp, whatsappText),
    [ownerWhatsApp, whatsappText],
  );

  function saveExcludedJobsMap(nextMap: Record<string, string[]>) {
    setExcludedJobsByDate(nextMap);
    try {
      window.localStorage.setItem(EXCLUDED_JOBS_KEY, JSON.stringify(nextMap));
    } catch {
      // Ignore
    }
  }

  function toggleJobIncluded(jobId: string, include: boolean) {
    const current = new Set(excludedJobsByDate[selectedDate] ?? []);
    if (include) current.delete(jobId);
    else current.add(jobId);
    const nextMap = { ...excludedJobsByDate };
    if (current.size === 0) delete nextMap[selectedDate];
    else nextMap[selectedDate] = Array.from(current);
    saveExcludedJobsMap(nextMap);
  }

  function setAllJobsIncluded(includeAll: boolean) {
    const nextMap = { ...excludedJobsByDate };
    if (includeAll) {
      delete nextMap[selectedDate];
    } else {
      nextMap[selectedDate] = allDaySummary.washRows.map((row) => row.id);
    }
    saveExcludedJobsMap(nextMap);
  }

  function handleOwnerEmailChange(val: string) {
    setOwnerEmail(val);
    try {
      window.localStorage.setItem(EMAIL_KEY, val);
    } catch {
      // Ignore
    }
  }

  function handleOwnerWhatsAppChange(val: string) {
    setOwnerWhatsApp(val);
    try {
      window.localStorage.setItem(WHATSAPP_KEY, val);
    } catch {
      // Ignore
    }
  }

  function handleRuleChange(next: ExpenseRule) {
    setExpenseRule(next);
    try {
      window.localStorage.setItem(RULE_KEY, next);
    } catch {
      // Ignore
    }
  }

  function toggleLedgerExpense(txId: string, nextChecked: boolean) {
    setLedgerToggleOverrides((prev) => ({
      ...prev,
      [`${selectedDate}:${txId}`]: nextChecked,
    }));
  }

  function handleAddShopExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanLabel = expLabel.trim();
    const num = Number(expAmount.replace(/,/g, '').trim());
    const amountKobo = Math.round(num * 100);

    if (!cleanLabel) {
      setError('Enter what was bought (for example, Petrol or Soap).');
      return;
    }
    if (!Number.isFinite(num) || amountKobo <= 0) {
      setError('Enter an expense amount greater than \u20A60.');
      return;
    }

    const entry: SavedShopExpense = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: cleanLabel,
      amountKobo,
    };

    const nextMap = {
      ...shopExpensesByDate,
      [selectedDate]: [...(shopExpensesByDate[selectedDate] ?? []), entry],
    };
    setShopExpensesByDate(nextMap);
    try {
      window.localStorage.setItem(SHOP_EXPENSES_KEY, JSON.stringify(nextMap));
    } catch {
      // Ignore
    }
    setExpLabel('');
    setExpAmount('');
    setNotice(`Added "${cleanLabel}" (${formatNaira(amountKobo)}) to this report.`);
  }

  function handleRemoveShopExpense(id: string) {
    const nextList = (shopExpensesByDate[selectedDate] ?? []).filter((x) => x.id !== id);
    const nextMap = { ...shopExpensesByDate, [selectedDate]: nextList };
    setShopExpensesByDate(nextMap);
    try {
      window.localStorage.setItem(SHOP_EXPENSES_KEY, JSON.stringify(nextMap));
    } catch {
      // Ignore
    }
  }

  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleSavePng() {
    if (!canvasRef.current) return;
    setError(null);
    setNotice(null);
    setImageBusy(true);
    try {
      renderOwnerReportToCanvas(canvasRef.current, {
        summary,
        includeWorkSummary,
        includeItemizedList,
        includeWorkerBreakdown,
        note,
      });
      const blob = await ownerReportCanvasToBlob(canvasRef.current);
      const filename = getOwnerReportImageFilename(selectedDate);
      downloadBlob(blob, filename);
      setNotice(`Saved ${filename} to your downloads.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save report image.');
    } finally {
      setImageBusy(false);
    }
  }

  async function handleShareImageAndText() {
    if (!canvasRef.current) return;
    setError(null);
    setNotice(null);
    setImageBusy(true);
    try {
      renderOwnerReportToCanvas(canvasRef.current, {
        summary,
        includeWorkSummary,
        includeItemizedList,
        includeWorkerBreakdown,
        note,
      });
      const blob = await ownerReportCanvasToBlob(canvasRef.current);
      const filename = getOwnerReportImageFilename(selectedDate);
      const file = new File([blob], filename, { type: 'image/png' });
      const nav = window.navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };

      if (
        typeof nav.share === 'function' &&
        typeof nav.canShare === 'function' &&
        nav.canShare({ files: [file] })
      ) {
        await nav.share({
          files: [file],
          title: emailDraft.subject,
          text: whatsappText,
        });
        setNotice(
          whatsappText.length > 1000
            ? 'Shared image and text. If WhatsApp trims a long caption, tap Copy text to paste the full text.'
            : 'Shared report image and text.',
        );
      } else {
        downloadBlob(blob, filename);
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(whatsappText).catch(() => {});
        }
        setNotice('Report PNG downloaded and full text copied — attach both in WhatsApp or Gmail.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not share report image.');
    } finally {
      setImageBusy(false);
    }
  }

  function handleWhatsAppClick(e: React.MouseEvent<HTMLAnchorElement>) {
    setError(null);
    setNotice(null);
    if (waIsInvalid) {
      e.preventDefault();
      setError('Enter a valid WhatsApp number (for example, 08031234567 or +2348031234567).');
      return;
    }
    if (whatsappUrl.length > 2000) {
      setNotice(
        'Opening WhatsApp text chat. If the bottom of the list gets cut off, tap Copy text and paste it in.',
      );
    } else {
      setNotice(
        normalizedWa
          ? `Opening WhatsApp chat with +${normalizedWa}.`
          : 'Opening WhatsApp — pick the owner contact to send the report.',
      );
    }
  }

  function handleSendEmail() {
    setError(null);
    setNotice(null);
    window.location.href = mailtoUrl;
    if (mailtoUrl.length > 1800) {
      setNotice(
        'Opened email app. If your app cuts off the bottom of the list, tap Copy text and paste it in.',
      );
    } else {
      setNotice(
        ownerEmail.trim()
          ? `Opening email draft to ${ownerEmail.trim()}.`
          : 'Opening email draft — enter the owner email in the To field (or save it above).',
      );
    }
  }

  async function handleCopyReport() {
    setError(null);
    setNotice(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard is unavailable in this browser.');
      }
      const text = `Subject: ${emailDraft.subject}\n\n${emailDraft.body}`;
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setNotice('Daily owner report copied. Paste into WhatsApp, Gmail, or SMS.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not copy report.');
    }
  }

  async function handleShareReport() {
    setError(null);
    setNotice(null);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: emailDraft.subject,
          text: emailDraft.body,
        });
        setNotice('Report text shared.');
      } else {
        await handleCopyReport();
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not share report.');
    }
  }

  return (
    <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Mail className="w-4 h-4 text-emerald-700 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900">End-of-day owner report</h2>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
          {excludedCount > 0
            ? `${summary.totalWashes}/${allDaySummary.totalWashes} jobs`
            : `${summary.totalWashes} ${summary.totalWashes === 1 ? 'job' : 'jobs'}`}
        </span>
      </div>

      <p className="text-xs text-slate-500 leading-relaxed">
        Share a clean PNG report card with full text (or send direct via WhatsApp/email). Choose
        which jobs done on the selected day to include below.
      </p>

      {/* Date Picker & Quick Day Switch */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value || today)}
          className="flex-1 min-w-[140px] rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-900"
        />
        <button
          type="button"
          onClick={() => setSelectedDate(today)}
          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
            selectedDate === today
              ? 'bg-emerald-700 text-white'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => setSelectedDate(yesterday)}
          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
            selectedDate === yesterday
              ? 'bg-emerald-700 text-white'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          Yesterday
        </button>
      </div>

      {/* Saved Owner Contacts */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="space-y-1">
          <label className="block text-[11px] font-semibold text-slate-700">
            Owner&apos;s WhatsApp number (saved on this device)
          </label>
          <input
            type="tel"
            inputMode="tel"
            value={ownerWhatsApp}
            onChange={(e) => handleOwnerWhatsAppChange(e.target.value)}
            placeholder="08031234567 or +2348031234567"
            className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
          />
          {hasTypedWa && (
            <p
              className={`text-[10px] ${
                waIsInvalid ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {waIsInvalid
                ? 'Enter a valid number (Nigerian 11-digit or international with country code).'
                : `Direct chat ready for +${normalizedWa}`}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-semibold text-slate-700">
            Owner&apos;s email (saved on this device)
          </label>
          <input
            type="email"
            value={ownerEmail}
            onChange={(e) => handleOwnerEmailChange(e.target.value)}
            placeholder="owner@eightandeight.com"
            className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
          />
        </div>
      </div>

      {/* Counts & Gross Totals */}
      <div className="grid grid-cols-2 gap-2">
        {includeWorkSummary && (
          <>
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Cars washed
              </p>
              <p className="text-lg font-extrabold text-slate-900 leading-tight">
                {summary.cars.count}
              </p>
              <p className="text-[11px] text-slate-600">{formatNaira(summary.cars.revenueKobo)}</p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Bikes washed
              </p>
              <p className="text-lg font-extrabold text-slate-900 leading-tight">
                {summary.bikes.count}
              </p>
              <p className="text-[11px] text-slate-600">{formatNaira(summary.bikes.revenueKobo)}</p>
            </div>
            {summary.rugs.count > 0 && (
              <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Rugs washed
                </p>
                <p className="text-lg font-extrabold text-slate-900 leading-tight">
                  {summary.rugs.count}
                </p>
                <p className="text-[11px] text-slate-600">{formatNaira(summary.rugs.revenueKobo)}</p>
              </div>
            )}
          </>
        )}
        <div
          className={`rounded-xl bg-emerald-50 border border-emerald-200/70 p-2.5 ${
            includeWorkSummary && summary.rugs.count > 0 ? '' : 'col-span-2'
          }`}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
            Total customer payments received
          </p>
          <p className="text-lg font-extrabold text-emerald-950 leading-tight">
            {formatNaira(summary.grossRevenueKobo)}
          </p>
          <p className="text-[11px] text-emerald-800/80">
            Business {formatPct(summary.grossBusinessPct)} &middot; Supervisor{' '}
            {formatPct(summary.grossPersonalPct)} &middot; Colleague{' '}
            {formatPct(summary.grossColleaguePct)}
          </p>
        </div>
      </div>

      {/* Jobs Done Checklist (select which washes to include per day) */}
      <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-900">
            Jobs done on {selectedDate}{' '}
            <span className="font-semibold text-slate-500">
              ({summary.totalWashes}/{allDaySummary.totalWashes} included)
            </span>
          </p>
          {allDaySummary.totalWashes > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setAllJobsIncluded(true)}
                className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setAllJobsIncluded(false)}
                className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700"
              >
                None
              </button>
            </div>
          )}
        </div>

        {allDaySummary.washRows.length === 0 ? (
          <p className="text-[11px] text-slate-500">No jobs recorded on {selectedDate}.</p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
            {allDaySummary.washRows.map((row) => {
              const checked = !excludedSet.has(row.id);
              const tag = row.kind === 'bike' ? 'Bike' : row.kind === 'rug' ? 'Rug' : 'Car';
              return (
                <label
                  key={row.id}
                  className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                    checked
                      ? 'bg-white border-emerald-200/80 text-slate-900'
                      : 'bg-slate-100/70 border-slate-200 text-slate-400'
                  }`}
                >
                  <span className="flex items-start gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => toggleJobIncluded(row.id, e.target.checked)}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 leading-snug">
                      <span className="block font-semibold truncate">
                        {row.time ? `${row.time} \u00B7 ` : ''}[{tag}] {row.item} - {row.service}
                      </span>
                      <span className="block text-[10px] text-slate-500 truncate">
                        {row.splitSummary}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums">
                    {formatNaira(row.amountKobo)}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {excludedCount > 0 && (
          <p className="text-[10px] font-medium text-amber-800">
            {excludedCount} {excludedCount === 1 ? 'job' : 'jobs'} excluded from this report. Your
            WorkLog records are unchanged.
          </p>
        )}
      </div>

      {/* Expenses Section */}
      <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-900">Daily expenses (petrol, soap, etc.)</p>
          <span className="text-[11px] font-bold text-rose-700">
            {summary.totalExpensesKobo > 0
              ? `-${formatNaira(summary.totalExpensesKobo)}`
              : formatNaira(0)}
          </span>
        </div>

        {ledgerExpensesForDay.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Logged in Money on {selectedDate} (tick shop expenses)
            </p>
            {ledgerExpensesForDay.map((exp) => (
              <label
                key={exp.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200/70 px-2.5 py-1.5 text-xs"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={exp.included}
                    onChange={(e) => toggleLedgerExpense(exp.id, e.target.checked)}
                  />
                  <span className="truncate text-slate-800">{exp.label}</span>
                </span>
                <span className="shrink-0 font-semibold text-slate-900">
                  {formatNaira(exp.amountKobo)}
                </span>
              </label>
            ))}
          </div>
        )}

        {savedShopExpenses.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Added for this report
            </p>
            {savedShopExpenses.map((exp) => (
              <div
                key={exp.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-white border border-rose-200/70 px-2.5 py-1.5 text-xs"
              >
                <span className="truncate text-slate-800">{exp.label}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-semibold text-rose-700">
                    {formatNaira(exp.amountKobo)}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove expense"
                    onClick={() => handleRemoveShopExpense(exp.id)}
                    className="text-slate-400 hover:text-rose-700 p-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddShopExpense} className="grid grid-cols-12 gap-1.5 pt-0.5">
          <input
            type="text"
            value={expLabel}
            onChange={(e) => setExpLabel(e.target.value)}
            placeholder="Petrol, soap..."
            className="col-span-6 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          />
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
            placeholder="\u20A6 Amt"
            className="col-span-4 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          />
          <button
            type="submit"
            className="col-span-2 rounded-lg bg-slate-900 text-white flex items-center justify-center py-1.5"
            aria-label="Add shop expense"
          >
            <Plus className="w-4 h-4" />
          </button>
        </form>
        <p className="text-[10px] text-slate-500">
          Report-only shop expenses stay here and do not change your personal Money balance.
        </p>
      </div>

      {/* Expense Calculation Rule */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => handleRuleChange('from_business')}
          className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
            expenseRule === 'from_business'
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          <p className="text-[11px] font-bold leading-tight">From business share</p>
          <p
            className={`text-[10px] leading-tight mt-0.5 ${
              expenseRule === 'from_business' ? 'text-emerald-100' : 'text-slate-500'
            }`}
          >
            Owner covers petrol
          </p>
        </button>
        <button
          type="button"
          onClick={() => handleRuleChange('before_split')}
          className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
            expenseRule === 'before_split'
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          <p className="text-[11px] font-bold leading-tight">Deduct before split</p>
          <p
            className={`text-[10px] leading-tight mt-0.5 ${
              expenseRule === 'before_split' ? 'text-emerald-100' : 'text-slate-500'
            }`}
          >
            Apply % after petrol
          </p>
        </button>
      </div>

      {/* Final Split After Expenses */}
      <div className="rounded-xl bg-gradient-to-br from-emerald-900 to-slate-900 text-white p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-emerald-100/80">Balance after expenses</span>
          <span className="font-extrabold text-sm">
            {formatNaira(summary.netAfterExpensesKobo)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs border-t border-white/10 pt-2">
          <span className="text-emerald-100">Final amount due to Owner/Business</span>
          <span className="font-extrabold text-emerald-300 text-sm">
            {formatNaira(summary.finalBusinessKobo)}{' '}
            <span className="text-[11px] font-semibold text-emerald-100/90">
              ({formatPct(summary.netBusinessPctOfGross)} gross)
            </span>
          </span>
        </div>
        {includeWorkerBreakdown && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200/90">
            <span>
              Supervisor earnings: <strong>{formatNaira(summary.finalPersonalKobo)}</strong> (
              {formatPct(summary.netPersonalPctOfGross)})
            </span>
            <span>
              Colleague: <strong>{formatNaira(summary.finalColleagueKobo)}</strong> (
              {formatPct(summary.netColleaguePctOfGross)})
            </span>
          </div>
        )}
      </div>

      {summary.totalWashes > 0 &&
        (!summary.reconcilesToGross ||
          summary.duplicateRoleCount > 0 ||
          summary.unallocatedCount > 0) && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
            <p className="font-bold">Allocation check</p>
            {summary.duplicateRoleCount > 0 && (
              <p>
                {summary.duplicateRoleCount} job(s) had duplicate allocation rows in local
                storage; totals were grouped by role to avoid double labels.
              </p>
            )}
            {summary.unallocatedCount > 0 && (
              <p>{summary.unallocatedCount} job(s) have no recorded allocation rows.</p>
            )}
            {!summary.reconcilesToGross && (
              <p>
                Recorded allocations do not add up to total customer payments received.
              </p>
            )}
          </div>
        )}

      {/* Report Content Toggles & Note */}
      <div className="space-y-1.5 text-xs text-slate-700">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeWorkSummary}
            onChange={(e) => setIncludeWorkSummary(e.target.checked)}
          />
          <span>Include washes done summary (cars, bikes, rugs count)</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeItemizedList}
            onChange={(e) => setIncludeItemizedList(e.target.checked)}
          />
          <span>Include list of jobs done (itemized sales)</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeWorkerBreakdown}
            onChange={(e) => setIncludeWorkerBreakdown(e.target.checked)}
          />
          <span>Include supervisor &amp; colleague earnings</span>
        </label>
      </div>

      <input
        type="text"
        maxLength={140}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note (e.g., Bought petrol for generator, cash intact)"
        className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
      />

      {/* Preview Toggles */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setShowImagePreview((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>{showImagePreview ? 'Hide report image' : 'Preview report image'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{showPreview ? 'Hide text preview' : 'Preview message text'}</span>
          </button>
        </div>

        <div
          className={
            showImagePreview
              ? 'max-h-[420px] overflow-y-auto rounded-2xl border border-slate-200 bg-slate-200 p-1 shadow-inner'
              : 'hidden'
          }
        >
          <canvas ref={canvasRef} className="w-full h-auto block rounded-xl" />
        </div>

        {showPreview && (
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] leading-relaxed font-sans">
            {`WhatsApp: ${normalizedWa ? `+${normalizedWa}` : '(pick contact in WhatsApp)'}\nEmail: ${ownerEmail.trim() || '(enter when sending)'}\nSubject: ${emailDraft.subject}\n\n${emailDraft.body}`}
          </pre>
        )}
      </div>

      <FeedbackBanner error={error} notice={notice} />

      {/* Primary Image + Text Share Row */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={imageBusy}
          onClick={handleShareImageAndText}
          className="rounded-xl bg-emerald-700 py-2.5 px-3 text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
        >
          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{imageBusy ? 'Preparing...' : 'Share image + text'}</span>
        </button>
        <button
          type="button"
          disabled={imageBusy}
          onClick={handleSavePng}
          className="rounded-xl border border-emerald-700 bg-emerald-50 py-2.5 px-3 text-xs font-bold text-emerald-900 flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Save PNG</span>
        </button>
      </div>

      {/* Direct Channels & Copy */}
      <div className="grid grid-cols-2 gap-2">
        <a
          href={waIsInvalid ? '#' : whatsappUrl}
          target={waIsInvalid ? undefined : '_blank'}
          rel={waIsInvalid ? undefined : 'noopener noreferrer'}
          onClick={handleWhatsAppClick}
          className="rounded-xl bg-slate-900 py-2.5 px-3 text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-sm"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>WhatsApp text</span>
        </a>
        <button
          type="button"
          onClick={handleSendEmail}
          className="rounded-xl border border-slate-300 bg-white py-2.5 px-3 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5"
        >
          <Mail className="w-3.5 h-3.5 shrink-0" />
          <span>Email</span>
        </button>
        <button
          type="button"
          onClick={handleShareReport}
          className="rounded-xl border border-slate-300 bg-white py-2.5 px-3 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5"
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" />
          <span>Share text</span>
        </button>
        <button
          type="button"
          onClick={handleCopyReport}
          className="rounded-xl border border-slate-300 bg-white py-2.5 px-3 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{copied ? 'Copied' : 'Copy text'}</span>
        </button>
      </div>

      <p className="text-[10px] text-slate-500 leading-snug">
        Tip: Tap <strong>Share image + text</strong> and pick WhatsApp to send both the PNG card
        and text together. The direct <strong>WhatsApp text</strong> button sends text only.
      </p>
    </section>
  );
}