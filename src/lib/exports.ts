import type { Account, Allocation, CarWash, ExpenseMeta, LedgerTransaction } from '@/lib/types';

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function koboToPlainNaira(kobo: number): string {
  return (kobo / 100).toFixed(2);
}

export function buildCarWashesCsv(carWashes: CarWash[], allocations: Allocation[]): string {
  const byWash = new Map<string, Allocation[]>();
  for (const alloc of allocations) {
    if (alloc.isDeleted) continue;
    const list = byWash.get(alloc.carWashId) ?? [];
    list.push(alloc);
    byWash.set(alloc.carWashId, list);
  }

  const header = [
    'Date',
    'Time',
    'Vehicle',
    'Model',
    'Plate',
    'Service',
    'Customer Paid (NGN)',
    'Personal Share (NGN)',
    'Colleague Share (NGN)',
    'Business Share (NGN)',
    'Template',
    'Customer',
    'Notes',
  ];

  const rows: string[] = [header.map(csvCell).join(',')];
  const sorted = [...carWashes]
    .filter((cw) => !cw.isDeleted)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  for (const cw of sorted) {
    const items = byWash.get(cw.id) ?? [];
    const sumRole = (role: string) =>
      items.filter((a) => a.role === role).reduce((s, a) => s + a.amountKobo, 0);

    rows.push(
      [
        cw.effectiveDate,
        cw.effectiveTime,
        cw.vehicle,
        cw.vehicleModel ?? '',
        cw.registration ?? '',
        cw.serviceType,
        koboToPlainNaira(cw.totalAmountKobo),
        koboToPlainNaira(sumRole('personal')),
        koboToPlainNaira(sumRole('colleague')),
        koboToPlainNaira(sumRole('business')),
        cw.templateNameSnapshot ?? '',
        cw.customer ?? '',
        cw.notes ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return '\uFEFF' + rows.join('\r\n');
}

export function buildTransactionsCsv(
  transactions: LedgerTransaction[],
  accounts: Account[],
  expenses: ExpenseMeta[],
): string {
  const accountName = new Map<string, string>();
  for (const acc of accounts) accountName.set(acc.id, acc.name);

  const expenseCategory = new Map<string, string>();
  for (const meta of expenses) {
    if (!meta.isDeleted) expenseCategory.set(meta.transactionId, meta.categoryNameSnapshot);
  }

  const header = [
    'Date',
    'Time',
    'Type',
    'Description',
    'Account / From',
    'To Account',
    'Category',
    'Amount (NGN)',
  ];

  const rows: string[] = [header.map(csvCell).join(',')];
  const sorted = [...transactions]
    .filter((t) => !t.isDeleted)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  for (const tx of sorted) {
    const fromLabel =
      tx.type === 'transfer'
        ? accountName.get(tx.fromAccountId ?? '') ?? ''
        : accountName.get(tx.accountId ?? '') ?? '';
    const toLabel = tx.type === 'transfer' ? accountName.get(tx.toAccountId ?? '') ?? '' : '';
    const cat = tx.type === 'expense' ? expenseCategory.get(tx.id) ?? 'Uncategorized' : '';

    rows.push(
      [
        tx.effectiveDate,
        tx.effectiveTime,
        tx.type,
        tx.description,
        fromLabel,
        toLabel,
        cat,
        koboToPlainNaira(tx.amountKobo),
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return '\uFEFF' + rows.join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}