import { formatNaira } from '@/lib/money';
import { STAFF_PROFILE } from '@/lib/staff-profile';
import type { CarWash } from '@/lib/types';

export type SharePeriod = 'today' | 'week' | 'month' | 'all';
export type ShareMode = 'milestone' | 'team' | 'full';

export interface ShareSummaryMetrics {
  carsWashedCount: number;
  totalCustomerRevenueKobo: number;
  totalPersonalEarningsKobo: number;
  carWashPersonalEarningsKobo: number;
  colleagueEarningsKobo: number;
  businessEarningsKobo: number;
  totalExpensesKobo: number;
  netSavingsKobo: number;
  cashBalanceKobo: number;
  bankBalanceKobo: number;
  savingsBalanceKobo: number;
}

export interface ShareCardPayload {
  period: SharePeriod;
  periodTitle: string;
  dateRangeLabel: string;
  generatedDate: string;
  mode: ShareMode;
  showCompanyRole: boolean;
  showBreakdown: boolean;
  includeBalances: boolean;
  customNote: string;
  summary: ShareSummaryMetrics;
  activeDays: number;
  topService: string | null;
  topItem: string | null;
  milestoneBadge: string;
}

export function computeWashHighlights(carWashes: CarWash[]): {
  activeDays: number;
  topService: string | null;
  topItem: string | null;
} {
  const dates = new Set<string>();
  const serviceCounts = new Map<string, number>();
  const itemCounts = new Map<string, number>();

  for (const cw of carWashes) {
    if (cw.isDeleted) continue;
    if (cw.effectiveDate) dates.add(cw.effectiveDate);

    const svc = cw.serviceType?.trim();
    if (svc) serviceCounts.set(svc, (serviceCounts.get(svc) ?? 0) + 1);

    const item = cw.vehicle?.trim();
    if (item) itemCounts.set(item, (itemCounts.get(item) ?? 0) + 1);
  }

  const pickTop = (map: Map<string, number>): string | null => {
    let bestKey: string | null = null;
    let bestVal = 0;
    for (const [k, v] of map.entries()) {
      if (v > bestVal || (v === bestVal && bestKey !== null && k.localeCompare(bestKey) < 0)) {
        bestKey = k;
        bestVal = v;
      }
    }
    return bestKey;
  };

  return {
    activeDays: dates.size,
    topService: pickTop(serviceCounts),
    topItem: pickTop(itemCounts),
  };
}

export function getMilestoneBadge(washCount: number, period: SharePeriod): string {
  if (washCount <= 0) return 'Ready for the Next Job';
  if (washCount >= 200) return '200+ Washes Milestone';
  if (washCount >= 100) return '100+ Washes Club';
  if (washCount >= 50) return '50+ Washes Milestone';
  if (washCount >= 25) return '25+ Washes Milestone';
  if (washCount >= 10) return '10+ Washes Milestone';
  if (washCount >= 5) return period === 'today' ? 'Strong Daily Output' : '5+ Washes Milestone';
  return period === 'today' ? 'Job Logged' : 'Momentum Building';
}

