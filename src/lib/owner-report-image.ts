import { formatNaira } from '@/lib/money';
import {
  formatPct,
  formatReadableDate,
  type DailyOwnerReportSummary,
} from '@/lib/owner-report';
import { STAFF_PROFILE } from '@/lib/staff-profile';

export interface OwnerReportImageParams {
  summary: DailyOwnerReportSummary;
  includeWorkSummary?: boolean;
  includeItemizedList: boolean;
  includeWorkerBreakdown: boolean;
  note: string;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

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
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}...`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines - 1) {
          current = fitText(ctx, word, maxWidth);
          break;
        }
        current = ctx.measureText(word).width <= maxWidth ? word : fitText(ctx, word, maxWidth);
      } else {
        lines.push(fitText(ctx, word, maxWidth));
        if (lines.length === maxLines) return lines;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawKeyValueRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
  options?: {
    bold?: boolean;
    size?: number;
    labelColor?: string;
    valueColor?: string;
  },
): void {
  const size = options?.size ?? 23;
  const weight = options?.bold ? '700' : '500';
  ctx.font = `${weight} ${size}px ${FONT}`;
  const valText = value;
  const valWidth = ctx.measureText(valText).width;
  const maxLabelW = Math.max(120, w - valWidth - 24);

  ctx.textAlign = 'left';
  ctx.fillStyle = options?.labelColor ?? '#334155';
  ctx.fillText(fitText(ctx, label, maxLabelW), x, y);

  ctx.textAlign = 'right';
  ctx.font = `${options?.bold ? '800' : '700'} ${size}px ${FONT}`;
  ctx.fillStyle = options?.valueColor ?? '#0f172a';
  ctx.fillText(valText, x + w, y);
}

function drawSectionLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  rightText?: string,
  w = 0,
): void {
  ctx.textAlign = 'left';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillStyle = '#065f46';
  ctx.fillText(text, x, y);

  if (rightText && w > 0) {
    ctx.textAlign = 'right';
    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = '#475569';
    ctx.fillText(rightText, x + w, y);
  }
}

export function getOwnerReportImageFilename(dateKey: string): string {
  return `eightandeight-daily-report-${dateKey}.png`;
}

export function renderOwnerReportToCanvas(
  canvas: HTMLCanvasElement,
  params: OwnerReportImageParams,
): void {
  const { summary, includeItemizedList, includeWorkerBreakdown, note } = params;
  const showWorkSummary = params.includeWorkSummary !== false;

  const W = 1080;
  const SHEET_X = 32;
  const SHEET_Y = 32;
  const SHEET_W = W - SHEET_X * 2;
  const IN = 48;
  const INNER_X = SHEET_X + IN;
  const INNER_W = SHEET_W - IN * 2;

  const HEADER_H = 224;
  const hasRugs = summary.rugs.count > 0;
  const hasExpenses = summary.expenses.length > 0;
  const hasLessExpLine =
    summary.expenseRule === 'from_business' && summary.totalExpensesKobo > 0;
  const hasItemized = includeItemizedList && summary.washRows.length > 0;

  // Pre-measure note lines using a scratch context
  const measureCtx = canvas.getContext('2d');
  let noteLines: string[] = [];
  const trimmedNote = note.trim();
  if (measureCtx && trimmedNote) {
    measureCtx.font = `500 22px ${FONT}`;
    noteLines = wrapLines(measureCtx, `Note: ${trimmedNote}`, INNER_W - 48, 4);
  }

  // Pass 1: exact dynamic height so zero items ever clip
  const expCardH = hasExpenses
    ? 40 + summary.expenses.length * 40 + 18 + 38 + 40
    : 74;

  const splitCardH =
    24 +
    42 +
    (hasLessExpLine ? 40 : 0) +
    16 +
    98 +
    (includeWorkerBreakdown ? 22 + 40 + 40 + 44 : 0) +
    24;

  const ITEM_ROW_H = 92;
  const itemizedCardH = hasItemized ? 24 + summary.washRows.length * ITEM_ROW_H : 0;
  const noteBoxH = noteLines.length > 0 ? 44 + noteLines.length * 34 : 0;
  const FOOTER_H = 86;

  let calcH = SHEET_Y + HEADER_H + 34;
  calcH += showWorkSummary ? 30 + 136 + 18 + 94 + 34 : 30 + 94 + 34; // Work summary
  calcH += 30 + expCardH + 34; // Expenses
  calcH += 30 + 26 + splitCardH + 34; // Split & Final
  if (hasItemized) calcH += 30 + itemizedCardH + 30;
  if (noteBoxH > 0) calcH += noteBoxH + 28;
  calcH += FOOTER_H + SHEET_Y;

  const H = calcH;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Outer slate canvas background
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, W, H);

  // White report sheet clipped to rounded corners
  const sheetH = H - SHEET_Y * 2;
  ctx.save();
  roundRectPath(ctx, SHEET_X, SHEET_Y, SHEET_W, sheetH, 32);
  ctx.clip();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(SHEET_X, SHEET_Y, SHEET_W, sheetH);

  // Header gradient banner
  const hdr = ctx.createLinearGradient(SHEET_X, SHEET_Y, SHEET_X + SHEET_W, SHEET_Y + HEADER_H);
  hdr.addColorStop(0, '#064e3b');
  hdr.addColorStop(0.55, '#065f46');
  hdr.addColorStop(1, '#0f172a');
  ctx.fillStyle = hdr;
  ctx.fillRect(SHEET_X, SHEET_Y, SHEET_W, HEADER_H);

  // Subtle decorative glow in header
  const glow = ctx.createRadialGradient(
    SHEET_X + SHEET_W - 100,
    SHEET_Y + 40,
    20,
    SHEET_X + SHEET_W - 100,
    SHEET_Y + 40,
    360,
  );
  glow.addColorStop(0, 'rgba(52,211,153,0.22)');
  glow.addColorStop(1, 'rgba(52,211,153,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(SHEET_X, SHEET_Y, SHEET_W, HEADER_H);

  // Logo badge
  roundRectPath(ctx, INNER_X, SHEET_Y + 46, 68, 68, 18);
  ctx.fillStyle = '#10b981';
  ctx.fill();
  ctx.font = `900 40px ${FONT}`;
  ctx.fillStyle = '#022c22';
  ctx.textAlign = 'center';
  ctx.fillText('W', INNER_X + 34, SHEET_Y + 94);

  // Company + title
  ctx.textAlign = 'left';
  ctx.font = `800 36px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(fitText(ctx, STAFF_PROFILE.company, 490), INNER_X + 86, SHEET_Y + 78);

  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = '#a7f3d0';
  ctx.fillText('DAILY SALES REPORT', INNER_X + 86, SHEET_Y + 108);

  // Date pill on right
  const readableDate = formatReadableDate(summary.dateKey);
  ctx.font = `700 20px ${FONT}`;
  const pillW = Math.min(340, ctx.measureText(readableDate).width + 44);
  roundRectPath(ctx, INNER_X + INNER_W - pillW, SHEET_Y + 48, pillW, 48, 24);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ecfdf5';
  ctx.fillText(
    fitText(ctx, readableDate, pillW - 24),
    INNER_X + INNER_W - pillW / 2,
    SHEET_Y + 79,
  );

  ctx.textAlign = 'right';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillStyle = 'rgba(209,250,229,0.78)';
  ctx.fillText(summary.dateKey, INNER_X + INNER_W, SHEET_Y + 122);

  // Header bottom strip: prepared by
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(INNER_X, SHEET_Y + 150);
  ctx.lineTo(INNER_X + INNER_W, SHEET_Y + 150);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = '#d1fae5';
  ctx.fillText(
    fitText(ctx, `Prepared by: ${STAFF_PROFILE.name}`, 560),
    INNER_X,
    SHEET_Y + 190,
  );

  ctx.font = `700 18px ${FONT}`;
  const roleW = Math.min(260, ctx.measureText(STAFF_PROFILE.role).width + 38);
  roundRectPath(ctx, INNER_X + INNER_W - roleW, SHEET_Y + 165, roleW, 38, 19);
  ctx.fillStyle = 'rgba(16,185,129,0.28)';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ecfdf5';
  ctx.fillText(STAFF_PROFILE.role, INNER_X + INNER_W - roleW / 2, SHEET_Y + 190);

  let y = SHEET_Y + HEADER_H + 34;

  // --- SECTION 1: DAILY WORK SUMMARY ---
  drawSectionLabel(
    ctx,
    INNER_X,
    y + 18,
    'DAILY WORK SUMMARY',
    showWorkSummary ? `${summary.totalWashes} ${summary.totalWashes === 1 ? 'total job' : 'total jobs'}` : undefined,
    INNER_W,
  );
  y += 30;

  if (showWorkSummary) {
    const cards = [
      { title: 'CARS WASHED', count: summary.cars.count, rev: summary.cars.revenueKobo },
      { title: 'BIKES WASHED', count: summary.bikes.count, rev: summary.bikes.revenueKobo },
      ...(hasRugs
        ? [{ title: 'RUGS WASHED', count: summary.rugs.count, rev: summary.rugs.revenueKobo }]
        : []),
    ];
    const cardGap = 18;
    const cardW = (INNER_W - cardGap * (cards.length - 1)) / cards.length;
    cards.forEach((c, idx) => {
      const cx = INNER_X + idx * (cardW + cardGap);
      roundRectPath(ctx, cx, y, cardW, 136, 20);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.font = `700 16px ${FONT}`;
      ctx.fillStyle = '#64748b';
      ctx.fillText(c.title, cx + 22, y + 36);

      ctx.font = `900 46px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(String(c.count), cx + 22, y + 88);

      ctx.font = `700 22px ${FONT}`;
      ctx.fillStyle = '#047857';
      ctx.fillText(fitText(ctx, formatNaira(c.rev), cardW - 44), cx + 22, y + 120);
    });
    y += 136 + 18;
  }

  // Total customer payments received highlight bar
  roundRectPath(ctx, INNER_X, y, INNER_W, 94, 20);
  ctx.fillStyle = '#ecfdf5';
  ctx.fill();
  ctx.strokeStyle = '#a7f3d0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillStyle = '#065f46';
  ctx.fillText('TOTAL CUSTOMER PAYMENTS RECEIVED', INNER_X + 26, y + 36);

  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = '#047857';
  ctx.fillText(
    `Business ${formatPct(summary.grossBusinessPct)} \u00B7 Supervisor ${formatPct(summary.grossPersonalPct)} \u00B7 Colleague ${formatPct(summary.grossColleaguePct)}`,
    INNER_X + 26,
    y + 70,
  );

  ctx.textAlign = 'right';
  ctx.font = `900 42px ${FONT}`;
  ctx.fillStyle = '#022c22';
  ctx.fillText(formatNaira(summary.grossRevenueKobo), INNER_X + INNER_W - 26, y + 63);
  y += 94 + 34;

  // --- SECTION 2: DAILY EXPENSES ---
  drawSectionLabel(
    ctx,
    INNER_X,
    y + 18,
    'DAILY EXPENSES',
    summary.totalExpensesKobo > 0
      ? `-${formatNaira(summary.totalExpensesKobo)}`
      : formatNaira(0),
    INNER_W,
  );
  y += 30;

  roundRectPath(ctx, INNER_X, y, INNER_W, expCardH, 20);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (!hasExpenses) {
    drawKeyValueRow(
      ctx,
      INNER_X + 24,
      y + 45,
      INNER_W - 48,
      'None recorded',
      formatNaira(0),
      { size: 22, labelColor: '#475569', valueColor: '#0f172a' },
    );
  } else {
    let ey = y + 38;
    for (const exp of summary.expenses) {
      drawKeyValueRow(
        ctx,
        INNER_X + 24,
        ey,
        INNER_W - 48,
        exp.label || 'Expense',
        formatNaira(exp.amountKobo),
        { size: 21, labelColor: '#334155', valueColor: '#be123c' },
      );
      ey += 40;
    }
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(INNER_X + 24, ey - 10);
    ctx.lineTo(INNER_X + INNER_W - 24, ey - 10);
    ctx.stroke();

    ey += 24;
    drawKeyValueRow(
      ctx,
      INNER_X + 24,
      ey,
      INNER_W - 48,
      'Total expenses',
      `-${formatNaira(summary.totalExpensesKobo)}`,
      { bold: true, size: 21, labelColor: '#0f172a', valueColor: '#be123c' },
    );
    ey += 38;
    drawKeyValueRow(
      ctx,
      INNER_X + 24,
      ey,
      INNER_W - 48,
      'Balance after expenses',
      formatNaira(summary.netAfterExpensesKobo),
      { bold: true, size: 22, labelColor: '#0f172a', valueColor: '#065f46' },
    );
  }
  y += expCardH + 34;

  // --- SECTION 3: SPLIT & FINAL PERCENT ---
  drawSectionLabel(ctx, INNER_X, y + 18, 'SPLIT & FINAL PERCENT');
  y += 30;

  const ruleSubtitle =
    summary.expenseRule === 'from_business'
      ? 'Expenses deducted from Business share'
      : 'Expenses deducted before percentage split';
  ctx.textAlign = 'left';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(ruleSubtitle, INNER_X, y + 14);
  y += 26;

  roundRectPath(ctx, INNER_X, y, INNER_W, splitCardH, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let sy = y + 52;
  drawKeyValueRow(
    ctx,
    INNER_X + 26,
    sy,
    INNER_W - 52,
    `Business share before expenses (${formatPct(summary.grossBusinessPct)})`,
    formatNaira(summary.businessGrossKobo),
    { size: 22, labelColor: '#334155', valueColor: '#0f172a' },
  );
  sy += 42;

  if (hasLessExpLine) {
    drawKeyValueRow(
      ctx,
      INNER_X + 26,
      sy,
      INNER_W - 52,
      'Less expenses',
      `-${formatNaira(summary.totalExpensesKobo)}`,
      { size: 22, labelColor: '#be123c', valueColor: '#be123c' },
    );
    sy += 40;
  }

  // Final Owner/Business Callout Box
  const boxY = sy - 10;
  roundRectPath(ctx, INNER_X + 20, boxY, INNER_W - 40, 98, 18);
  const calloutBg = ctx.createLinearGradient(
    INNER_X + 20,
    boxY,
    INNER_X + INNER_W - 20,
    boxY + 98,
  );
  calloutBg.addColorStop(0, '#064e3b');
  calloutBg.addColorStop(1, '#0f172a');
  ctx.fillStyle = calloutBg;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = '#ecfdf5';
  ctx.fillText('Final amount due to Owner/Business', INNER_X + 44, boxY + 42);

  const ownerPctSub =
    summary.expenseRule === 'from_business'
      ? `${formatPct(summary.netBusinessPctOfGross)} of gross${summary.totalExpensesKobo > 0 && summary.netAfterExpensesKobo > 0 ? ` \u00B7 ${formatPct(summary.netBusinessPctOfNet)} of net after expenses` : ''}`
      : `${formatPct(summary.grossBusinessPct)} of net after expenses \u00B7 ${formatPct(summary.netBusinessPctOfGross)} of gross`;
  ctx.font = `500 17px ${FONT}`;
  ctx.fillStyle = '#a7f3d0';
  ctx.fillText(ownerPctSub, INNER_X + 44, boxY + 72);

  ctx.textAlign = 'right';
  ctx.font = `900 38px ${FONT}`;
  ctx.fillStyle = '#6ee7b7';
  ctx.fillText(formatNaira(summary.finalBusinessKobo), INNER_X + INNER_W - 44, boxY + 62);

  sy = boxY + 98;

  if (includeWorkerBreakdown) {
    const workerTotal = summary.finalPersonalKobo + summary.finalColleagueKobo;
    const workerPct =
      summary.grossRevenueKobo > 0 ? (workerTotal / summary.grossRevenueKobo) * 100 : 0;

    sy += 44;
    drawKeyValueRow(
      ctx,
      INNER_X + 26,
      sy,
      INNER_W - 52,
      `Supervisor earnings (${STAFF_PROFILE.name}) \u00B7 ${formatPct(summary.netPersonalPctOfGross)}`,
      formatNaira(summary.finalPersonalKobo),
      { size: 21, labelColor: '#334155', valueColor: '#0f172a' },
    );
    sy += 40;
    drawKeyValueRow(
      ctx,
      INNER_X + 26,
      sy,
      INNER_W - 52,
      `Colleague earnings \u00B7 ${formatPct(summary.netColleaguePctOfGross)}`,
      formatNaira(summary.finalColleagueKobo),
      { size: 21, labelColor: '#334155', valueColor: '#0f172a' },
    );
    sy += 18;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(INNER_X + 26, sy);
    ctx.lineTo(INNER_X + INNER_W - 26, sy);
    ctx.stroke();

    sy += 30;
    drawKeyValueRow(
      ctx,
      INNER_X + 26,
      sy,
      INNER_W - 52,
      `Total staff earnings \u00B7 ${formatPct(workerPct)} of gross`,
      formatNaira(workerTotal),
      { bold: true, size: 22, labelColor: '#0f172a', valueColor: '#047857' },
    );
  }
  y += splitCardH + 34;

  // --- SECTION 4: ITEMIZED SALES ---
  if (hasItemized) {
    drawSectionLabel(
      ctx,
      INNER_X,
      y + 18,
      `ITEMIZED SALES (${summary.washRows.length})`,
      'Every recorded job',
      INNER_W,
    );
    y += 30;

    roundRectPath(ctx, INNER_X, y, INNER_W, itemizedCardH, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let ry = y + 12;
    for (let i = 0; i < summary.washRows.length; i += 1) {
      const row = summary.washRows[i];
      const rowFill = i % 2 === 0 ? '#f8fafc' : '#ffffff';
      roundRectPath(ctx, INNER_X + 10, ry + 4, INNER_W - 20, ITEM_ROW_H - 8, 12);
      ctx.fillStyle = rowFill;
      ctx.fill();

      const kindTag = row.kind === 'bike' ? '[Bike]' : row.kind === 'rug' ? '[Rug]' : '[Car]';
      const timeTag = row.time ? `${row.time} ` : '';
      const headline = `${i + 1}. ${timeTag}${kindTag} ${row.item} - ${row.service}`;
      const amtText = formatNaira(row.amountKobo);

      ctx.font = `800 22px ${FONT}`;
      const amtW = ctx.measureText(amtText).width;
      const maxTitleW = INNER_W - 60 - amtW - 18;

      ctx.textAlign = 'left';
      ctx.font = `700 21px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(fitText(ctx, headline, maxTitleW), INNER_X + 26, ry + 39);

      ctx.textAlign = 'right';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(amtText, INNER_X + INNER_W - 26, ry + 39);

      ctx.textAlign = 'left';
      ctx.font = `600 17px ${FONT}`;
      ctx.fillStyle = '#047857';
      ctx.fillText(
        fitText(ctx, row.splitSummary, INNER_W - 56),
        INNER_X + 26,
        ry + 70,
      );

      ry += ITEM_ROW_H;
    }
    y += itemizedCardH + 30;
  }

  // --- OPTIONAL NOTE ---
  if (noteLines.length > 0) {
    roundRectPath(ctx, INNER_X, y, INNER_W, noteBoxH, 16);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = `500 21px ${FONT}`;
    ctx.fillStyle = '#78350f';
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, INNER_X + 24, y + 40 + idx * 34);
    });
    y += noteBoxH + 28;
  }

  // --- FOOTER ---
  const footerY = H - SHEET_Y - FOOTER_H;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(INNER_X, footerY);
  ctx.lineTo(INNER_X + INNER_W, footerY);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = '#475569';
  ctx.fillText(
    fitText(
      ctx,
      `${STAFF_PROFILE.name} \u00B7 ${STAFF_PROFILE.role}, ${STAFF_PROFILE.company}`,
      560,
    ),
    INNER_X,
    footerY + 50,
  );

  ctx.textAlign = 'right';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('Generated with WashLog', INNER_X + INNER_W, footerY + 50);

  ctx.restore();

  // Outer hairline border around the sheet
  roundRectPath(ctx, SHEET_X, SHEET_Y, SHEET_W, sheetH, 32);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();
}

export async function ownerReportCanvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not generate report image.'));
    }, 'image/png');
  });
}