import { describe, expect, it } from 'vitest';
import { calculatePeriodSummary } from '@/lib/ledger';
import { computeSavingsConsistency } from '@/lib/money-service';
import type { Account, LedgerTransaction, SavingsGoal } from '@/lib/types';

const accounts = [
  { id: 'cash', name: 'Cash', type: 'cash', isActive: true, isDeleted: false },
  { id: 'bank', name: 'Bank', type: 'bank', isActive: true, isDeleted: false },
  { id: 'savings', name: 'Savings', type: 'savings', isActive: true, isDeleted: false },
] as unknown as Account[];

const goals = [
  {
    id: 'g1',
    minDailyKobo: 100000,
    preferredDailyKobo: 200000,
    effectiveFrom: '2026-12-01',
    isActive: true,
    isDeleted: false,
  },
] as unknown as SavingsGoal[];

const savingsIds = new Set(['savings']);

function tx(partial: Partial<LedgerTransaction>): LedgerTransaction {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    type: partial.type ?? 'income',
    amountKobo: partial.amountKobo ?? 0,
    description: partial.description ?? 'Test',
    effectiveDate: partial.effectiveDate ?? '2026-12-17',
    effectiveTime: partial.effectiveTime ?? '10:00',
    occurredAt: partial.occurredAt ?? '2026-12-17T09:00:00.000Z',
    isDeleted: false,
    ...partial,
  } as unknown as LedgerTransaction;
}

describe('Direct expense from Savings vs withdraw-then-spend', () => {
  it('produces identical balances, expenses, net savings, and consistency', () => {
    const directFlow: LedgerTransaction[] = [
      tx({ type: 'opening_balance', accountId: 'cash', amountKobo: 500000, effectiveDate: '2026-12-16' }),
      tx({ type: 'transfer', fromAccountId: 'cash', toAccountId: 'savings', amountKobo: 200000, effectiveDate: '2026-12-17' }),
      tx({ type: 'expense', accountId: 'savings', amountKobo: 50000, effectiveDate: '2026-12-17' }),
    ];

    const withdrawFlow: LedgerTransaction[] = [
      tx({ type: 'opening_balance', accountId: 'cash', amountKobo: 500000, effectiveDate: '2026-12-16' }),
      tx({ type: 'transfer', fromAccountId: 'cash', toAccountId: 'savings', amountKobo: 200000, effectiveDate: '2026-12-17' }),
      tx({ type: 'transfer', fromAccountId: 'savings', toAccountId: 'cash', amountKobo: 50000, effectiveDate: '2026-12-17' }),
      tx({ type: 'expense', accountId: 'cash', amountKobo: 50000, effectiveDate: '2026-12-17' }),
    ];

    const range = { startDate: '2026-12-17', endDate: '2026-12-17' };
    const a = calculatePeriodSummary({ accounts, transactions: directFlow, carWashes: [], allocations: [], range });
    const b = calculatePeriodSummary({ accounts, transactions: withdrawFlow, carWashes: [], allocations: [], range });

    expect(a.savingsSpentKobo).toBe(50000);
    expect(a.savingsWithdrawnKobo).toBe(0);
    expect(b.savingsSpentKobo).toBe(0);
    expect(b.savingsWithdrawnKobo).toBe(50000);

    expect(a.netSavingsKobo).toBe(150000);
    expect(a.netSavingsKobo).toBe(b.netSavingsKobo);
    expect(a.totalExpensesKobo).toBe(b.totalExpensesKobo);
    expect(a.savingsBalanceKobo).toBe(b.savingsBalanceKobo);
    expect(a.cashBalanceKobo).toBe(b.cashBalanceKobo);
    expect(a.totalMoneyKobo).toBe(b.totalMoneyKobo);

    const consA = computeSavingsConsistency({ savingsAccountIds: savingsIds, transactions: directFlow, goals, today: '2026-12-17' });
    const consB = computeSavingsConsistency({ savingsAccountIds: savingsIds, transactions: withdrawFlow, goals, today: '2026-12-17' });
    expect(consA.daysMetMin).toBe(1);
    expect(consA.daysMetPreferred).toBe(0);
    expect(consA).toEqual(consB);
  });
});