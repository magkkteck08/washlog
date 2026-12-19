import { formatNaira } from '@/lib/money';
import { STAFF_PROFILE } from '@/lib/staff-profile';
import type { Allocation, CarWash } from '@/lib/types';

export type WashKind = 'car' | 'bike' | 'rug';
export type ExpenseRule = 'from_business' | 'before_split';

export interface ReportExpenseLine {
  id: string;
  label: string;
  amountKobo: number;
  source: 'ledger' | 'shop';
}

export interface WashKindSummary {
  count: number;
  revenueKobo: number;
}

export interface DailyOwnerReportSummary {
  dateKey: string;
  cars: WashKindSummary;
  bikes: WashKindSummary;
  rugs: WashKindSummary;
  totalWashes: number;
  grossRevenueKobo: number;
  businessGrossKobo: number;
  personalGrossKobo: number;
  colleagueGrossKobo: number;
  expenses: ReportExpenseLine[];
  totalExpensesKobo: number;
  netAfterExpensesKobo: number;
  expenseRule: ExpenseRule;
  finalBusinessKobo: number;
  finalPersonalKobo: number;
  finalColleagueKobo: number;
  grossBusinessPct: number;
  grossPersonalPct: number;
  grossColleaguePct: number;
  netBusinessPctOfNet: number;
  netBusinessPctOfGross: number;
  netPersonalPctOfGross: number;
  netColleaguePctOfGross: number;
  washRows: Array<{
    id: string;
    time: string;
    kind: WashKind;
    item: string;
    service: string;
    amountKobo: number;
    splitSummary: string;
  }>;
}

const SHOP_EXPENSE_KEYWORDS = [
  'petrol',
  'fuel',
  'diesel',
  'soap',
  'detergent',
  'shampoo',
  'foam',
  'polish',
  'wax',
  'brush',
  'sponge',
  'towel',
  'rag',
  'water',
  'power',
  'electricity',
  'nepa',
  'gen',
  'generator',
  'oil',
  'hose',
  'bucket',
  'repair',
  'maintenance',
  'supply',
  'supplies',
  'chemical',
  'air freshener',
  'tyre',
];

export function isLikelyShopExpense(description: string, category?: string): boolean {
  const hay = `${description} ${category ?? ''}`.toLowerCase();
  return SHOP_EXPENSE_KEYWORDS.some((kw) => hay.includes(kw));
}

export function classifyWashKind(cw: Pick<CarWash, 'vehicle' | 'serviceType'>): WashKind {
  const veh = (cw.vehicle || '').trim().toLowerCase();
  const svc = (cw.serviceType || '').trim().toLowerCase();

  if (
    /\bbike\b|\bmotorbike\b|\bmotorcycle\b|\bokada\b|\bscooter\b/.test(veh) ||
    /\bbike wash\b/.test(svc)
  ) {
    return 'bike';
  }
  if (
    /\brug\b|\bcarpet\b|\bmat\b/.test(veh) ||
    /\brug wash\b|\bcarpet wash\b/.test(svc)
  ) {
    return 'rug';
  }
  return 'car';
}

