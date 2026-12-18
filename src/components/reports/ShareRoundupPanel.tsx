'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Copy, Download, Share2, Sparkles } from 'lucide-react';
import { FeedbackBanner } from '@/components/money/shared';
import { getLagosDateKey, getMonthRange, getWeekRange } from '@/lib/dates';
import { db } from '@/lib/db';
import { calculatePeriodSummary } from '@/lib/ledger';
import {
  buildShareCaption,
  canvasToPngBlob,
  computeWashHighlights,
  getMilestoneBadge,
  renderShareCardToCanvas,
  type ShareCardPayload,
  type ShareMode,
  type SharePeriod,
} from '@/lib/share-card';

const PERIOD_OPTIONS: Array<{ id: SharePeriod; label: string; title: string }> = [
  { id: 'today', label: 'Today', title: 'Today' },
  { id: 'week', label: 'This week', title: 'This Week (Mon\u2013Sun)' },
  { id: 'month', label: 'This month', title: 'This Month' },
  { id: 'all', label: 'All time', title: 'All Time' },
];

const MODE_OPTIONS: Array<{ id: ShareMode; label: string; hint: string }> = [
  { id: 'milestone', label: 'Milestone', hint: 'No \u20A6 amounts' },
  { id: 'team', label: 'Team', hint: 'Revenue & split' },
  { id: 'full', label: 'Full', hint: 'With finances' },
];

