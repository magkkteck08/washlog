import { allocateByPercentage } from '@/lib/allocation';
import { db } from '@/lib/db';
import type { CarWash, LedgerTransaction } from '@/lib/types';

const TX_LINK_KEYS = [
  'carWashId',
  'sourceId',
  'referenceId',
  'relatedId',
  'linkedCarWashId',
  'sourceEntityId',
];

const CW_LINK_KEYS = [
  'personalTransactionId',
  'incomeTransactionId',
  'transactionId',
  'ledgerTransactionId',
];

function nextVersion(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value + 1 : 2;
}

function toOccurredIso(effectiveDate: string, effectiveTime: string, fallback: string): string {
  const parsed = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fallback;
}

export function findLinkedCarWashTransaction(
  cw: CarWash,
  transactions: LedgerTransaction[],
): LedgerTransaction | null {
  const rawCw = cw as unknown as Record<string, unknown>;
  for (const key of CW_LINK_KEYS) {
    const val = rawCw[key];
    if (typeof val === 'string' && val) {
      const hit = transactions.find((t) => !t.isDeleted && t.id === val);
      if (hit) return hit;
    }
  }

  for (const tx of transactions) {
    if (tx.isDeleted) continue;
    const rawTx = tx as unknown as Record<string, unknown>;
    for (const key of TX_LINK_KEYS) {
      if (rawTx[key] === cw.id) return tx;
    }
    const meta = rawTx.meta;
    if (meta && typeof meta === 'object' && (meta as Record<string, unknown>).carWashId === cw.id) {
      return tx;
    }
  }

  return null;
}

export function isTransactionLinkedToCarWash(
  tx: LedgerTransaction,
  carWashes: CarWash[],
): boolean {
  const rawTx = tx as unknown as Record<string, unknown>;
  for (const key of TX_LINK_KEYS) {
    const val = rawTx[key];
    if (typeof val === 'string' && carWashes.some((cw) => !cw.isDeleted && cw.id === val)) {
      return true;
    }
  }
  const meta = rawTx.meta;
  if (meta && typeof meta === 'object') {
    const cwId = (meta as Record<string, unknown>).carWashId;
    if (typeof cwId === 'string' && carWashes.some((cw) => !cw.isDeleted && cw.id === cwId)) {
      return true;
    }
  }
  for (const cw of carWashes) {
    if (cw.isDeleted) continue;
    const rawCw = cw as unknown as Record<string, unknown>;
    for (const key of CW_LINK_KEYS) {
      if (rawCw[key] === tx.id) return true;
    }
  }
  return false;
}

export async function softDeleteCarWashEntry(carWashId: string): Promise<void> {
  const now = new Date().toISOString();

  await db.transaction('rw', [db.car_washes, db.allocations, db.transactions], async () => {
    const cw = await db.car_washes.get(carWashId);
    if (!cw || cw.isDeleted) throw new Error('Car wash not found or already deleted.');

    const allAllocs = await db.allocations.toArray();
    const washAllocs = allAllocs.filter((a) => !a.isDeleted && a.carWashId === carWashId);
    const personalAmt = washAllocs
      .filter((a) => a.role === 'personal')
      .reduce((sum, a) => sum + a.amountKobo, 0);

    const allTx = await db.transactions.toArray();
    const linkedTx = findLinkedCarWashTransaction(cw, allTx);

    if (personalAmt > 0 && !linkedTx) {
      throw new Error(
        'Could not locate the linked personal income transaction. Nothing was deleted to protect your balances.',
      );
    }

    await db.car_washes.put({
      ...cw,
      isDeleted: true,
      syncStatus: 'pending',
      version: nextVersion(cw.version),
      updatedAt: now,
    });

    for (const alloc of washAllocs) {
      await db.allocations.put({
        ...alloc,
        isDeleted: true,
        syncStatus: 'pending',
        version: nextVersion(alloc.version),
        updatedAt: now,
      });
    }

    if (linkedTx) {
      await db.transactions.put({
        ...linkedTx,
        isDeleted: true,
        syncStatus: 'pending',
        version: nextVersion(linkedTx.version),
        updatedAt: now,
      });
    }
  });
}

export interface UpdateCarWashInput {
  carWashId: string;
  vehicle: string;
  vehicleModel?: string;
  registration?: string;
  serviceType: string;
  totalAmountKobo: number;
  receivingAccountId?: string;
  customer?: string;
  notes?: string;
  effectiveDate: string;
  effectiveTime: string;
}

