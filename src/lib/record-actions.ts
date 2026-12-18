import { allocateByPercentage } from '@/lib/allocation';
import { db } from '@/lib/db';
import type { Allocation, CarWash, LedgerTransaction } from '@/lib/types';

function nextVersion(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value + 1 : 2;
}

function parseMs(iso: unknown): number {
  if (typeof iso !== 'string' || !iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function toOccurredIso(effectiveDate: string, effectiveTime: string, fallback: string): string {
  const timePart = (effectiveTime || '00:00').trim();
  const cleanTime = /^\d{2}:\d{2}:\d{2}$/.test(timePart)
    ? timePart
    : /^\d{2}:\d{2}$/.test(timePart)
      ? `${timePart}:00`
      : '00:00:00';
  const parsed = new Date(`${effectiveDate}T${cleanTime}+01:00`);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fallback;
}

function collectRefStrings(obj: unknown): Set<string> {
  const refs = new Set<string>();
  if (!obj || typeof obj !== 'object') return refs;
  const rec = obj as Record<string, unknown>;
  for (const [key, val] of Object.entries(rec)) {
    if (key === 'id') continue;
    if (typeof val === 'string' && val.length >= 6 && !/\s/.test(val)) {
      refs.add(val);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string' && item.length >= 6 && !/\s/.test(item)) {
          refs.add(item);
        }
      }
    } else if (val && typeof val === 'object') {
      for (const nested of Object.values(val as Record<string, unknown>)) {
        if (typeof nested === 'string' && nested.length >= 6 && !/\s/.test(nested)) {
          refs.add(nested);
        }
      }
    }
  }
  return refs;
}

function txBelongsToAnyWash(
  tx: LedgerTransaction,
  otherWashIds: Set<string>,
  otherAllocIds: Set<string>,
): boolean {
  if (otherWashIds.size === 0 && otherAllocIds.size === 0) return false;
  const refs = collectRefStrings(tx);
  for (const ref of refs) {
    if (otherWashIds.has(ref) || otherAllocIds.has(ref)) return true;
  }
  return false;
}

export function findLinkedCarWashTransaction(
  cw: CarWash,
  transactions: LedgerTransaction[],
  washAllocs: Allocation[] = [],
  options?: {
    includeDeleted?: boolean;
    personalAmountKobo?: number;
    allCarWashes?: CarWash[];
    allAllocations?: Allocation[];
  },
): LedgerTransaction | null {
  const pool = options?.includeDeleted
    ? transactions
    : transactions.filter((t) => !t.isDeleted);

  const relevantAllocs =
    washAllocs.length > 0
      ? washAllocs
      : (options?.allAllocations ?? []).filter((a) => a.carWashId === cw.id);

  const activePersonal =
    options?.personalAmountKobo ??
    relevantAllocs
      .filter((a) => !a.isDeleted && a.role === 'personal')
      .reduce((sum, a) => sum + a.amountKobo, 0);

  const targetPersonal =
    activePersonal > 0
      ? activePersonal
      : relevantAllocs
          .filter((a) => a.role === 'personal')
          .reduce((sum, a) => sum + a.amountKobo, 0);

  const allocIds = new Set(relevantAllocs.map((a) => a.id));
  const forwardRefs = new Set<string>();
  for (const r of collectRefStrings(cw)) forwardRefs.add(r);
  for (const alloc of relevantAllocs) {
    for (const r of collectRefStrings(alloc)) forwardRefs.add(r);
  }

  // 1. Exact ID-based match in either direction across wash, allocations, and transaction
  const idMatches = pool.filter((tx) => {
    if (tx.type === 'expense' || tx.type === 'transfer') return false;
    if (forwardRefs.has(tx.id)) return true;
    const txRefs = collectRefStrings(tx);
    if (txRefs.has(cw.id)) return true;
    for (const allocId of allocIds) {
      if (txRefs.has(allocId)) return true;
    }
    return false;
  });

  if (idMatches.length === 1) return idMatches[0];
  if (idMatches.length > 1) {
    const ranked = [...idMatches].sort((a, b) => {
      const aActive = a.isDeleted ? 1 : 0;
      const bActive = b.isDeleted ? 1 : 0;
      if (aActive !== bActive) return aActive - bActive;

      const aAmt = a.amountKobo === targetPersonal ? 0 : 1;
      const bAmt = b.amountKobo === targetPersonal ? 0 : 1;
      if (aAmt !== bAmt) return aAmt - bAmt;

      const aInc = String(a.type).includes('income') ? 0 : 1;
      const bInc = String(b.type).includes('income') ? 0 : 1;
      return aInc - bInc;
    });
    return ranked[0];
  }

  // 2. Safe unique fallback when no ID key matched (same date + exact personal amount + created together)
  if (targetPersonal <= 0) return null;

  const otherWashIds = new Set(
    (options?.allCarWashes ?? [])
      .filter((w) => w.id !== cw.id && !w.isDeleted)
      .map((w) => w.id),
  );
  const otherAllocIds = new Set(
    (options?.allAllocations ?? [])
      .filter((a) => a.carWashId !== cw.id && !a.isDeleted)
      .map((a) => a.id),
  );

  const cwCreatedMs = parseMs(cw.createdAt);
  const vehicleLower = cw.vehicle.trim().toLowerCase();

  const candidates = pool.filter((tx) => {
    if (tx.type === 'expense' || tx.type === 'transfer' || tx.type === 'adjustment') {
      return false;
    }
    if (tx.amountKobo !== targetPersonal) return false;
    if (tx.effectiveDate !== cw.effectiveDate) return false;
    if (txBelongsToAnyWash(tx, otherWashIds, otherAllocIds)) return false;

    const txCreatedMs = parseMs(tx.createdAt);
    const createdDelta =
      cwCreatedMs > 0 && txCreatedMs > 0 ? Math.abs(txCreatedMs - cwCreatedMs) : Infinity;
    const descLower = (tx.description ?? '').toLowerCase();
    const sameTime = Boolean(tx.effectiveTime && cw.effectiveTime && tx.effectiveTime === cw.effectiveTime);
    const descMatches =
      (vehicleLower.length > 0 && descLower.includes(vehicleLower)) ||
      descLower.includes('wash');

    return createdDelta <= 15000 || (sameTime && descMatches);
  });

  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1 && cwCreatedMs > 0) {
    const byDelta = candidates
      .map((tx) => ({ tx, delta: Math.abs(parseMs(tx.createdAt) - cwCreatedMs) }))
      .sort((a, b) => a.delta - b.delta);
    if (byDelta[0].delta <= 5000 && byDelta[0].delta < byDelta[1].delta) {
      return byDelta[0].tx;
    }
  }

  return null;
}