export function buildShareCaption(payload: ShareCardPayload): string {
  const lines: string[] = [];
  const washWord = payload.summary.carsWashedCount === 1 ? 'wash' : 'washes';

  if (payload.mode === 'milestone') {
    lines.push(`WashLog Milestone \u2013 ${payload.periodTitle} (${payload.dateRangeLabel})`);
  } else if (payload.mode === 'team') {
    lines.push(`WashLog Team Roundup \u2013 ${payload.periodTitle} (${payload.dateRangeLabel})`);
  } else {
    lines.push(`WashLog Roundup \u2013 ${payload.periodTitle} (${payload.dateRangeLabel})`);
  }

  if (payload.showCompanyRole) {
    lines.push(`${STAFF_PROFILE.name} \u00B7 ${STAFF_PROFILE.role} at ${STAFF_PROFILE.company}`);
  }

  lines.push('');
  lines.push(`Completed: ${payload.summary.carsWashedCount} ${washWord}`);
  if (payload.mode === 'milestone') {
    lines.push(`Badge: ${payload.milestoneBadge}`);
  }

  if (payload.showBreakdown) {
    lines.push(`Active days: ${payload.activeDays}`);
    if (payload.topService) lines.push(`Top service: ${payload.topService}`);
    if (payload.topItem) lines.push(`Most logged: ${payload.topItem}`);
  }

  if (payload.mode === 'team') {
    lines.push('');
    lines.push(`Total revenue: ${formatNaira(payload.summary.totalCustomerRevenueKobo)}`);
    lines.push(`Business share: ${formatNaira(payload.summary.businessEarningsKobo)}`);
    lines.push(`Personal share: ${formatNaira(payload.summary.carWashPersonalEarningsKobo)}`);
    lines.push(`Colleague share: ${formatNaira(payload.summary.colleagueEarningsKobo)}`);
  } else if (payload.mode === 'full') {
    lines.push('');
    lines.push(`Total revenue: ${formatNaira(payload.summary.totalCustomerRevenueKobo)}`);
    lines.push(`Personal earnings: ${formatNaira(payload.summary.totalPersonalEarningsKobo)}`);
    lines.push(`Expenses: ${formatNaira(payload.summary.totalExpensesKobo)}`);
    lines.push(`Net saved: ${formatNaira(payload.summary.netSavingsKobo)}`);
    if (payload.includeBalances) {
      lines.push(
        `Balances \u2013 Cash: ${formatNaira(payload.summary.cashBalanceKobo)} | Bank: ${formatNaira(payload.summary.bankBalanceKobo)} | Savings: ${formatNaira(payload.summary.savingsBalanceKobo)}`,
      );
    }
  }

  const note = payload.customNote.trim();
  if (note) {
    lines.push('');
    lines.push(`"${note}"`);
  }

  return lines.join('\n');
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(trimmed + '...').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.trimEnd() + '...';
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }

  if (current) lines.push(current);
  if (lines.length > maxLines) lines.length = maxLines;
  const consumed = lines.join(' ').split(/\s+/).length;
  if (words.length > consumed && lines.length > 0) {
    lines[lines.length - 1] = fitText(ctx, lines[lines.length - 1] + '...', maxWidth);
  }
  return lines;
}

function drawStatBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  accentFill = 'rgba(255,255,255,0.08)',
  accentBorder = 'rgba(255,255,255,0.14)',
  valueColor = '#ffffff',
): void {
  roundRectPath(ctx, x, y, w, h, 26);
  ctx.fillStyle = accentFill;
  ctx.fill();
  ctx.strokeStyle = accentBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font = '600 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = 'rgba(209,250,229,0.78)';
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, label, w - 48), x + 28, y + 52);

  ctx.font = '800 44px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = valueColor;
  ctx.fillText(fitText(ctx, value, w - 48), x + 28, y + h - 36);
}