export function ShareRoundupPanel() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [period, setPeriod] = useState<SharePeriod>('week');
  const [mode, setMode] = useState<ShareMode>('milestone');
  const [showCompanyRole, setShowCompanyRole] = useState(true);
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [includeBalances, setIncludeBalances] = useState(false);
  const [customNote, setCustomNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [accounts, transactions, carWashes, allocations] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.toArray(),
      db.car_washes.toArray(),
      db.allocations.toArray(),
    ]);
    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive),
      transactions: transactions.filter((t) => !t.isDeleted),
      carWashes: carWashes.filter((cw) => !cw.isDeleted),
      allocations: allocations.filter((al) => !al.isDeleted),
    };
  }, []);

  const today = getLagosDateKey();

  const range = useMemo(() => {
    switch (period) {
      case 'today':
        return { startDate: today, endDate: today };
      case 'week':
        return getWeekRange(today);
      case 'month':
        return getMonthRange(today);
      case 'all':
        return undefined;
    }
  }, [period, today]);

  const payload = useMemo<ShareCardPayload | null>(() => {
    if (!data) return null;
    const summary = calculatePeriodSummary({ ...data, range });
    const scopedWashes = range
      ? data.carWashes.filter(
          (cw) => cw.effectiveDate >= range.startDate && cw.effectiveDate <= range.endDate,
        )
      : data.carWashes;
    const highlights = computeWashHighlights(scopedWashes);
    const periodMeta = PERIOD_OPTIONS.find((p) => p.id === period) ?? PERIOD_OPTIONS[1];
    const dateRangeLabel = range
      ? range.startDate === range.endDate
        ? range.startDate
        : `${range.startDate} to ${range.endDate}`
      : 'All recorded days';

    return {
      period,
      periodTitle: periodMeta.title,
      dateRangeLabel,
      generatedDate: today,
      mode,
      showCompanyRole,
      showBreakdown,
      includeBalances: mode === 'full' ? includeBalances : false,
      customNote,
      summary,
      activeDays: highlights.activeDays,
      topService: highlights.topService,
      topItem: highlights.topItem,
      milestoneBadge: getMilestoneBadge(summary.carsWashedCount, period),
    };
  }, [data, range, period, today, mode, showCompanyRole, showBreakdown, includeBalances, customNote]);

  useEffect(() => {
    if (!payload || !canvasRef.current) return;
    renderShareCardToCanvas(canvasRef.current, payload);
  }, [payload]);

  function getFilename(): string {
    const tag = mode === 'milestone' ? 'milestone' : mode === 'team' ? 'team' : 'roundup';
    return `washlog-${tag}-${period}-${today}.png`;
  }

  function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleDownloadPng() {
    if (!canvasRef.current || !payload) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      triggerDownload(blob, getFilename());
      setNotice(`Saved ${getFilename()} to your downloads.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save PNG card.');
    } finally {
      setBusy(false);
    }
  }

  async function handleShare() {
    if (!canvasRef.current || !payload) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      const filename = getFilename();
      const caption = buildShareCaption(payload);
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
          title: 'WashLog',
          text: caption,
        });
        setNotice('Shared successfully.');
      } else {
        triggerDownload(blob, filename);
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(caption).catch(() => {});
        }
        setNotice('Image downloaded (and caption copied) — ready to post anywhere.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not share card.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyCaption() {
    if (!payload) return;
    setError(null);
    setNotice(null);
    try {
      const caption = buildShareCaption(payload);
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard is unavailable in this browser.');
      }
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setNotice('Summary text copied. Paste straight into WhatsApp or social media.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not copy summary text.');
    }
  }

  return (
    <section className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900">Share roundup or milestone</h2>
        </div>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
          {mode === 'milestone' ? 'Private (no \u20A6)' : mode === 'team' ? 'Team' : 'Full'}
        </span>
      </div>

      <p className="text-xs text-slate-500 leading-relaxed">
        Generate a clean image card for WhatsApp Status or team updates — hide all money figures
        with <strong>Milestone</strong> mode, or include splits and finances when you choose.
      </p>

      {/* Period */}
      <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setPeriod(opt.id)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
              period === opt.id
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Privacy Mode */}
      <div className="grid grid-cols-3 gap-1.5">
        {MODE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setMode(opt.id)}
            className={`rounded-xl border px-2 py-2 text-center transition-colors ${
              mode === opt.id
                ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <p className="text-xs font-bold leading-tight">{opt.label}</p>
            <p
              className={`text-[10px] leading-tight mt-0.5 ${
                mode === opt.id ? 'text-emerald-100' : 'text-slate-500'
              }`}
            >
              {opt.hint}
            </p>
          </button>
        ))}
      </div>

      {/* Toggles */}
      <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs text-slate-700">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showCompanyRole}
            onChange={(e) => setShowCompanyRole(e.target.checked)}
          />
          <span>Show name, role &amp; company (Magkk &middot; Eight&amp;Eight)</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={showBreakdown}
            onChange={(e) => setShowBreakdown(e.target.checked)}
          />
          <span>Show active days &amp; top service highlights</span>
        </label>
        {mode === 'full' && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeBalances}
              onChange={(e) => setIncludeBalances(e.target.checked)}
            />
            <span>Include closing Cash / Bank / Savings balances</span>
          </label>
        )}
      </div>

      {/* Optional Note */}
      <input
        type="text"
        maxLength={90}
        value={customNote}
        onChange={(e) => setCustomNote(e.target.value)}
        placeholder="Optional caption on card (e.g., Solid week at Eight&Eight!)"
        className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-900"
      />

      {/* Live PNG Preview */}
      <div className="rounded-2xl overflow-hidden bg-slate-900 shadow-md">
        <canvas ref={canvasRef} className="w-full h-auto block" />
      </div>

      <FeedbackBanner error={error} notice={notice} />

      {/* Share Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={busy || !payload}
          onClick={handleShare}
          className="rounded-xl bg-emerald-700 py-2.5 px-2 text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50"
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" />
          <span>Share</span>
        </button>
        <button
          type="button"
          disabled={busy || !payload}
          onClick={handleDownloadPng}
          className="rounded-xl border border-slate-300 bg-white py-2.5 px-2 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Save PNG</span>
        </button>
        <button
          type="button"
          disabled={!payload}
          onClick={handleCopyCaption}
          className="rounded-xl bg-slate-900 py-2.5 px-2 text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {copied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
          <span>{copied ? 'Copied' : 'Copy text'}</span>
        </button>
      </div>
    </section>
  );
}