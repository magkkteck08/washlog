'use client';

import { CheckCircle2 } from 'lucide-react';

export function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/85 border border-slate-900/5 py-2 px-1.5 min-w-0">
      <p className="text-[10px] text-slate-500 truncate">{label}</p>
      <p className="text-[11px] font-bold text-slate-900 tabular-nums truncate">{value}</p>
    </div>
  );
}

export function EmptyCard({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500">
      {text}
    </div>
  );
}

export function FeedbackBanner({
  error,
  notice,
}: {
  error: string | null;
  notice: string | null;
}) {
  if (error) {
    return (
      <p className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-800">
        {error}
      </p>
    );
  }
  if (notice) {
    return (
      <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800 flex items-center gap-1.5">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        {notice}
      </p>
    );
  }
  return null;
}