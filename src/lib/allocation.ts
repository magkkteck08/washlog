import { assertNonNegativeKobo, assertPositiveKobo } from '@/lib/money';
import type { AllocationLineInput, AllocationRole } from '@/lib/types';

export interface ComputedAllocation {
  role: AllocationRole;
  label: string;
  amountKobo: number;
  percentageSnapshot: number;
}

export interface FixedAllocationInput {
  role: AllocationRole;
  label: string;
  amountKobo: number;
}

/**
 * Splits totalAmountKobo by percentage using the Largest Remainder Method
 * so integer kobo allocations always sum exactly to totalAmountKobo.
 */
export function allocateByPercentage(
  totalAmountKobo: number,
  splits: AllocationLineInput[],
): ComputedAllocation[] {
  assertPositiveKobo(totalAmountKobo, 'Transaction amount');

  if (splits.length === 0) {
    throw new Error('At least one allocation split is required.');
  }

  let percentageTotal = 0;
  for (const split of splits) {
    if (!Number.isFinite(split.percentage) || split.percentage < 0 || split.percentage > 100) {
      throw new Error(`Invalid percentage for "${split.label}": ${split.percentage}`);
    }
    percentageTotal += split.percentage;
  }

  if (Math.abs(percentageTotal - 100) > 0.001) {
    throw new Error(
      `Allocation percentages must total 100%. Got ${percentageTotal.toFixed(4)}%.`,
    );
  }

  const working = splits.map((split, index) => {
    const exact = (totalAmountKobo * split.percentage) / 100;
    const floored = Math.floor(exact);
    return {
      index,
      role: split.role,
      label: split.label,
      amountKobo: floored,
      fraction: exact - floored,
      percentageSnapshot: Number(split.percentage.toFixed(4)),
    };
  });

  const flooredSum = working.reduce((sum, item) => sum + item.amountKobo, 0);
  let remainder = totalAmountKobo - flooredSum;

  const byRemainder = [...working].sort((a, b) => {
    if (b.fraction !== a.fraction) return b.fraction - a.fraction;
    return a.index - b.index;
  });

  for (let i = 0; i < byRemainder.length && remainder > 0; i++) {
    byRemainder[i].amountKobo += 1;
    remainder -= 1;
  }

  return working.map(({ role, label, amountKobo, percentageSnapshot }) => ({
    role,
    label,
    amountKobo,
    percentageSnapshot,
  }));
}

export function allocateByFixedAmounts(
  totalAmountKobo: number,
  splits: FixedAllocationInput[],
): ComputedAllocation[] {
  assertPositiveKobo(totalAmountKobo, 'Transaction amount');

  if (splits.length === 0) {
    throw new Error('At least one allocation split is required.');
  }

  let allocatedSum = 0;
  for (const split of splits) {
    assertNonNegativeKobo(split.amountKobo, `Allocation for "${split.label}"`);
    allocatedSum += split.amountKobo;
  }

  if (allocatedSum > totalAmountKobo) {
    throw new Error('Allocations cannot exceed the transaction amount.');
  }
  if (allocatedSum !== totalAmountKobo) {
    throw new Error(
      `All allocated amounts must reconcile with the transaction (${allocatedSum} vs ${totalAmountKobo} kobo).`,
    );
  }

  return splits.map((split) => ({
    role: split.role,
    label: split.label,
    amountKobo: split.amountKobo,
    percentageSnapshot: Number(((split.amountKobo / totalAmountKobo) * 100).toFixed(2)),
  }));
}