export function formatPct(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function formatReadableDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-NG', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function computeDailyOwnerReport(params: {
  dateKey: string;
  carWashes: CarWash[];
  allocations: Allocation[];
  expenses: ReportExpenseLine[];
  expenseRule: ExpenseRule;
}): DailyOwnerReportSummary {
  const { dateKey, carWashes, allocations, expenses, expenseRule } = params;

  const dayWashes = carWashes
    .filter((cw) => !cw.isDeleted && cw.effectiveDate === dateKey)
    .sort((a, b) => (a.effectiveTime || '').localeCompare(b.effectiveTime || ''));

  const allocsByWash = new Map<string, Allocation[]>();
  for (const al of allocations) {
    if (al.isDeleted) continue;
    const list = allocsByWash.get(al.carWashId) ?? [];
    list.push(al);
    allocsByWash.set(al.carWashId, list);
  }

  const cars: WashKindSummary = { count: 0, revenueKobo: 0 };
  const bikes: WashKindSummary = { count: 0, revenueKobo: 0 };
  const rugs: WashKindSummary = { count: 0, revenueKobo: 0 };

  let grossRevenueKobo = 0;
  let businessGrossKobo = 0;
  let personalGrossKobo = 0;
  let colleagueGrossKobo = 0;

  const washRows = dayWashes.map((cw) => {
    const kind = classifyWashKind(cw);
    if (kind === 'bike') {
      bikes.count += 1;
      bikes.revenueKobo += cw.totalAmountKobo;
    } else if (kind === 'rug') {
      rugs.count += 1;
      rugs.revenueKobo += cw.totalAmountKobo;
    } else {
      cars.count += 1;
      cars.revenueKobo += cw.totalAmountKobo;
    }

    grossRevenueKobo += cw.totalAmountKobo;

    const wAllocs = allocsByWash.get(cw.id) ?? [];
    let biz = 0;
    let per = 0;
    let col = 0;
    const splitParts: string[] = [];

    for (const al of wAllocs) {
      if (al.role === 'business') biz += al.amountKobo;
      else if (al.role === 'personal') per += al.amountKobo;
      else if (al.role === 'colleague') col += al.amountKobo;

      if (al.amountKobo > 0 || al.percentageSnapshot > 0) {
        const shortRole =
          al.role === 'business' ? 'Biz' : al.role === 'personal' ? 'Me' : 'Col';
        splitParts.push(`${shortRole} ${formatPct(al.percentageSnapshot)}`);
      }
    }

    businessGrossKobo += biz;
    personalGrossKobo += per;
    colleagueGrossKobo += col;

    return {
      id: cw.id,
      time: cw.effectiveTime || '',
      kind,
      item: cw.vehicleModel ? `${cw.vehicle} ${cw.vehicleModel}` : cw.vehicle,
      service: cw.serviceType,
      amountKobo: cw.totalAmountKobo,
      splitSummary: splitParts.join(' / '),
    };
  });

  const totalExpensesKobo = expenses.reduce((sum, e) => sum + e.amountKobo, 0);
  const netAfterExpensesKobo = grossRevenueKobo - totalExpensesKobo;

  const grossBusinessPct =
    grossRevenueKobo > 0 ? (businessGrossKobo / grossRevenueKobo) * 100 : 0;
  const grossPersonalPct =
    grossRevenueKobo > 0 ? (personalGrossKobo / grossRevenueKobo) * 100 : 0;
  const grossColleaguePct =
    grossRevenueKobo > 0 ? (colleagueGrossKobo / grossRevenueKobo) * 100 : 0;

  let finalBusinessKobo = 0;
  let finalPersonalKobo = 0;
  let finalColleagueKobo = 0;

  if (expenseRule === 'from_business') {
    finalBusinessKobo = businessGrossKobo - totalExpensesKobo;
    finalPersonalKobo = personalGrossKobo;
    finalColleagueKobo = colleagueGrossKobo;
  } else {
    const bizRatio = grossRevenueKobo > 0 ? businessGrossKobo / grossRevenueKobo : 0.6;
    const perRatio = grossRevenueKobo > 0 ? personalGrossKobo / grossRevenueKobo : 0.2;
    const colRatio = grossRevenueKobo > 0 ? colleagueGrossKobo / grossRevenueKobo : 0.2;

    if (netAfterExpensesKobo >= 0) {
      finalPersonalKobo = Math.round(netAfterExpensesKobo * perRatio);
      finalColleagueKobo = Math.round(netAfterExpensesKobo * colRatio);
      finalBusinessKobo = netAfterExpensesKobo - finalPersonalKobo - finalColleagueKobo;
    } else {
      finalBusinessKobo = netAfterExpensesKobo;
      finalPersonalKobo = 0;
      finalColleagueKobo = 0;
    }
    void bizRatio;
  }

  const netBusinessPctOfNet =
    netAfterExpensesKobo > 0 ? (finalBusinessKobo / netAfterExpensesKobo) * 100 : 0;
  const netBusinessPctOfGross =
    grossRevenueKobo > 0 ? (finalBusinessKobo / grossRevenueKobo) * 100 : 0;
  const netPersonalPctOfGross =
    grossRevenueKobo > 0 ? (finalPersonalKobo / grossRevenueKobo) * 100 : 0;
  const netColleaguePctOfGross =
    grossRevenueKobo > 0 ? (finalColleagueKobo / grossRevenueKobo) * 100 : 0;

  return {
    dateKey,
    cars,
    bikes,
    rugs,
    totalWashes: dayWashes.length,
    grossRevenueKobo,
    businessGrossKobo,
    personalGrossKobo,
    colleagueGrossKobo,
    expenses,
    totalExpensesKobo,
    netAfterExpensesKobo,
    expenseRule,
    finalBusinessKobo,
    finalPersonalKobo,
    finalColleagueKobo,
    grossBusinessPct,
    grossPersonalPct,
    grossColleaguePct,
    netBusinessPctOfNet,
    netBusinessPctOfGross,
    netPersonalPctOfGross,
    netColleaguePctOfGross,
    washRows,
  };
}

