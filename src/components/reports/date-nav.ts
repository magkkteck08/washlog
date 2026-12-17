import { getMonthRange } from '@/lib/dates';

function parseKey(dateKey: string): { year: number; month: number; day: number } {
  const [year, month, day] = dateKey.split('-').map(Number);
  return { year, month, day };
}

function toKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDays(dateKey: string, delta: number): string {
  const { year, month, day } = parseKey(dateKey);
  return toKey(new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0)));
}

export function shiftMonths(dateKey: string, delta: number): string {
  const { year, month } = parseKey(dateKey);
  return toKey(new Date(Date.UTC(year, month - 1 + delta, 1, 12, 0, 0)));
}

export function shiftYears(dateKey: string, delta: number): string {
  const { year } = parseKey(dateKey);
  return `${year + delta}-01-01`;
}

export function formatShortDate(dateKey: string): string {
  const { year, month, day } = parseKey(dateKey);
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
}

export function formatMonthTitle(dateKey: string): string {
  const { year, month } = parseKey(dateKey);
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, 1, 12, 0, 0)));
}

export function formatShortRange(startDate: string, endDate: string): string {
  return `${formatShortDate(startDate)} \u2013 ${formatShortDate(endDate)}`;
}

/** Returns Mon-Sun calendar grid cells (null for leading/trailing padding). */
export function getMonthCalendarCells(monthAnchor: string): Array<string | null> {
  const { startDate, endDate } = getMonthRange(monthAnchor);
  const first = parseKey(startDate);
  const utcDay = new Date(Date.UTC(first.year, first.month - 1, 1, 12, 0, 0)).getUTCDay();
  const leadingBlanks = utcDay === 0 ? 6 : utcDay - 1;

  const cells: Array<string | null> = Array.from({ length: leadingBlanks }, () => null);
  let cursor = startDate;
  while (cursor <= endDate) {
    cells.push(cursor);
    cursor = shiftDays(cursor, 1);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}