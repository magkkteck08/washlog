import { allocateByFixedAmounts, allocateByPercentage, type ComputedAllocation, type FixedAllocationInput } from '@/lib/allocation';
import { getLagosDateKey, getLagosTimeKey, type DateRange } from '@/lib/dates';
import type { WashLogDB } from '@/lib/db';
import { generateId } from '@/lib/ids';
import {
  calculateAccountBalanceKobo,
  calculatePeriodSummary,
  evaluateReconciliation,
  type PeriodSummary,
} from '@/lib/ledger';
import { assertNonNegativeKobo, assertPositiveKobo } from '@/lib/money';
import type {
  Account,
  Allocation,
  AllocationLineInput,
  AllocationMode,
  AllocationTemplate,
  CarWash,
  Category,
  ExpenseMeta,
  LedgerTransaction,
  Reconciliation,
  SavingsGoal,
  SyncFields,
} from '@/lib/types';

export const DEFAULT_ACCOUNT_IDS = {
  cash: 'acc_cash',
  bank: 'acc_bank',
  savings: 'acc_savings',
} as const;

export const DEFAULT_TEMPLATE_IDS = {
  shared: 'tpl_shared_default',
  solo: 'tpl_solo_default',
} as const;

function makeSyncFields(now = new Date().toISOString()): SyncFields {
  return {
    syncStatus: 'pending',
    version: 1,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  };
}

/** Idempotent starter data: preserves user edits if re-run. */
export async function seedDefaults(database: WashLogDB): Promise<void> {
  const now = new Date().toISOString();
  const today = getLagosDateKey(now);

  const defaultAccounts: Account[] = [
    { id: DEFAULT_ACCOUNT_IDS.cash, name: 'Cash', type: 'cash', currency: 'NGN', isActive: true, ...makeSyncFields(now) },
    { id: DEFAULT_ACCOUNT_IDS.bank, name: 'Bank', type: 'bank', currency: 'NGN', isActive: true, ...makeSyncFields(now) },
    { id: DEFAULT_ACCOUNT_IDS.savings, name: 'Savings', type: 'savings', currency: 'NGN', isActive: true, ...makeSyncFields(now) },
  ];

  const defaultTemplates: AllocationTemplate[] = [
    {
      id: DEFAULT_TEMPLATE_IDS.shared,
      name: 'Shared arrangement',
      mode: 'percentage',
      splits: [
        { role: 'personal', label: 'Personal', percentage: 20 },
        { role: 'colleague', label: 'Colleague', percentage: 20 },
        { role: 'business', label: 'Business', percentage: 60 },
      ],
      isDefault: true,
      isActive: true,
      ...makeSyncFields(now),
    },
    {
      id: DEFAULT_TEMPLATE_IDS.solo,
      name: 'Solo arrangement',
      mode: 'percentage',
      splits: [
        { role: 'personal', label: 'Personal', percentage: 40 },
        { role: 'colleague', label: 'Colleague', percentage: 0 },
        { role: 'business', label: 'Business', percentage: 60 },
      ],
      isDefault: false,
      isActive: true,
      ...makeSyncFields(now),
    },
  ];

  const defaultExpenseCategories: Array<{ id: string; name: string; description: string }> = [
    { id: 'cat_exp_food', name: 'Food', description: 'Lunch, breakfast, snacks' },
    { id: 'cat_exp_drinks', name: 'Water & Drinks', description: 'Bottled water, soft drinks' },
    { id: 'cat_exp_airtime', name: 'Airtime & Data', description: 'Recharge cards, data' },
    { id: 'cat_exp_transport', name: 'Transport', description: 'Bus, bike' },
    { id: 'cat_exp_family', name: 'Family Support', description: 'Money given to parents' },
    { id: 'cat_exp_personal', name: 'Personal', description: 'Personal purchases' },
    { id: 'cat_exp_work', name: 'Work', description: 'Work-related purchases' },
    { id: 'cat_exp_other', name: 'Other', description: 'Custom expenses' },
  ];

  const defaultGoal: SavingsGoal = {
    id: 'goal_daily_default',
    minDailyKobo: 100_000,       // ₦1,000
    preferredDailyKobo: 150_000, // ₦1,500
    effectiveFrom: today,
    isActive: true,
    ...makeSyncFields(now),
  };

  await database.transaction(
    'rw',
    [database.accounts, database.allocation_templates, database.categories, database.savings_goals],
    async () => {
      for (const account of defaultAccounts) {
        if (!(await database.accounts.get(account.id))) {
          await database.accounts.add(account);
        }
      }
      for (const tpl of defaultTemplates) {
        if (!(await database.allocation_templates.get(tpl.id))) {
          await database.allocation_templates.add(tpl);
        }
      }
      for (const cat of defaultExpenseCategories) {
        if (!(await database.categories.get(cat.id))) {
          const row: Category = {
            id: cat.id,
            kind: 'expense',
            name: cat.name,
            description: cat.description,
            isDefault: true,
            isActive: true,
            ...makeSyncFields(now),
          };
          await database.categories.add(row);
        }
      }
      if (!(await database.savings_goals.get(defaultGoal.id))) {
        await database.savings_goals.add(defaultGoal);
      }
    },
  );
}