export function isTransactionLinkedToCarWash(
  tx: LedgerTransaction,
  carWashes: CarWash[],
  allocations: Allocation[] = [],
): boolean {
  if (tx.type === 'expense' || tx.type === 'transfer') return false;
  const txRefs = collectRefStrings(tx);
  const activeWashes = carWashes.filter((cw) => !cw.isDeleted);
  const activeWashIds = new Set(activeWashes.map((cw) => cw.id));

  for (const cw of activeWashes) {
    if (txRefs.has(cw.id)) return true;
    if (collectRefStrings(cw).has(tx.id)) return true;
  }

  for (const alloc of allocations) {
    if (alloc.isDeleted || !activeWashIds.has(alloc.carWashId)) continue;
    if (txRefs.has(alloc.id)) return true;
    if (collectRefStrings(alloc).has(tx.id)) return true;
  }

  return false;
}

function recomputeAllocationAmounts(
  totalAmountKobo: number,
  oldTotalKobo: number,
  washAllocs: Allocation[],
): Array<{ alloc: Allocation; amountKobo: number }> {
  if (totalAmountKobo === oldTotalKobo) {
    return washAllocs.map((alloc) => ({ alloc, amountKobo: alloc.amountKobo }));
  }

  const pctSum = washAllocs.reduce((sum, a) => sum + a.percentageSnapshot, 0);
  if (Math.abs(pctSum - 100) < 0.001) {
    const computed = allocateByPercentage(
      totalAmountKobo,
      washAllocs.map((a) => ({
        role: a.role,
        label: a.label,
        percentage: a.percentageSnapshot,
      })),
    );
    return washAllocs.map((alloc, idx) => ({
      alloc,
      amountKobo: computed[idx]?.amountKobo ?? alloc.amountKobo,
    }));
  }

  const weightSum = pctSum > 0 ? pctSum : washAllocs.reduce((sum, a) => sum + a.amountKobo, 0);
  if (weightSum <= 0) {
    throw new Error('Cannot recalculate allocations without valid percentages or amounts.');
  }

  let assigned = 0;
  return washAllocs.map((alloc, idx) => {
    if (idx === washAllocs.length - 1) {
      return { alloc, amountKobo: totalAmountKobo - assigned };
    }
    const weight = pctSum > 0 ? alloc.percentageSnapshot : alloc.amountKobo;
    const share = Math.floor((totalAmountKobo * weight) / weightSum);
    assigned += share;
    return { alloc, amountKobo: share };
  });
}

