export const LAGOS_TZ = 'Africa/Lagos';

export interface DateRange {
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string;   // YYYY-MM-DD inclusive
}

function toDate(input?: Date | string): Date {
  if (!input) return new Date();
  return input instanceof Date ? input : new Date(input);
}

export function isValidDateKey(dateKey: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
}

function assertDateKey(dateKey: string): { year: number; month: number; day: number } {
  if (!isValidDateKey(dateKey)) {
    throw new Error(`Invalid date key "${dateKey}". Expected YYYY-MM-DD.`);
  }
  const [year, month, day] = dateKey.split('-').map(Number);
  return { year, month, day };
}

function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLagosDateKey(input?: Date | string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LAGOS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(toDate(input));

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

export function getLagosTimeKey(input?: Date | string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(toDate(input));

  const hour = parts.find((p) => p.type === 'hour')?.value;
  const minute = parts.find((p) => p.type === 'minute')?.value;
  return `${hour}:${minute}`;
}

/** Returns Monday–Sunday range containing dateKey. */
export function getWeekRange(dateKey: string): DateRange {
  const { year, month, day } = assertDateKey(dateKey);
  const current = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const utcDay = current.getUTCDay(); // 0=Sun, 1=Mon...6=Sat
  const daysFromMonday = utcDay === 0 ? 6 : utcDay - 1;

  const monday = new Date(current);
  monday.setUTCDate(current.getUTCDate() - daysFromMonday);

  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  return {
    startDate: formatUtcDate(monday),
    endDate: formatUtcDate(sunday),
  };
}

export function getMonthRange(dateKey: string): DateRange {
  const { year, month } = assertDateKey(dateKey);
  const first = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  const last = new Date(Date.UTC(year, month, 0, 12, 0, 0));
  return {
    startDate: formatUtcDate(first),
    endDate: formatUtcDate(last),
  };
}

export function getYearRange(dateKey: string): DateRange {
  const { year } = assertDateKey(dateKey);
  return {
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
  };
}