export async function recordOpeningBalance(
  database: WashLogDB,
  input: { accountId: string; amountKobo: number; effectiveDate?: string; note?: string },
): Promise<LedgerTransaction> {
  assertNonNegativeKobo(input.amountKobo, 'Opening balance');
  const now = new Date().toISOString();
  const tx: LedgerTransaction = {
    id: generateId(),
    type: 'opening_balance',
    amountKobo: input.amountKobo,
    accountId: input.accountId,
    description: 'Opening balance',
    effectiveDate: input.effectiveDate ?? getLagosDateKey(now),
    effectiveTime: getLagosTimeKey(now),
    occurredAt: now,
    note: input.note,
    ...makeSyncFields(now),
  };

  await database.transaction('rw', [database.accounts, database.transactions], async () => {
    const account = await database.accounts.get(input.accountId);
    if (!account || account.isDeleted) throw new Error('Account not found.');
    await database.transactions.add(tx);
  });

  return tx;
}

export interface RecordCarWashInput {
  vehicle: string;
  vehicleModel?: string;
  registration?: string;
  serviceType: string;
  totalAmountKobo: number;
  receivingAccountId?: string;
  templateId?: string;
  customMode?: AllocationMode;
  customPercentageSplits?: AllocationLineInput[];
  customFixedSplits?: FixedAllocationInput[];
  customer?: string;
  notes?: string;
  effectiveDate?: string;
  effectiveTime?: string;
  occurredAt?: string;
}

export async function recordCarWash(
  database: WashLogDB,
  input: RecordCarWashInput,
): Promise<{ carWash: CarWash; allocations: Allocation[]; personalTransaction?: LedgerTransaction }> {
  assertPositiveKobo(input.totalAmountKobo, 'Car wash payment');

  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const effectiveDate = input.effectiveDate ?? getLagosDateKey(occurredAt);
  const effectiveTime = input.effectiveTime ?? getLagosTimeKey(occurredAt);
  const receivingAccountId = input.receivingAccountId ?? DEFAULT_ACCOUNT_IDS.cash;

  return database.transaction(
    'rw',
    [
      database.accounts,
      database.allocation_templates,
      database.car_washes,
      database.allocations,
      database.transactions,
    ],
    async () => {
      const account = await database.accounts.get(receivingAccountId);
      if (!account || account.isDeleted) throw new Error('Receiving account not found.');

      let allocationMode: AllocationMode;
      let templateNameSnapshot: string;
      let computed: ComputedAllocation[];

      if (input.customFixedSplits) {
        allocationMode = 'fixed';
        templateNameSnapshot = 'Custom fixed';
        computed = allocateByFixedAmounts(input.totalAmountKobo, input.customFixedSplits);
      } else if (input.customPercentageSplits) {
        allocationMode = input.customMode ?? 'percentage';
        templateNameSnapshot = 'Custom percentage';
        computed = allocateByPercentage(input.totalAmountKobo, input.customPercentageSplits);
      } else {
        const tplId = input.templateId ?? DEFAULT_TEMPLATE_IDS.shared;
        const tpl = await database.allocation_templates.get(tplId);
        if (!tpl || tpl.isDeleted) throw new Error('Allocation template not found.');
        allocationMode = tpl.mode;
        templateNameSnapshot = tpl.name;
        computed = allocateByPercentage(input.totalAmountKobo, tpl.splits);
      }

      const now = new Date().toISOString();
      const carWashId = generateId();

      const carWash: CarWash = {
        id: carWashId,
        vehicle: input.vehicle.trim(),
        vehicleModel: input.vehicleModel?.trim() || undefined,
        registration: input.registration?.trim() || undefined,
        serviceType: input.serviceType.trim(),
        totalAmountKobo: input.totalAmountKobo,
        receivingAccountId,
        templateId: input.templateId,
        templateNameSnapshot,
        allocationMode,
        customer: input.customer?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        effectiveDate,
        effectiveTime,
        occurredAt,
        ...makeSyncFields(now),
      };

      const allocations: Allocation[] = computed.map((item) => ({
        id: generateId(),
        carWashId,
        role: item.role,
        label: item.label,
        amountKobo: item.amountKobo,
        percentageSnapshot: item.percentageSnapshot,
        effectiveDate,
        ...makeSyncFields(now),
      }));

      await database.car_washes.add(carWash);
      await database.allocations.bulkAdd(allocations);

      const personalTotal = allocations
        .filter((a) => a.role === 'personal')
        .reduce((sum, a) => sum + a.amountKobo, 0);

      let personalTransaction: LedgerTransaction | undefined;
      if (personalTotal > 0) {
        personalTransaction = {
          id: generateId(),
          type: 'income',
          amountKobo: personalTotal,
          accountId: receivingAccountId,
          source: 'car_wash',
          description: `${carWash.vehicle} — ${carWash.serviceType} (${templateNameSnapshot})`,
          effectiveDate,
          effectiveTime,
          occurredAt,
          linkedEntityType: 'car_wash',
          linkedEntityId: carWashId,
          ...makeSyncFields(now),
        };
        await database.transactions.add(personalTransaction);
      }

      return { carWash, allocations, personalTransaction };
    },
  );
}