export async function softDeleteCarWashEntry(
  carWashId: string,
  options?: { allowMissingLinkedTx?: boolean },
): Promise<{ removedLinkedTx: boolean }> {
  const now = new Date().toISOString();
  let removedLinkedTx = false;

  await db.transaction('rw', [db.car_washes, db.allocations, db.transactions], async () => {
    const cw = await db.car_washes.get(carWashId);
    if (!cw || cw.isDeleted) throw new Error('Car wash not found or already deleted.');

    const [allWashes, allAllocs, allTx] = await Promise.all([
      db.car_washes.toArray(),
      db.allocations.toArray(),
      db.transactions.toArray(),
    ]);

    const washAllocs = allAllocs.filter((a) => !a.isDeleted && a.carWashId === carWashId);
    const personalAmt = washAllocs
      .filter((a) => a.role === 'personal')
      .reduce((sum, a) => sum + a.amountKobo, 0);

    const activeLinkedTx = findLinkedCarWashTransaction(cw, allTx, washAllocs, {
      personalAmountKobo: personalAmt,
      allCarWashes: allWashes,
      allAllocations: allAllocs,
    });

    const alreadyDeletedTx = !activeLinkedTx
      ? findLinkedCarWashTransaction(cw, allTx, washAllocs, {
          includeDeleted: true,
          personalAmountKobo: personalAmt,
          allCarWashes: allWashes,
          allAllocations: allAllocs,
        })
      : null;

    if (personalAmt > 0 && !activeLinkedTx && !alreadyDeletedTx && !options?.allowMissingLinkedTx) {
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

    if (activeLinkedTx) {
      await db.transactions.put({
        ...activeLinkedTx,
        isDeleted: true,
        syncStatus: 'pending',
        version: nextVersion(activeLinkedTx.version),
        updatedAt: now,
      });
      removedLinkedTx = true;
    }
  });

  return { removedLinkedTx };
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
  allowMissingLinkedTx?: boolean;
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

    const [allWashes, allAllocs, allTx] = await Promise.all([
      db.car_washes.toArray(),
      db.allocations.toArray(),
      db.transactions.toArray(),
    ]);

    const washAllocs = allAllocs.filter((a) => !a.isDeleted && a.carWashId === cw.id);
    if (washAllocs.length === 0) {
      throw new Error('No allocation rows found for this car wash.');
    }

    const oldPersonalAmt = washAllocs
      .filter((a) => a.role === 'personal')
      .reduce((sum, a) => sum + a.amountKobo, 0);

    const nextAllocs = recomputeAllocationAmounts(input.totalAmountKobo, cw.totalAmountKobo, washAllocs);
    const personalComputed = nextAllocs
      .filter((item) => item.alloc.role === 'personal')
      .reduce((sum, item) => sum + item.amountKobo, 0);

    const linkedTx = findLinkedCarWashTransaction(cw, allTx, washAllocs, {
      personalAmountKobo: oldPersonalAmt > 0 ? oldPersonalAmt : personalComputed,
      allCarWashes: allWashes,
      allAllocations: allAllocs,
    });

    if ((oldPersonalAmt > 0 || personalComputed > 0) && !linkedTx && !input.allowMissingLinkedTx) {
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

    for (const { alloc, amountKobo } of nextAllocs) {
      await db.allocations.put({
        ...alloc,
        amountKobo,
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

  await db.transaction(
    'rw',
    [db.transactions, db.expenses, db.car_washes, db.allocations],
    async () => {
      const tx = await db.transactions.get(input.transactionId);
      if (!tx || tx.isDeleted) throw new Error('Transaction not found.');

      const [allWashes, allAllocs] = await Promise.all([
        db.car_washes.toArray(),
        db.allocations.toArray(),
      ]);

      if (isTransactionLinkedToCarWash(tx, allWashes, allAllocs)) {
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
    },
  );
}

export async function softDeleteLedgerTransactionEntry(transactionId: string): Promise<void> {
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [db.transactions, db.expenses, db.car_washes, db.allocations],
    async () => {
      const tx = await db.transactions.get(transactionId);
      if (!tx || tx.isDeleted) throw new Error('Transaction not found or already deleted.');

      const [allWashes, allAllocs] = await Promise.all([
        db.car_washes.toArray(),
        db.allocations.toArray(),
      ]);

      if (isTransactionLinkedToCarWash(tx, allWashes, allAllocs)) {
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
    },
  );
}