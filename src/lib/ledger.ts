import type { DateRange } from '@/lib/dates';
import type { Account, Allocation, CarWash, LedgerTransaction } from '@/lib/types';

export interface ReconciliationCheck {
  expectedKobo: number;
  actualKobo: number;
  differenceKobo: number;
  status: 'matched' | 'shortage' | 'surplus';
}

export interface PeriodSummary {
  range?: DateRange;
  // Work revenue vs personal earnings (strictly separated)
  carsWashedCount: number;
  totalCustomerRevenueKobo: number;
  carWashPersonalEarningsKobo: number;
  colleagueEarningsKobo: number;
  businessEarningsKobo: number;
  // Personal cashflow (income excludes transfers & adjustments; expenses exclude savings transfers)
  otherIncomeKobo: number;
  totalPersonalEarningsKobo: number;
  totalExpensesKobo: number;
  savingsTransferredInKobo: number;
  savingsWithdrawnKobo: number;
  savingsSpentKobo: number;
  netSavingsKobo: number;
  totalAdjustmentsKobo: number;
  // Closing account balances derived from the canonical ledger up to range.endDate
  cashBalanceKobo: number;
  bankBalanceKobo: number;
  savingsBalanceKobo: number;
  availableBalanceKobo: number; // Cash + Bank
  totalMoneyKobo: number;       // Cash + Bank + Savings
}

export function calculateAccountBalanceKobo(
  accountId: string,
  transactions: LedgerTransaction[],
  upToDate?: string,
): number {
  let balance = 0;

  for (const tx of transactions) {
    if (tx.isDeleted) continue;
    if (upToDate && tx.effectiveDate > upToDate) continue;

    switch (tx.type) {
      case 'opening_balance':
      case 'income':
      case 'adjustment':
        if (tx.accountId === accountId) {
          balance += tx.amountKobo;
        }
        break;
      case 'expense':
        if (tx.accountId === accountId) {
          balance -= tx.amountKobo;
        }
        break;
      case 'transfer':
        if (tx.fromAccountId === accountId) {
          balance -= tx.amountKobo;
        }
        if (tx.toAccountId === accountId) {
          balance += tx.amountKobo;
        }
        break;
    }
  }

  return balance;
}

export function calculateBalancesByType(
  accounts: Account[],
  transactions: LedgerTransaction[],
  upToDate?: string,
): {
  cashBalanceKobo: number;
  bankBalanceKobo: number;
  savingsBalanceKobo: number;
  availableBalanceKobo: number;
  totalMoneyKobo: number;
} {
  let cashBalanceKobo = 0;
  let bankBalanceKobo = 0;
  let savingsBalanceKobo = 0;

  for (const account of accounts) {
    if (account.isDeleted || !account.isActive) continue;
    const bal = calculateAccountBalanceKobo(account.id, transactions, upToDate);
    if (account.type === 'cash') cashBalanceKobo += bal;
    else if (account.type === 'bank') bankBalanceKobo += bal;
    else if (account.type === 'savings') savingsBalanceKobo += bal;
  }

  const availableBalanceKobo = cashBalanceKobo + bankBalanceKobo;
  const totalMoneyKobo = availableBalanceKobo + savingsBalanceKobo;

  return {
    cashBalanceKobo,
    bankBalanceKobo,
    savingsBalanceKobo,
    availableBalanceKobo,
    totalMoneyKobo,
  };
}

function inRange(dateKey: string, range?: DateRange): boolean {
  if (!range) return true;
  return dateKey >= range.startDate && dateKey <= range.endDate;
}

export function calculatePeriodSummary(params: {
  accounts: Account[];
  transactions: LedgerTransaction[];
  carWashes: CarWash[];
  allocations: Allocation[];
  range?: DateRange;
}): PeriodSummary {
  const { accounts, transactions, carWashes, allocations, range } = params;

  const savingsAccountIds = new Set(
    accounts.filter((a) => !a.isDeleted && a.type === 'savings').map((a) => a.id),
  );

  let carsWashedCount = 0;
  let totalCustomerRevenueKobo = 0;
  for (const cw of carWashes) {
    if (cw.isDeleted || !inRange(cw.effectiveDate, range)) continue;
    carsWashedCount += 1;
    totalCustomerRevenueKobo += cw.totalAmountKobo;
  }

  let colleagueEarningsKobo = 0;
  let businessEarningsKobo = 0;
  for (const alloc of allocations) {
    if (alloc.isDeleted || !inRange(alloc.effectiveDate, range)) continue;
    if (alloc.role === 'colleague') colleagueEarningsKobo += alloc.amountKobo;
    else if (alloc.role === 'business') businessEarningsKobo += alloc.amountKobo;
  }

  let carWashPersonalEarningsKobo = 0;
  let otherIncomeKobo = 0;
  let totalExpensesKobo = 0;
  let savingsTransferredInKobo = 0;
  let savingsWithdrawnKobo = 0;
  let savingsSpentKobo = 0;
  let totalAdjustmentsKobo = 0;

  for (const tx of transactions) {
    if (tx.isDeleted || !inRange(tx.effectiveDate, range)) continue;

    switch (tx.type) {
      case 'income':
        if (tx.source === 'car_wash') carWashPersonalEarningsKobo += tx.amountKobo;
        else otherIncomeKobo += tx.amountKobo;
        break;
      case 'expense':
        totalExpensesKobo += tx.amountKobo;
        if (tx.accountId && savingsAccountIds.has(tx.accountId)) {
          savingsSpentKobo += tx.amountKobo;
        }
        break;
      case 'transfer': {
        const fromSavings = tx.fromAccountId ? savingsAccountIds.has(tx.fromAccountId) : false;
        const toSavings = tx.toAccountId ? savingsAccountIds.has(tx.toAccountId) : false;
        if (!fromSavings && toSavings) savingsTransferredInKobo += tx.amountKobo;
        else if (fromSavings && !toSavings) savingsWithdrawnKobo += tx.amountKobo;
        break;
      }
      case 'adjustment':
        totalAdjustmentsKobo += tx.amountKobo;
        break;
      case 'opening_balance':
        break;
    }
  }

  const balances = calculateBalancesByType(accounts, transactions, range?.endDate);

  return {
    range,
    carsWashedCount,
    totalCustomerRevenueKobo,
    carWashPersonalEarningsKobo,
    colleagueEarningsKobo,
    businessEarningsKobo,
    otherIncomeKobo,
    totalPersonalEarningsKobo: carWashPersonalEarningsKobo + otherIncomeKobo,
    totalExpensesKobo,
    savingsTransferredInKobo,
    savingsWithdrawnKobo,
    savingsSpentKobo,
    netSavingsKobo: savingsTransferredInKobo - savingsWithdrawnKobo - savingsSpentKobo,
    totalAdjustmentsKobo,
    ...balances,
  };
}

export function evaluateReconciliation(
  expectedKobo: number,
  actualKobo: number,
): ReconciliationCheck {
  if (!Number.isInteger(expectedKobo) || !Number.isInteger(actualKobo)) {
    throw new Error('Expected and actual amounts must be integers in kobo.');
  }
  const differenceKobo = actualKobo - expectedKobo;
  const status =
    differenceKobo === 0 ? 'matched' : differenceKobo < 0 ? 'shortage' : 'surplus';
  return { expectedKobo, actualKobo, differenceKobo, status };
}