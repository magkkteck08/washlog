import { getLagosDateKey, isValidDateKey } from '@/lib/dates';
import type { WashLogDB } from '@/lib/db';
import { generateId } from '@/lib/ids';
import { assertNonNegativeKobo, assertPositiveKobo } from '@/lib/money';
import type {
  Category,
  CategoryKind,
  LedgerTransaction,
  SavingsGoal,
} from '@/lib/types';

export interface SavingsConsistencyStats {
  startDate: string | null;
  totalDays: number;
  daysSaved: number;
  daysMetMin: number;
  daysMetPreferred: number;
  currentMinStreak: number;
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export async function addCustomCategory(
  database: WashLogDB,
  input: { name: string; description?: string; kind?: CategoryKind },
): Promise<Category> {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Enter a category name.');
  }
  const kind = input.kind ?? 'expense';
  const now = new Date().toISOString();

  return database.transaction('rw', [database.categories], async () => {
    const existing = await database.categories.where('kind').equals(kind).toArray();
    const duplicate = existing.find(
      (cat) => !cat.isDeleted && cat.name.toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`Category "${cleanName}" already exists.`);
    }

    const category: Category = {
      id: generateId(),
      kind,
      name: cleanName,
      description: input.description?.trim() || undefined,
      isDefault: false,
      isActive: true,
      syncStatus: 'pending',
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    await database.categories.add(category);
    return category;
  });
}

export async function updateSavingsEntry(
  database: WashLogDB,
  input: {
    transactionId: string;
    amountKobo: number;
    fromAccountId: string;
    effectiveDate: string;
    description?: string;
  },
): Promise<LedgerTransaction> {
  assertPositiveKobo(input.amountKobo, 'Savings amount');
  if (!isValidDateKey(input.effectiveDate)) {
    throw new Error('Select a valid date.');
  }

  return database.transaction('rw', [database.accounts, database.transactions], async () => {
    const existing = await database.transactions.get(input.transactionId);
    if (!existing || existing.isDeleted || existing.type !== 'transfer') {
      throw new Error('Savings transfer entry not found.');
    }
    const toAcc = existing.toAccountId ? await database.accounts.get(existing.toAccountId) : undefined;
    if (!toAcc || toAcc.type !== 'savings') {
      throw new Error('Only transfers into a savings account can be edited here.');
    }

    const fromAcc = await database.accounts.get(input.fromAccountId);
    if (!fromAcc || fromAcc.isDeleted) {
      throw new Error('Source account not found.');
    }
    if (fromAcc.id === toAcc.id) {
      throw new Error('Source account cannot be the same as the savings account.');
    }

    const updated: LedgerTransaction = {
      ...existing,
      amountKobo: input.amountKobo,
      fromAccountId: input.fromAccountId,
      effectiveDate: input.effectiveDate,
      description: input.description?.trim() || existing.description,
      version: existing.version + 1,
      syncStatus: 'pending',
      updatedAt: new Date().toISOString(),
    };

    await database.transactions.put(updated);
    return updated;
  });
}

export async function updateSavingsGoal(
  database: WashLogDB,
  input: {
    minDailyKobo: number;
    preferredDailyKobo: number;
    effectiveFrom?: string;
  },
): Promise<SavingsGoal> {
  assertNonNegativeKobo(input.minDailyKobo, 'Minimum daily target');
  assertPositiveKobo(input.preferredDailyKobo, 'Preferred daily target');
  if (input.preferredDailyKobo < input.minDailyKobo) {
    throw new Error('Preferred target must be greater than or equal to the minimum target.');
  }

  const now = new Date().toISOString();
  const effectiveFrom = input.effectiveFrom ?? getLagosDateKey(now);

  return database.transaction('rw', [database.savings_goals], async () => {
    const all = await database.savings_goals.toArray();
    const sameDay = all.find(
      (g) => !g.isDeleted && g.isActive && g.effectiveFrom === effectiveFrom,
    );

    if (sameDay) {
      const updated: SavingsGoal = {
        ...sameDay,
        minDailyKobo: input.minDailyKobo,
        preferredDailyKobo: input.preferredDailyKobo,
        version: sameDay.version + 1,
        syncStatus: 'pending',
        updatedAt: now,
      };
      await database.savings_goals.put(updated);
      return updated;
    }

    const goal: SavingsGoal = {
      id: generateId(),
      minDailyKobo: input.minDailyKobo,
      preferredDailyKobo: input.preferredDailyKobo,
      effectiveFrom,
      isActive: true,
      syncStatus: 'pending',
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };
    await database.savings_goals.add(goal);
    return goal;
  });
}

