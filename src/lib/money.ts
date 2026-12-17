export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira)) {
    throw new Error('Amount must be a finite number.');
  }
  return Math.round(naira * 100);
}

export function koboToNaira(kobo: number): number {
  if (!Number.isInteger(kobo)) {
    throw new Error('Kobo amount must be an integer.');
  }
  return kobo / 100;
}

export function assertPositiveKobo(kobo: number, label = 'Amount'): void {
  if (!Number.isInteger(kobo) || kobo <= 0) {
    throw new Error(`${label} must be a positive integer in kobo.`);
  }
}

export function assertNonNegativeKobo(kobo: number, label = 'Amount'): void {
  if (!Number.isInteger(kobo) || kobo < 0) {
    throw new Error(`${label} must be a non-negative integer in kobo.`);
  }
}

export function formatNaira(kobo: number): string {
  const sign = kobo < 0 ? '-' : '';
  const naira = Math.abs(kobo) / 100;
  const formatted = naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sign}₦${formatted}`;
}