export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  payload: ShareCardPayload,
): void {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontSans = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // Background emerald-to-slate gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#064e3b');
  bg.addColorStop(0.45, '#065f46');
  bg.addColorStop(1, '#0f172a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft ambient glows
  const g1 = ctx.createRadialGradient(900, 180, 40, 900, 180, 480);
  g1.addColorStop(0, 'rgba(52,211,153,0.22)');
  g1.addColorStop(1, 'rgba(52,211,153,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(140, 1180, 40, 140, 1180, 520);
  g2.addColorStop(0, 'rgba(14,165,233,0.16)');
  g2.addColorStop(1, 'rgba(14,165,233,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // Outer subtle frame
  roundRectPath(ctx, 42, 42, W - 84, H - 84, 44);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header: W logo + WashLog + Period badge
  roundRectPath(ctx, 88, 92, 74, 74, 22);
  ctx.fillStyle = '#10b981';
  ctx.fill();
  ctx.font = `900 44px ${fontSans}`;
  ctx.fillStyle = '#022c22';
  ctx.textAlign = 'center';
  ctx.fillText('W', 125, 145);

  ctx.textAlign = 'left';
  ctx.font = `800 38px ${fontSans}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('WashLog', 184, 128);

  const subtitle =
    payload.mode === 'milestone'
      ? 'MILESTONE CARD'
      : payload.mode === 'team'
        ? 'TEAM ROUNDUP'
        : 'PERIOD ROUNDUP';
  ctx.font = `700 20px ${fontSans}`;
  ctx.fillStyle = 'rgba(167,243,208,0.88)';
  ctx.fillText(subtitle, 184, 160);

  // Right-aligned period pill
  const periodText = payload.periodTitle.toUpperCase();
  ctx.font = `700 22px ${fontSans}`;
  const pillW = Math.min(340, ctx.measureText(periodText).width + 48);
  roundRectPath(ctx, W - 88 - pillW, 96, pillW, 56, 28);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ecfdf5';
  ctx.fillText(fitText(ctx, periodText, pillW - 24), W - 88 - pillW / 2, 132);

  ctx.textAlign = 'right';
  ctx.font = `500 22px ${fontSans}`;
  ctx.fillStyle = 'rgba(209,250,229,0.72)';
  ctx.fillText(fitText(ctx, payload.dateRangeLabel, 420), W - 88, 182);

  // Profile bar
  let cursorY = 236;
  if (payload.showCompanyRole) {
    roundRectPath(ctx, 88, cursorY, W - 176, 98, 28);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = `800 34px ${fontSans}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fitText(ctx, STAFF_PROFILE.name, 560), 122, cursorY + 46);

    ctx.font = `500 24px ${fontSans}`;
    ctx.fillStyle = 'rgba(209,250,229,0.85)';
    ctx.fillText(fitText(ctx, STAFF_PROFILE.company, 560), 122, cursorY + 80);

    ctx.font = `700 22px ${fontSans}`;
    const roleW = Math.min(240, ctx.measureText(STAFF_PROFILE.role).width + 44);
    roundRectPath(ctx, W - 122 - roleW, cursorY + 25, roleW, 48, 24);
    ctx.fillStyle = 'rgba(16,185,129,0.28)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#d1fae5';
    ctx.fillText(STAFF_PROFILE.role, W - 122 - roleW / 2, cursorY + 57);

    cursorY += 132;
  }

  const washWord = payload.summary.carsWashedCount === 1 ? 'WASH COMPLETED' : 'WASHES COMPLETED';

  if (payload.mode === 'milestone') {
    // Hero milestone panel (strictly ZERO currency values)
    const heroH = 380;
    roundRectPath(ctx, 88, cursorY, W - 176, heroH, 38);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,231,183,0.34)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = `900 184px ${fontSans}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(payload.summary.carsWashedCount), W / 2, cursorY + 206);

    ctx.font = `800 32px ${fontSans}`;
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText(washWord, W / 2, cursorY + 266);

    ctx.font = `700 26px ${fontSans}`;
    const badgeLabel = payload.milestoneBadge;
    const badgeW = Math.min(W - 260, ctx.measureText(badgeLabel).width + 72);
    roundRectPath(ctx, W / 2 - badgeW / 2, cursorY + 294, badgeW, 56, 28);
    ctx.fillStyle = '#10b981';
    ctx.fill();
    ctx.fillStyle = '#022c22';
    ctx.fillText(fitText(ctx, badgeLabel, badgeW - 36), W / 2, cursorY + 331);

    cursorY += heroH + 34;

    if (payload.showBreakdown) {
      const gap = 24;
      const colW = (W - 176 - gap) / 2;
      drawStatBox(
        ctx,
        88,
        cursorY,
        colW,
        156,
        'ACTIVE DAYS',
        `${payload.activeDays} ${payload.activeDays === 1 ? 'day' : 'days'}`,
      );
      drawStatBox(
        ctx,
        88 + colW + gap,
        cursorY,
        colW,
        156,
        'TOP SERVICE',
        payload.topService ?? 'Mixed',
      );
      cursorY += 180;

      if (payload.topItem) {
        drawStatBox(ctx, 88, cursorY, W - 176, 134, 'MOST LOGGED', payload.topItem);
        cursorY += 158;
      }
    }
  } else if (payload.mode === 'team') {
    // Team roundup: washes + revenue + 3-way split (no personal expenses/savings)
    roundRectPath(ctx, 88, cursorY, W - 176, 224, 34);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,231,183,0.32)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = `700 24px ${fontSans}`;
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('TOTAL CUSTOMER REVENUE', 128, cursorY + 62);
    ctx.font = `900 78px ${fontSans}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fitText(ctx, formatNaira(payload.summary.totalCustomerRevenueKobo), 580), 128, cursorY + 150);

    ctx.textAlign = 'right';
    ctx.font = `900 72px ${fontSans}`;
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText(String(payload.summary.carsWashedCount), W - 128, cursorY + 118);
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillStyle = 'rgba(209,250,229,0.85)';
    ctx.fillText(payload.summary.carsWashedCount === 1 ? 'WASH' : 'WASHES', W - 128, cursorY + 152);

    cursorY += 252;

    const gap = 22;
    const thirdW = (W - 176 - gap * 2) / 3;
    drawStatBox(
      ctx,
      88,
      cursorY,
      thirdW,
      158,
      'BUSINESS',
      formatNaira(payload.summary.businessEarningsKobo),
    );
    drawStatBox(
      ctx,
      88 + thirdW + gap,
      cursorY,
      thirdW,
      158,
      'PERSONAL',
      formatNaira(payload.summary.carWashPersonalEarningsKobo),
      'rgba(16,185,129,0.2)',
      'rgba(110,231,183,0.4)',
      '#ecfdf5',
    );
    drawStatBox(
      ctx,
      88 + (thirdW + gap) * 2,
      cursorY,
      thirdW,
      158,
      'COLLEAGUE',
      formatNaira(payload.summary.colleagueEarningsKobo),
    );
    cursorY += 186;

    if (payload.showBreakdown) {
      const colW = (W - 176 - 24) / 2;
      drawStatBox(
        ctx,
        88,
        cursorY,
        colW,
        142,
        'ACTIVE DAYS',
        `${payload.activeDays} ${payload.activeDays === 1 ? 'day' : 'days'}`,
      );
      drawStatBox(
        ctx,
        88 + colW + 24,
        cursorY,
        colW,
        142,
        'TOP SERVICE',
        payload.topService ?? 'Mixed',
      );
      cursorY += 166;
    }
  } else {
    // Full financial roundup
    roundRectPath(ctx, 88, cursorY, W - 176, 198, 34);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,231,183,0.32)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('PERSONAL EARNINGS', 128, cursorY + 56);
    ctx.font = `900 72px ${fontSans}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fitText(ctx, formatNaira(payload.summary.totalPersonalEarningsKobo), 580), 128, cursorY + 138);

    ctx.textAlign = 'right';
    ctx.font = `900 66px ${fontSans}`;
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText(String(payload.summary.carsWashedCount), W - 128, cursorY + 108);
    ctx.font = `700 20px ${fontSans}`;
    ctx.fillStyle = 'rgba(209,250,229,0.85)';
    ctx.fillText(payload.summary.carsWashedCount === 1 ? 'WASH' : 'WASHES', W - 128, cursorY + 138);

    cursorY += 224;

    const gap = 22;
    const halfW = (W - 176 - gap) / 2;
    drawStatBox(
      ctx,
      88,
      cursorY,
      halfW,
      146,
      'CUSTOMER REVENUE',
      formatNaira(payload.summary.totalCustomerRevenueKobo),
    );
    drawStatBox(
      ctx,
      88 + halfW + gap,
      cursorY,
      halfW,
      146,
      'NET SAVED',
      formatNaira(payload.summary.netSavingsKobo),
      'rgba(14,165,233,0.18)',
      'rgba(125,211,252,0.38)',
      '#e0f2fe',
    );
    cursorY += 168;

    drawStatBox(
      ctx,
      88,
      cursorY,
      halfW,
      146,
      'EXPENSES',
      formatNaira(payload.summary.totalExpensesKobo),
      'rgba(244,63,94,0.14)',
      'rgba(253,164,175,0.3)',
      '#ffe4e6',
    );
    drawStatBox(
      ctx,
      88 + halfW + gap,
      cursorY,
      halfW,
      146,
      'ACTIVE DAYS',
      payload.showBreakdown ? `${payload.activeDays} ${payload.activeDays === 1 ? 'day' : 'days'}` : 'Tracked',
    );
    cursorY += 170;

    if (payload.includeBalances) {
      const thirdW = (W - 176 - gap * 2) / 3;
      drawStatBox(
        ctx,
        88,
        cursorY,
        thirdW,
        126,
        'CASH',
        formatNaira(payload.summary.cashBalanceKobo),
      );
      drawStatBox(
        ctx,
        88 + thirdW + gap,
        cursorY,
        thirdW,
        126,
        'BANK',
        formatNaira(payload.summary.bankBalanceKobo),
      );
      drawStatBox(
        ctx,
        88 + (thirdW + gap) * 2,
        cursorY,
        thirdW,
        126,
        'SAVINGS',
        formatNaira(payload.summary.savingsBalanceKobo),
      );
      cursorY += 150;
    }
  }

  // Optional custom note callout
  const note = payload.customNote.trim();
  if (note) {
    ctx.font = `500 28px ${fontSans}`;
    const wrapped = wrapLines(ctx, `"${note}"`, W - 252, 2);
    const boxH = 54 + wrapped.length * 40;
    const noteY = Math.min(cursorY + 8, H - 152 - boxH);

    roundRectPath(ctx, 88, noteY, W - 176, boxH, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    wrapped.forEach((line, idx) => {
      ctx.fillText(line, W / 2, noteY + 48 + idx * 40);
    });
  }

  // Footer
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, H - 122);
  ctx.lineTo(W - 88, H - 122);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = `600 22px ${fontSans}`;
  ctx.fillStyle = 'rgba(209,250,229,0.72)';
  ctx.fillText('Tracked with WashLog \u00B7 Offline-First Ledger', 88, H - 76);

  ctx.textAlign = 'right';
  ctx.fillText(payload.generatedDate, W - 88, H - 76);
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not generate PNG image.'));
    }, 'image/png');
  });
}