export async function recordOtherIncome(
  database: WashLogDB,
  input: {
    amountKobo: number;
    accountId: string;
    description: string;
    effectiveDate?: string;
    effectiveTime?: string;
    occurredAt?: string;
  },
): Promise<LedgerTransaction> {
  assertPositiveKobo(input.amountKobo, 'Income amount');
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const tx: LedgerTransaction = {
    id: generateId(),
    type: 'income',
    amountKobo: input.amountKobo,
    accountId: input.accountId,
    source: 'other',
    description: input.description.trim(),
    effectiveDate: input.effectiveDate ?? getLagosDateKey(occurredAt),
    effectiveTime: input.effectiveTime ?? getLagosTimeKey(occurredAt),
    occurredAt,
    ...makeSyncFields(occurredAt),
  };

  await database.transaction('rw', [database.accounts, database.transactions], async () => {
    const account = await database.accounts.get(input.accountId);
    if (!account || account.isDeleted) throw new Error('Destination account not found.');
    await database.transactions.add(tx);
  });

  return tx;
}

export async function recordExpense(
  database: WashLogDB,
  input: {
    amountKobo: number;
    accountId: string;
    categoryId: string;
    description: string;
    linkedEarningDate?: string;
    effectiveDate?: string;
    effectiveTime?: string;
    occurredAt?: string;
  },
): Promise<{ transaction: LedgerTransaction; expense: ExpenseMeta }> {
  assertPositiveKobo(input.amountKobo, 'Expense amount');
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const effectiveDate = input.effectiveDate ?? getLagosDateKey(occurredAt);
  const effectiveTime = input.effectiveTime ?? getLagosTimeKey(occurredAt);

  return database.transaction(
    'rw',
    [database.accounts, database.categories, database.transactions, database.expenses],
    async () => {
      const account = await database.accounts.get(input.accountId);
      if (!account || account.isDeleted) throw new Error('Payment account not found.');

      const category = await database.categories.get(input.categoryId);
      if (!category || category.isDeleted || category.kind !== 'expense') {
        throw new Error('Expense category not found.');
      }

      const now = new Date().toISOString();
      const txId = generateId();
      const expenseId = generateId();

      const transaction: LedgerTransaction = {
        id: txId,
        type: 'expense',
        amountKobo: input.amountKobo,
        accountId: input.accountId,
        description: input.description.trim(),
        effectiveDate,
        effectiveTime,
        occurredAt,
        linkedEntityType: 'expense',
        linkedEntityId: expenseId,
        ...makeSyncFields(now),
      };

      const expense: ExpenseMeta = {
        id: expenseId,
        transactionId: txId,
        categoryId: category.id,
        categoryNameSnapshot: category.name,
        linkedEarningDate: input.linkedEarningDate,
        effectiveDate,
        ...makeSyncFields(now),
      };

      await database.transactions.add(transaction);
      await database.expenses.add(expense);

      return { transaction, expense };
    },
  );
}