export async function updateCarWashEntry(input: UpdateCarWashInput): Promise<void> {
  const vehicle = input.vehicle.trim();
  const serviceType = input.serviceType.trim();
  if (!vehicle) throw new Error('Vehicle cannot be empty.');
  if (!serviceType) throw new Error('Service type cannot be empty.');
  if (!Number.isFinite(input.totalAmountKobo) || input.totalAmountKobo <= 0) {
    throw new Error('Amount paid must be greater than \u20A60.');
  }

  const now = new Date().toISOString();

  await db.transaction('rw', [db.car_washes, db.allocations, db.transactions], async () => {
    const cw = await db.car_washes.get(input.carWashId);
    if (!cw || cw.isDeleted) throw new Error('Car wash not found.');

    const allAllocs = await db.allocations.toArray();
    const washAllocs = allAllocs.filter((a) => !a.isDeleted && a.carWashId === cw.id);
    if (washAllocs.length === 0) {
      throw new Error('No allocation rows found for this car wash.');
    }

    const computed = allocateByPercentage(
      input.totalAmountKobo,
      washAllocs.map((a) => ({
        role: a.role,
        label: a.label,
        percentage: a.percentageSnapshot,
      })),
    );

    const personalComputed = computed.find((c) => c.role === 'personal')?.amountKobo ?? 0;
    const allTx = await db.transactions.toArray();
    const linkedTx = findLinkedCarWashTransaction(cw, allTx);

    if (personalComputed > 0 && !linkedTx) {
      throw new Error(
        'Could not locate the linked personal income transaction. Edit cancelled to protect your balances.',
      );
    }

    const occurredAt = toOccurredIso(input.effectiveDate, input.effectiveTime, cw.occurredAt);

    await db.car_washes.put({
      ...cw,
      vehicle,
      vehicleModel: input.vehicleModel?.trim() || undefined,
      registration: input.registration?.trim() || undefined,
      serviceType,
      totalAmountKobo: input.totalAmountKobo,
      customer: input.customer?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      effectiveDate: input.effectiveDate,
      effectiveTime: input.effectiveTime,
      occurredAt,
      syncStatus: 'pending',
      version: nextVersion(cw.version),
      updatedAt: now,
    });

    for (const alloc of washAllocs) {
      const nextItem = computed.find((c) => c.role === alloc.role && c.label === alloc.label);
      if (!nextItem) continue;
      await db.allocations.put({
        ...alloc,
        amountKobo: nextItem.amountKobo,
        syncStatus: 'pending',
        version: nextVersion(alloc.version),
        updatedAt: now,
      });
    }

    if (linkedTx) {
      await db.transactions.put({
        ...linkedTx,
        amountKobo: personalComputed,
        accountId: input.receivingAccountId || linkedTx.accountId,
        description: `Car wash: ${vehicle} (${serviceType})`,
        effectiveDate: input.effectiveDate,
        effectiveTime: input.effectiveTime,
        occurredAt,
        syncStatus: 'pending',
        version: nextVersion(linkedTx.version),
        updatedAt: now,
      });
    }
  });
}

export interface UpdateTransactionInput {
  transactionId: string;
  description: string;
  amountKobo: number;
  effectiveDate: string;
  effectiveTime: string;
  accountId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  categoryName?: string;
}

export async function updateLedgerTransactionEntry(input: UpdateTransactionInput): Promise<void> {
  const description = input.description.trim();
  if (!description) throw new Error('Description cannot be empty.');
  if (!Number.isFinite(input.amountKobo) || input.amountKobo === 0) {
    throw new Error('Amount cannot be zero.');
  }

  const now = new Date().toISOString();

  await db.transaction('rw', [db.transactions, db.expenses, db.car_washes], async () => {
    const tx = await db.transactions.get(input.transactionId);
    if (!tx || tx.isDeleted) throw new Error('Transaction not found.');

    const allWashes = await db.car_washes.toArray();
    if (isTransactionLinkedToCarWash(tx, allWashes)) {
      throw new Error('This entry is linked to a car wash. Edit it from WorkLog instead.');
    }

    if (tx.type !== 'adjustment' && input.amountKobo <= 0) {
      throw new Error('Amount must be greater than \u20A60.');
    }

    if (tx.type === 'transfer') {
      if (!input.fromAccountId || !input.toAccountId) {
        throw new Error('Select both source and destination accounts.');
      }
      if (input.fromAccountId === input.toAccountId) {
        throw new Error('Transfer accounts must be different.');
      }
    }

    const occurredAt = toOccurredIso(input.effectiveDate, input.effectiveTime, tx.occurredAt);

    await db.transactions.put({
      ...tx,
      description,
      amountKobo: input.amountKobo,
      effectiveDate: input.effectiveDate,
      effectiveTime: input.effectiveTime,
      occurredAt,
      accountId: tx.type === 'transfer' ? tx.accountId : input.accountId || tx.accountId,
      fromAccountId: tx.type === 'transfer' ? input.fromAccountId : tx.fromAccountId,
      toAccountId: tx.type === 'transfer' ? input.toAccountId : tx.toAccountId,
      syncStatus: 'pending',
      version: nextVersion(tx.version),
      updatedAt: now,
    });

    if (tx.type === 'expense' && input.categoryName !== undefined) {
      const cleanCat = input.categoryName.trim() || 'Uncategorized';
      const allMeta = await db.expenses.toArray();
      const meta = allMeta.find((m) => !m.isDeleted && m.transactionId === tx.id);
      if (meta) {
        await db.expenses.put({
          ...meta,
          categoryNameSnapshot: cleanCat,
          syncStatus: 'pending',
          version: nextVersion(meta.version),
          updatedAt: now,
        });
      }
    }
  });
}

export async function softDeleteLedgerTransactionEntry(transactionId: string): Promise<void> {
  const now = new Date().toISOString();

  await db.transaction('rw', [db.transactions, db.expenses, db.car_washes], async () => {
    const tx = await db.transactions.get(transactionId);
    if (!tx || tx.isDeleted) throw new Error('Transaction not found or already deleted.');

    const allWashes = await db.car_washes.toArray();
    if (isTransactionLinkedToCarWash(tx, allWashes)) {
      throw new Error('This entry is linked to a car wash. Delete it from WorkLog instead.');
    }

    await db.transactions.put({
      ...tx,
      isDeleted: true,
      syncStatus: 'pending',
      version: nextVersion(tx.version),
      updatedAt: now,
    });

    const allMeta = await db.expenses.toArray();
    const meta = allMeta.find((m) => !m.isDeleted && m.transactionId === tx.id);
    if (meta) {
      await db.expenses.put({
        ...meta,
        isDeleted: true,
        syncStatus: 'pending',
        version: nextVersion(meta.version),
        updatedAt: now,
      });
    }
  });
}