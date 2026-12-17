import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WashLogDB } from '@/lib/db';
import { generateId } from '@/lib/ids';
import { nairaToKobo } from '@/lib/money';
import {
  addCustomCategory,
  computeSavingsConsistency,
  updateSavingsEntry,
  updateSavingsGoal,
} from '@/lib/money-service';
import {
  DEFAULT_ACCOUNT_IDS,
  getPeriodSummary,
  recordExpense,
  recordSavings,
  seedDefaults,
} from '@/lib/washlog-service';

describe('WashLog Money helpers', () => {
  let dbName: string;
  let db: WashLogDB;

  beforeEach(async () => {
    dbName = `washlog_money_${generateId()}`;
    db = new WashLogDB(dbName);
    await seedDefaults(db);
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it('adds custom expense category, blocks duplicates, and accepts expenses', async () => {
    const custom = await addCustomCategory(db, {
      name: 'Laundry',
      description: 'Washing uniforms',
    });

    await expect(
      addCustomCategory(db, { name: 'laundry' }),
    ).rejects.toThrow(/already exists/i);

    await recordExpense(db, {
      amountKobo: nairaToKobo(400),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: custom.id,
      description: 'Work shirt wash',
      effectiveDate: '2026-12-17',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.totalExpensesKobo).toBe(nairaToKobo(400));
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(-400));
  });

  it('edits an existing savings entry and updates ledger balances cleanly', async () => {
    const tx = await recordSavings(db, {
      amountKobo: nairaToKobo(1000),
      fromAccountId: DEFAULT_ACCOUNT_IDS.cash,
      effectiveDate: '2026-12-17',
    });

    await updateSavingsEntry(db, {
      transactionId: tx.id,
      amountKobo: nairaToKobo(1500),
      fromAccountId: DEFAULT_ACCOUNT_IDS.bank,
      effectiveDate: '2026-12-17',
      description: 'Updated preferred savings',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.cashBalanceKobo).toBe(0);
    expect(summary.bankBalanceKobo).toBe(nairaToKobo(-1500));
    expect(summary.savingsBalanceKobo).toBe(nairaToKobo(1500));
    expect(summary.totalExpensesKobo).toBe(0);
  });

  it('computes honest savings consistency without manufacturing pre-start days', async () => {
    await updateSavingsGoal(db, {
      minDailyKobo: nairaToKobo(1000),
      preferredDailyKobo: nairaToKobo(1500),
      effectiveFrom: '2026-12-15',
    });

    await recordSavings(db, {
      amountKobo: nairaToKobo(1500),
      effectiveDate: '2026-12-15',
    });
    // 2026-12-16 intentionally skipped (₦0 saved)
    await recordSavings(db, {
      amountKobo: nairaToKobo(1000),
      effectiveDate: '2026-12-17',
    });

    const [txs, goals] = await Promise.all([
      db.transactions.toArray(),
      db.savings_goals.toArray(),
    ]);
    const stats = computeSavingsConsistency({
      savingsAccountIds: new Set([DEFAULT_ACCOUNT_IDS.savings]),
      transactions: txs,
      goals,
      today: '2026-12-17',
    });

    expect(stats.startDate).toBe('2026-12-15');
    expect(stats.totalDays).toBe(3);
    expect(stats.daysSaved).toBe(2);
    expect(stats.daysMetMin).toBe(2);
    expect(stats.daysMetPreferred).toBe(1);
    expect(stats.currentMinStreak).toBe(1);
  });
});