export async function recordTransfer(
  database: WashLogDB,
  input: {
    amountKobo: number;
    fromAccountId: string;
    toAccountId: string;
    description?: string;
    effectiveDate?: string;
    effectiveTime?: string;
    occurredAt?: string;
  },
): Promise<LedgerTransaction> {
  assertPositiveKobo(input.amountKobo, 'Transfer amount');
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Source and destination accounts must be different.');
  }

  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const effectiveDate = input.effectiveDate ?? getLagosDateKey(occurredAt);
  const effectiveTime = input.effectiveTime ?? getLagosTimeKey(occurredAt);

  return database.transaction('rw', [database.accounts, database.transactions], async () => {
    const from = await database.accounts.get(input.fromAccountId);
    const to = await database.accounts.get(input.toAccountId);
    if (!from || from.isDeleted) throw new Error('Source account not found.');
    if (!to || to.isDeleted) throw new Error('Destination account not found.');

    const tx: LedgerTransaction = {
      id: generateId(),
      type: 'transfer',
      amountKobo: input.amountKobo,
      fromAccountId: from.id,
      toAccountId: to.id,
      description: input.description?.trim() || `Transfer from ${from.name} to ${to.name}`,
      effectiveDate,
      effectiveTime,
      occurredAt,
      ...makeSyncFields(new Date().toISOString()),
    };

    await database.transactions.add(tx);
    return tx;
  });
}

export async function recordSavings(
  database: WashLogDB,
  input: {
    amountKobo: number;
    fromAccountId?: string;
    savingsAccountId?: string;
    description?: string;
    effectiveDate?: string;
    occurredAt?: string;
  },
): Promise<LedgerTransaction> {
  return recordTransfer(database, {
    amountKobo: input.amountKobo,
    fromAccountId: input.fromAccountId ?? DEFAULT_ACCOUNT_IDS.cash,
    toAccountId: input.savingsAccountId ?? DEFAULT_ACCOUNT_IDS.savings,
    description: input.description ?? 'Daily savings transfer',
    effectiveDate: input.effectiveDate,
    occurredAt: input.occurredAt,
  });
}

export async function recordReconciliation(
  database: WashLogDB,
  input: {
    accountId: string;
    actualKobo: number;
    effectiveDate?: string;
    recordAdjustment?: boolean;
    adjustmentReason?: string;
  },
): Promise<{ reconciliation: Reconciliation; adjustmentTransaction?: LedgerTransaction }> {
  const now = new Date().toISOString();
  const effectiveDate = input.effectiveDate ?? getLagosDateKey(now);

  return database.transaction(
    'rw',
    [database.accounts, database.transactions, database.reconciliations],
    async () => {
      const account = await database.accounts.get(input.accountId);
      if (!account || account.isDeleted) throw new Error('Account not found.');

      const allTx = await database.transactions.toArray();
      const expectedKobo = calculateAccountBalanceKobo(input.accountId, allTx, effectiveDate);
      const check = evaluateReconciliation(expectedKobo, input.actualKobo);

      let adjustmentTransaction: LedgerTransaction | undefined;
      const reconciliationId = generateId();

      if (input.recordAdjustment && check.differenceKobo !== 0) {
        const reason = input.adjustmentReason?.trim();
        if (!reason) {
          throw new Error('A reason is required to record a reconciliation adjustment.');
        }

        adjustmentTransaction = {
          id: generateId(),
          type: 'adjustment',
          amountKobo: check.differenceKobo,
          accountId: input.accountId,
          description: `Reconciliation adjustment: ${reason}`,
          effectiveDate,
          effectiveTime: getLagosTimeKey(now),
          occurredAt: now,
          linkedEntityType: 'reconciliation',
          linkedEntityId: reconciliationId,
          note: reason,
          ...makeSyncFields(now),
        };
        await database.transactions.add(adjustmentTransaction);
      }

      const reconciliation: Reconciliation = {
        id: reconciliationId,
        accountId: input.accountId,
        effectiveDate,
        expectedKobo: check.expectedKobo,
        actualKobo: check.actualKobo,
        differenceKobo: check.differenceKobo,
        status: check.status,
        reason: input.adjustmentReason?.trim() || undefined,
        adjustmentTransactionId: adjustmentTransaction?.id,
        ...makeSyncFields(now),
      };

      await database.reconciliations.add(reconciliation);
      return { reconciliation, adjustmentTransaction };
    },
  );
}

export async function getPeriodSummary(
  database: WashLogDB,
  range?: DateRange,
): Promise<PeriodSummary> {
  const [accounts, transactions, carWashes, allocations] = await Promise.all([
    database.accounts.toArray(),
    database.transactions.toArray(),
    database.car_washes.toArray(),
    database.allocations.toArray(),
  ]);

  return calculatePeriodSummary({ accounts, transactions, carWashes, allocations, range });
}