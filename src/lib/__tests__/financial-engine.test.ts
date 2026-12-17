import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allocateByFixedAmounts, allocateByPercentage } from '@/lib/allocation';
import { getWeekRange } from '@/lib/dates';
import { WashLogDB } from '@/lib/db';
import { generateId } from '@/lib/ids';
import { nairaToKobo } from '@/lib/money';
import {
  DEFAULT_ACCOUNT_IDS,
  DEFAULT_TEMPLATE_IDS,
  getPeriodSummary,
  recordCarWash,
  recordExpense,
  recordOpeningBalance,
  recordOtherIncome,
  recordReconciliation,
  recordSavings,
  recordTransfer,
  seedDefaults,
} from '@/lib/washlog-service';

describe('WashLog financial engine (Blueprint V1.0)', () => {
  let dbName: string;
  let db: WashLogDB;

  beforeEach(async () => {
    dbName = `washlog_test_${generateId()}`;
    db = new WashLogDB(dbName);
    await seedDefaults(db);
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it('Test 1: Shared car wash (₦3,000 -> Personal ₦600, Colleague ₦600, Business ₦1,800)', async () => {
    await recordCarWash(db, {
      vehicle: 'Lexus',
      serviceType: 'Full wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.shared,
      effectiveDate: '2026-12-17',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.carsWashedCount).toBe(1);
    expect(summary.totalCustomerRevenueKobo).toBe(nairaToKobo(3000));
    expect(summary.carWashPersonalEarningsKobo).toBe(nairaToKobo(600));
    expect(summary.colleagueEarningsKobo).toBe(nairaToKobo(600));
    expect(summary.businessEarningsKobo).toBe(nairaToKobo(1800));
    // Cash ledger only receives personal earnings, never total customer revenue
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(600));
  });

  it('Test 2: Solo car wash (₦3,000 -> Personal ₦1,200, Colleague ₦0, Business ₦1,800)', async () => {
    await recordCarWash(db, {
      vehicle: 'Toyota',
      serviceType: 'Regular wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.solo,
      effectiveDate: '2026-12-17',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.totalCustomerRevenueKobo).toBe(nairaToKobo(3000));
    expect(summary.carWashPersonalEarningsKobo).toBe(nairaToKobo(1200));
    expect(summary.colleagueEarningsKobo).toBe(0);
    expect(summary.businessEarningsKobo).toBe(nairaToKobo(1800));
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(1200));
  });

  it('handles rounding differences cleanly and rejects invalid allocations', () => {
    // 100 kobo (₦1) split 33.33% / 33.33% / 33.34%
    const pct = allocateByPercentage(100, [
      { role: 'personal', label: 'Personal', percentage: 33.33 },
      { role: 'colleague', label: 'Colleague', percentage: 33.33 },
      { role: 'business', label: 'Business', percentage: 33.34 },
    ]);
    expect(pct.reduce((sum, x) => sum + x.amountKobo, 0)).toBe(100);
    expect(pct.map((x) => x.amountKobo)).toEqual([33, 33, 34]);

    // Fixed allocations must match total and never exceed it
    expect(() =>
      allocateByFixedAmounts(nairaToKobo(3000), [
        { role: 'personal', label: 'Personal', amountKobo: nairaToKobo(2000) },
        { role: 'business', label: 'Business', amountKobo: nairaToKobo(1500) },
      ]),
    ).toThrow(/cannot exceed/i);

    expect(() =>
      allocateByFixedAmounts(nairaToKobo(3000), [
        { role: 'personal', label: 'Personal', amountKobo: nairaToKobo(1000) },
        { role: 'business', label: 'Business', amountKobo: nairaToKobo(1500) },
      ]),
    ).toThrow(/reconcile/i);
  });

  it('Test 3: Daily expenses & savings keep savings separate from expenses', async () => {
    await recordOtherIncome(db, {
      amountKobo: nairaToKobo(2000),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      description: 'Personal earnings',
      effectiveDate: '2026-12-17',
    });
    await recordExpense(db, {
      amountKobo: nairaToKobo(1000),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: 'cat_exp_airtime',
      description: 'Airtime',
      effectiveDate: '2026-12-17',
    });
    await recordExpense(db, {
      amountKobo: nairaToKobo(300),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: 'cat_exp_food',
      description: 'Food',
      effectiveDate: '2026-12-17',
    });
    await recordSavings(db, {
      amountKobo: nairaToKobo(500),
      effectiveDate: '2026-12-17',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.totalPersonalEarningsKobo).toBe(nairaToKobo(2000));
    expect(summary.totalExpensesKobo).toBe(nairaToKobo(1300)); // Savings is NOT an expense
    expect(summary.netSavingsKobo).toBe(nairaToKobo(500));
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(200));
    expect(summary.savingsBalanceKobo).toBe(nairaToKobo(500));
    expect(summary.totalMoneyKobo).toBe(nairaToKobo(700));
  });

  it('Test 4: Transfer between Cash and Bank preserves total money with zero income/expense', async () => {
    await recordOpeningBalance(db, {
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      amountKobo: nairaToKobo(2000),
      effectiveDate: '2026-12-17',
    });
    await recordTransfer(db, {
      amountKobo: nairaToKobo(1000),
      fromAccountId: DEFAULT_ACCOUNT_IDS.cash,
      toAccountId: DEFAULT_ACCOUNT_IDS.bank,
      effectiveDate: '2026-12-17',
    });

    const summary = await getPeriodSummary(db);
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(1000));
    expect(summary.bankBalanceKobo).toBe(nairaToKobo(1000));
    expect(summary.totalPersonalEarningsKobo).toBe(0);
    expect(summary.totalExpensesKobo).toBe(0);
    expect(summary.netSavingsKobo).toBe(0);
    expect(summary.totalMoneyKobo).toBe(nairaToKobo(2000));
  });

  it('Ledger & Reconciliation example (Expected ₦3,600 vs Actual ₦3,100 = -₦500)', async () => {
    await recordOpeningBalance(db, {
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      amountKobo: nairaToKobo(2000),
      effectiveDate: '2026-12-17',
    });
    await recordOtherIncome(db, {
      amountKobo: nairaToKobo(4000),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      description: 'Work earnings',
      effectiveDate: '2026-12-17',
    });
    await recordExpense(db, {
      amountKobo: nairaToKobo(700),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: 'cat_exp_food',
      description: 'Lunch',
      effectiveDate: '2026-12-17',
    });
    await recordExpense(db, {
      amountKobo: nairaToKobo(200),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: 'cat_exp_drinks',
      description: 'Water',
      effectiveDate: '2026-12-17',
    });
    await recordSavings(db, {
      amountKobo: nairaToKobo(1500),
      effectiveDate: '2026-12-17',
    });

    // Check discrepancy without modifying ledger
    const checkOnly = await recordReconciliation(db, {
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      actualKobo: nairaToKobo(3100),
      effectiveDate: '2026-12-17',
    });
    expect(checkOnly.reconciliation.expectedKobo).toBe(nairaToKobo(3600));
    expect(checkOnly.reconciliation.differenceKobo).toBe(nairaToKobo(-500));
    expect(checkOnly.reconciliation.status).toBe('shortage');
    expect(checkOnly.adjustmentTransaction).toBeUndefined();

    const untouched = await getPeriodSummary(db);
    expect(untouched.cashBalanceKobo).toBe(nairaToKobo(3600));

    // Must provide a reason before recording an explicit adjustment
    await expect(
      recordReconciliation(db, {
        accountId: DEFAULT_ACCOUNT_IDS.cash,
        actualKobo: nairaToKobo(3100),
        effectiveDate: '2026-12-17',
        recordAdjustment: true,
        adjustmentReason: '   ',
      }),
    ).rejects.toThrow(/reason/i);

    // Explicit adjustment updates cash balance to actual without faking income/expense
    await recordReconciliation(db, {
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      actualKobo: nairaToKobo(3100),
      effectiveDate: '2026-12-17',
      recordAdjustment: true,
      adjustmentReason: 'Misplaced ₦500 change',
    });
    const reconciled = await getPeriodSummary(db);
    expect(reconciled.cashBalanceKobo).toBe(nairaToKobo(3100));
    expect(reconciled.savingsBalanceKobo).toBe(nairaToKobo(1500));
    expect(reconciled.totalExpensesKobo).toBe(nairaToKobo(900));
    expect(reconciled.totalAdjustmentsKobo).toBe(nairaToKobo(-500));
  });

  it('Test 5: Weekly reporting isolates Monday–Sunday without altering records', async () => {
    // 2026-12-17 is Thursday -> Week is 2026-12-14 (Mon) to 2026-12-20 (Sun)
    const weekRange = getWeekRange('2026-12-17');
    expect(weekRange).toEqual({ startDate: '2026-12-14', endDate: '2026-12-20' });

    // Previous week Sunday
    await recordCarWash(db, {
      vehicle: 'Honda',
      serviceType: 'Regular wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.shared,
      effectiveDate: '2026-12-13',
    });
    // Current week Monday & Sunday
    await recordCarWash(db, {
      vehicle: 'Toyota',
      serviceType: 'Regular wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.solo,
      effectiveDate: '2026-12-14',
    });
    await recordCarWash(db, {
      vehicle: 'Lexus',
      serviceType: 'Full wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.shared,
      effectiveDate: '2026-12-20',
    });
    // Next week Monday
    await recordCarWash(db, {
      vehicle: 'Mercedes',
      serviceType: 'Full wash',
      totalAmountKobo: nairaToKobo(5000),
      templateId: DEFAULT_TEMPLATE_IDS.solo,
      effectiveDate: '2026-12-21',
    });

    const weekSummary = await getPeriodSummary(db, weekRange);
    expect(weekSummary.carsWashedCount).toBe(2);
    expect(weekSummary.carWashPersonalEarningsKobo).toBe(nairaToKobo(1800));
    expect(weekSummary.cashBalanceKobo).toBe(nairaToKobo(2400)); // Cumulative through Dec 20

    const allTime = await getPeriodSummary(db);
    expect(allTime.carsWashedCount).toBe(4);
  });

  it('persists records offline across database close/reopen without duplicates', async () => {
    await recordCarWash(db, {
      vehicle: 'Lexus',
      serviceType: 'Full wash',
      totalAmountKobo: nairaToKobo(3000),
      templateId: DEFAULT_TEMPLATE_IDS.shared,
      effectiveDate: '2026-12-17',
    });
    await recordExpense(db, {
      amountKobo: nairaToKobo(200),
      accountId: DEFAULT_ACCOUNT_IDS.cash,
      categoryId: 'cat_exp_drinks',
      description: 'Bottled water',
      effectiveDate: '2026-12-17',
    });
    await recordSavings(db, {
      amountKobo: nairaToKobo(300),
      effectiveDate: '2026-12-17',
    });

    // Simulate closing and reopening the app offline
    db.close();
    db = new WashLogDB(dbName);
    await seedDefaults(db); // Must not duplicate defaults

    const accounts = await db.accounts.count();
    expect(accounts).toBe(3);

    const summary = await getPeriodSummary(db);
    expect(summary.carsWashedCount).toBe(1);
    expect(summary.totalExpensesKobo).toBe(nairaToKobo(200));
    expect(summary.savingsBalanceKobo).toBe(nairaToKobo(300));
    expect(summary.cashBalanceKobo).toBe(nairaToKobo(100));
  });
});