export function getActiveGoalForDate(
  goals: SavingsGoal[],
  dateKey: string,
): { minDailyKobo: number; preferredDailyKobo: number } {
  const active = goals
    .filter((g) => !g.isDeleted && g.isActive)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  const matched = active.find((g) => g.effectiveFrom <= dateKey) ?? active[active.length - 1];
  return {
    minDailyKobo: matched?.minDailyKobo ?? 100_000,
    preferredDailyKobo: matched?.preferredDailyKobo ?? 150_000,
  };
}

export function computeSavingsConsistency(params: {
  savingsAccountIds: Set<string>;
  transactions: LedgerTransaction[];
  goals: SavingsGoal[];
  today: string;
}): SavingsConsistencyStats {
  const { savingsAccountIds, transactions, goals, today } = params;

  const dailyNet = new Map<string, number>();
  let earliestDate: string | null = null;

  for (const tx of transactions) {
    if (tx.isDeleted) continue;
    if (tx.effectiveDate <= today && (!earliestDate || tx.effectiveDate < earliestDate)) {
      earliestDate = tx.effectiveDate;
    }

    if (tx.type === 'expense') {
      if (tx.accountId && savingsAccountIds.has(tx.accountId)) {
        dailyNet.set(tx.effectiveDate, (dailyNet.get(tx.effectiveDate) ?? 0) - tx.amountKobo);
      }
      continue;
    }

    if (tx.type !== 'transfer') continue;
    const fromSavings = tx.fromAccountId ? savingsAccountIds.has(tx.fromAccountId) : false;
    const toSavings = tx.toAccountId ? savingsAccountIds.has(tx.toAccountId) : false;

    if (!fromSavings && toSavings) {
      dailyNet.set(tx.effectiveDate, (dailyNet.get(tx.effectiveDate) ?? 0) + tx.amountKobo);
    } else if (fromSavings && !toSavings) {
      dailyNet.set(tx.effectiveDate, (dailyNet.get(tx.effectiveDate) ?? 0) - tx.amountKobo);
    }
  }

  if (!earliestDate) {
    return {
      startDate: null,
      totalDays: 0,
      daysSaved: 0,
      daysMetMin: 0,
      daysMetPreferred: 0,
      currentMinStreak: 0,
    };
  }

  let totalDays = 0;
  let daysSaved = 0;
  let daysMetMin = 0;
  let daysMetPreferred = 0;

  let cursor = earliestDate;
  while (cursor <= today) {
    totalDays += 1;
    const saved = dailyNet.get(cursor) ?? 0;
    const goal = getActiveGoalForDate(goals, cursor);
    if (saved > 0) daysSaved += 1;
    if (saved >= goal.minDailyKobo) daysMetMin += 1;
    if (saved >= goal.preferredDailyKobo) daysMetPreferred += 1;
    cursor = addDays(cursor, 1);
  }

  let currentMinStreak = 0;
  let streakCursor = today;
  while (streakCursor >= earliestDate) {
    const saved = dailyNet.get(streakCursor) ?? 0;
    const goal = getActiveGoalForDate(goals, streakCursor);
    if (saved >= goal.minDailyKobo) {
      currentMinStreak += 1;
      streakCursor = addDays(streakCursor, -1);
    } else {
      break;
    }
  }

  return {
    startDate: earliestDate,
    totalDays,
    daysSaved,
    daysMetMin,
    daysMetPreferred,
    currentMinStreak,
  };
}