import { describe, expect, it } from 'vitest';
import {
  buildOwnerReportEmail,
  computeDailyOwnerReport,
  formatOwnerReportWhatsAppText,
} from '@/lib/owner-report';
import { STAFF_PROFILE } from '@/lib/staff-profile';
import type { Allocation, CarWash } from '@/lib/types';

function makeWash(
  overrides: Partial<CarWash> &
    Pick<
      CarWash,
      'id' | 'vehicle' | 'serviceType' | 'totalAmountKobo' | 'effectiveDate' | 'effectiveTime'
    >,
): CarWash {
  return {
    isDeleted: false,
    ...overrides,
  } as unknown as CarWash;
}

function makeAlloc(
  overrides: Partial<Allocation> &
    Pick<Allocation, 'id' | 'carWashId' | 'role' | 'percentageSnapshot' | 'amountKobo'>,
): Allocation {
  return {
    isDeleted: false,
    ...overrides,
  } as unknown as Allocation;
}

describe('Daily Owner Report (2026-12-18)', () => {
  it('shows both jobs, collapses duplicate role rows, updates labels, and reconciles totals', () => {
    const dateKey = '2026-12-18';
    const carWashes = [
      makeWash({
        id: 'cw-bike',
        vehicle: 'Bike',
        serviceType: 'Regular wash',
        totalAmountKobo: 150000,
        effectiveDate: dateKey,
        effectiveTime: '19:17',
      }),
      makeWash({
        id: 'cw-car',
        vehicle: 'Toyota',
        serviceType: 'Regular wash',
        totalAmountKobo: 200000,
        effectiveDate: dateKey,
        effectiveTime: '14:05',
      }),
    ];

    // Includes an extra duplicate business row (0 kobo, 60%) on Bike to reproduce the old bug
    const allocations = [
      makeAlloc({ id: 'a1', carWashId: 'cw-bike', role: 'business', percentageSnapshot: 60, amountKobo: 90000 }),
      makeAlloc({ id: 'a2', carWashId: 'cw-bike', role: 'personal', percentageSnapshot: 40, amountKobo: 60000 }),
      makeAlloc({ id: 'a3', carWashId: 'cw-bike', role: 'business', percentageSnapshot: 60, amountKobo: 0 }),
      makeAlloc({ id: 'a4', carWashId: 'cw-car', role: 'business', percentageSnapshot: 60, amountKobo: 120000 }),
      makeAlloc({ id: 'a5', carWashId: 'cw-car', role: 'personal', percentageSnapshot: 40, amountKobo: 80000 }),
    ];

    const summary = computeDailyOwnerReport({
      dateKey,
      carWashes,
      allocations,
      expenses: [],
      expenseRule: 'from_business',
    });

    expect(summary.cars).toEqual({ count: 1, revenueKobo: 200000 });
    expect(summary.bikes).toEqual({ count: 1, revenueKobo: 150000 });
    expect(summary.totalWashes).toBe(2);
    expect(summary.washRows).toHaveLength(2);
    expect(summary.grossRevenueKobo).toBe(350000);
    expect(summary.businessGrossKobo).toBe(210000);
    expect(summary.finalBusinessKobo).toBe(210000);
    expect(summary.personalGrossKobo).toBe(140000);
    expect(summary.finalPersonalKobo).toBe(140000);
    expect(summary.colleagueGrossKobo).toBe(0);
    expect(summary.finalColleagueKobo).toBe(0);
    expect(summary.reconcilesToGross).toBe(true);
    expect(summary.duplicateRoleCount).toBe(1);

    const email = buildOwnerReportEmail({
      summary,
      includeItemizedList: true,
      includeWorkerBreakdown: true,
      note: '',
    });

    expect(email.body).toContain('Total customer payments received: \u20A63,500');
    expect(email.body).toContain('Business share before expenses (60%): \u20A62,100');
    expect(email.body).toContain('Final amount due to Owner/Business: \u20A62,100 (60% of gross)');
    expect(email.body).toContain(
      `Supervisor earnings (${STAFF_PROFILE.name}): \u20A61,400 (40% of gross)`,
    );
    expect(email.body).toContain('Colleague earnings: \u20A60 (0% of gross)');
    expect(email.body).toContain('Total staff earnings: \u20A61,400 (40% of gross)');
    expect(email.body).toContain('ITEMIZED SALES (2)');
    expect(email.body).not.toContain('Biz 60%');
    expect(email.body).not.toContain('Me 40%');

    const itemized = email.body.split('ITEMIZED SALES (2)\n')[1].split('\n\nRegards,')[0];
    const lines = itemized.split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('14:05 [Car] Toyota - Regular wash: \u20A62,000 | Business 60% / Supervisor 40% / Colleague 0%');
    expect(lines[1]).toContain('19:17 [Bike] Bike - Regular wash: \u20A61,500 | Business 60% / Supervisor 40% / Colleague 0%');

    const wa = formatOwnerReportWhatsAppText(email.subject, email.body);
    expect(wa).toContain(`*${STAFF_PROFILE.company} Daily Sales Report - 2026-12-18*`);
    expect(wa).toContain('[Car]');
    expect(wa).toContain('[Bike]');
  });

  it('deducts expenses strictly from business share under from_business policy', () => {
    const dateKey = '2026-12-18';
    const carWashes = [
      makeWash({
        id: 'cw-1',
        vehicle: 'Lexus',
        serviceType: 'Full wash',
        totalAmountKobo: 300000,
        effectiveDate: dateKey,
        effectiveTime: '10:00',
      }),
    ];
    const allocations = [
      makeAlloc({ id: 'a1', carWashId: 'cw-1', role: 'business', percentageSnapshot: 60, amountKobo: 180000 }),
      makeAlloc({ id: 'a2', carWashId: 'cw-1', role: 'personal', percentageSnapshot: 20, amountKobo: 60000 }),
      makeAlloc({ id: 'a3', carWashId: 'cw-1', role: 'colleague', percentageSnapshot: 20, amountKobo: 60000 }),
    ];

    const summary = computeDailyOwnerReport({
      dateKey,
      carWashes,
      allocations,
      expenses: [{ id: 'e1', label: 'Petrol', amountKobo: 50000, source: 'shop' }],
      expenseRule: 'from_business',
    });

    expect(summary.finalBusinessKobo).toBe(130000);
    expect(summary.finalPersonalKobo).toBe(60000);
    expect(summary.finalColleagueKobo).toBe(60000);
    expect(summary.reconcilesToGross).toBe(true);
    expect(summary.washRows[0].splitSummary).toBe(
      'Business 60% / Supervisor 20% / Colleague 20%',
    );
  });

  it('does not invent allocations when a job has none recorded', () => {
    const dateKey = '2026-12-18';
    const summary = computeDailyOwnerReport({
      dateKey,
      carWashes: [
        makeWash({
          id: 'cw-u',
          vehicle: 'Honda',
          serviceType: 'Regular wash',
          totalAmountKobo: 200000,
          effectiveDate: dateKey,
          effectiveTime: '12:00',
        }),
      ],
      allocations: [],
      expenses: [],
      expenseRule: 'from_business',
    });

    expect(summary.unallocatedCount).toBe(1);
    expect(summary.reconcilesToGross).toBe(false);
    expect(summary.washRows[0].splitSummary).toBe('No allocation recorded');
  });
});