export function buildOwnerReportEmail(params: {
  summary: DailyOwnerReportSummary;
  includeItemizedList: boolean;
  includeWorkerBreakdown: boolean;
  note: string;
}): { subject: string; body: string } {
  const { summary, includeItemizedList, includeWorkerBreakdown, note } = params;
  const readableDate = formatReadableDate(summary.dateKey);
  const subject = `${STAFF_PROFILE.company} Daily Sales Report - ${summary.dateKey}`;

  const lines: string[] = [
    `Hello Boss,`,
    ``,
    `Here is the end-of-day sales report for ${STAFF_PROFILE.company} (${readableDate}):`,
    ``,
    `DAILY WORK SUMMARY`,
    `- Cars washed: ${summary.cars.count} (${formatNaira(summary.cars.revenueKobo)})`,
    `- Bikes washed: ${summary.bikes.count} (${formatNaira(summary.bikes.revenueKobo)})`,
  ];

  if (summary.rugs.count > 0) {
    lines.push(`- Rugs washed: ${summary.rugs.count} (${formatNaira(summary.rugs.revenueKobo)})`);
  }

  lines.push(`- Total jobs: ${summary.totalWashes}`);
  lines.push(`- Total amount collected (Gross): ${formatNaira(summary.grossRevenueKobo)}`);
  lines.push(``);

  if (summary.expenses.length > 0) {
    lines.push(`DAILY EXPENSES`);
    for (const exp of summary.expenses) {
      lines.push(`- ${exp.label}: ${formatNaira(exp.amountKobo)}`);
    }
    lines.push(`- Total expenses: ${formatNaira(summary.totalExpensesKobo)}`);
    lines.push(
      `- Balance after expenses: ${formatNaira(summary.netAfterExpensesKobo)}`,
    );
    lines.push(``);
  } else {
    lines.push(`DAILY EXPENSES`);
    lines.push(`- None recorded (${formatNaira(0)})`);
    lines.push(``);
  }

  const ruleLabel =
    summary.expenseRule === 'from_business'
      ? 'Expenses deducted from Business share'
      : 'Expenses deducted before percentage split';

  lines.push(`SPLIT & FINAL PERCENT (${ruleLabel})`);

  if (summary.expenseRule === 'from_business') {
    lines.push(
      `- Gross Business share (${formatPct(summary.grossBusinessPct)}): ${formatNaira(summary.businessGrossKobo)}`,
    );
    if (summary.totalExpensesKobo > 0) {
      lines.push(`- Less expenses: -${formatNaira(summary.totalExpensesKobo)}`);
    }
    lines.push(
      `- Net due to Owner/Business: ${formatNaira(summary.finalBusinessKobo)} (${formatPct(summary.netBusinessPctOfGross)} of gross${summary.totalExpensesKobo > 0 && summary.netAfterExpensesKobo > 0 ? `, ${formatPct(summary.netBusinessPctOfNet)} of net after expenses` : ''})`,
    );
  } else {
    lines.push(
      `- Owner/Business share: ${formatNaira(summary.finalBusinessKobo)} (${formatPct(summary.grossBusinessPct)} of net after expenses, ${formatPct(summary.netBusinessPctOfGross)} of gross)`,
    );
  }

  if (includeWorkerBreakdown) {
    const workerTotal = summary.finalPersonalKobo + summary.finalColleagueKobo;
    const workerPctOfGross =
      summary.grossRevenueKobo > 0 ? (workerTotal / summary.grossRevenueKobo) * 100 : 0;
    lines.push(
      `- Supervisor (${STAFF_PROFILE.name}): ${formatNaira(summary.finalPersonalKobo)} (${formatPct(summary.netPersonalPctOfGross)} of gross)`,
    );
    lines.push(
      `- Colleague: ${formatNaira(summary.finalColleagueKobo)} (${formatPct(summary.netColleaguePctOfGross)} of gross)`,
    );
    lines.push(
      `- Total staff share: ${formatNaira(workerTotal)} (${formatPct(workerPctOfGross)} of gross)`,
    );
  }

  if (includeItemizedList && summary.washRows.length > 0) {
    lines.push(``);
    lines.push(`ITEMIZED SALES (${summary.washRows.length})`);
    summary.washRows.forEach((row, idx) => {
      const kindTag = row.kind === 'bike' ? '[Bike]' : row.kind === 'rug' ? '[Rug]' : '[Car]';
      const timeTag = row.time ? `${row.time} ` : '';
      const splitTag = row.splitSummary ? ` | ${row.splitSummary}` : '';
      lines.push(
        `${idx + 1}. ${timeTag}${kindTag} ${row.item} - ${row.service}: ${formatNaira(row.amountKobo)}${splitTag}`,
      );
    });
  }

  const trimmedNote = note.trim();
  if (trimmedNote) {
    lines.push(``);
    lines.push(`Note: ${trimmedNote}`);
  }

  lines.push(``);
  lines.push(`Regards,`);
  lines.push(`${STAFF_PROFILE.name}`);
  lines.push(`${STAFF_PROFILE.role}, ${STAFF_PROFILE.company}`);

  return { subject, body: lines.join('\n') };
}

export function normalizeWhatsAppNumber(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('2340') && digits.length === 14) {
    digits = '234' + digits.slice(4);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = '234' + digits.slice(1);
  } else if (/^[789]\d{9}$/.test(digits)) {
    digits = '234' + digits;
  }
  return digits;
}

export function formatOwnerReportWhatsAppText(subject: string, body: string): string {
  return `*${subject}*\n\n${body}`;
}

export function buildOwnerWhatsAppUrl(rawNumber: string, text: string): string {
  const digits = normalizeWhatsAppNumber(rawNumber);
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
