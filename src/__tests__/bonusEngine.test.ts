import { describe, expect, it } from 'vitest';
import { calculateDailySalesBonus } from '@/lib/bonusEngine';
import { evaluateMonthlyDiligence } from '@/lib/diligenceEngine';
import { filterEligibleBonusEmployees } from '@/lib/payroll/recalculateDailyBonus';

describe('Daily Sales Bonus Engine (calculateDailySalesBonus)', () => {
  it('returns unqualified for 0 sales, 0 staff, or 1 staff', () => {
    expect(calculateDailySalesBonus(0, 4).isQualified).toBe(false);
    expect(calculateDailySalesBonus(30000, 0).isQualified).toBe(false);
    expect(calculateDailySalesBonus(30000, 1)).toMatchObject({
      isQualified: false,
      bonusPerPerson: 0,
      totalBonusPool: 0,
    });
  });

  it('enforces strict > boundary and 200 THB understaffed bonus for 2 staff (> 21,000)', () => {
    expect(calculateDailySalesBonus(21000, 2).isQualified).toBe(false);
    expect(calculateDailySalesBonus(21000.01, 2)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 200,
      totalBonusPool: 400,
      matchedTierReqStaff: 3,
      matchedTargetSales: 21000,
    });
  });

  it('handles 3 staff tier (standard > 21,000 = 100 THB; understaffed > 28,000 = 200 THB)', () => {
    expect(calculateDailySalesBonus(21000, 3).isQualified).toBe(false);
    expect(calculateDailySalesBonus(21001, 3)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 300,
      matchedTierReqStaff: 3,
    });
    expect(calculateDailySalesBonus(28000, 3)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 300,
      matchedTierReqStaff: 3,
    });
    expect(calculateDailySalesBonus(28001, 3)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 200,
      totalBonusPool: 600,
      matchedTierReqStaff: 4,
      matchedTargetSales: 28000,
    });
  });

  it('handles 4 staff tier (standard > 28,000 = 100 THB; understaffed > 35,000 = 200 THB)', () => {
    expect(calculateDailySalesBonus(28000, 4).isQualified).toBe(false);
    expect(calculateDailySalesBonus(28001, 4)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 400,
      matchedTierReqStaff: 4,
    });
    expect(calculateDailySalesBonus(35000, 4)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 400,
    });
    expect(calculateDailySalesBonus(35001, 4)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 200,
      totalBonusPool: 800,
      matchedTierReqStaff: 5,
      matchedTargetSales: 35000,
    });
  });

  it('handles 5 staff tier (standard > 35,000 = 100 THB; understaffed > 42,000 = 200 THB)', () => {
    expect(calculateDailySalesBonus(35000, 5).isQualified).toBe(false);
    expect(calculateDailySalesBonus(35001, 5)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 500,
      matchedTierReqStaff: 5,
    });
    expect(calculateDailySalesBonus(42000, 5)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 500,
    });
    expect(calculateDailySalesBonus(42001, 5)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 200,
      totalBonusPool: 1000,
      matchedTierReqStaff: 6,
      matchedTargetSales: 42000,
    });
  });

  it('handles 6+ staff tier (standard > 42,000 = 100 THB, no higher understaffed tier)', () => {
    expect(calculateDailySalesBonus(42000, 6).isQualified).toBe(false);
    expect(calculateDailySalesBonus(42001, 6)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 600,
      matchedTierReqStaff: 6,
    });
    expect(calculateDailySalesBonus(90000, 7)).toMatchObject({
      isQualified: true,
      bonusPerPerson: 100,
      totalBonusPool: 700,
      matchedTierReqStaff: 6,
    });
  });
});

describe('Per-Employee Sales Bonus Exclusion (filterEligibleBonusEmployees)', () => {
  it('excludes employees with excludeFromSalesBonus=true from headcount & payouts while keeping workingStaffCount', () => {
    const attendances = [
      {
        employeeId: 'emp-kla',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-kla',
          role: 'MANAGER',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: true,
        },
      },
      {
        employeeId: 'emp-1',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-1',
          role: 'STAFF',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: false,
        },
      },
      {
        employeeId: 'emp-2',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-2',
          role: 'STAFF',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: false,
        },
      },
      {
        employeeId: 'emp-3',
        status: 'LATE',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-3',
          role: 'STAFF',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: false,
        },
      },
      {
        employeeId: 'emp-pt',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-pt',
          role: 'STAFF',
          employmentType: 'PART_TIME',
          excludeFromSalesBonus: false,
        },
      },
    ];

    const res = filterEligibleBonusEmployees(attendances, new Set());
    expect(res.workingStaffCount).toBe(5);
    expect(res.fullTimeEmployees.map((e) => e.id)).toEqual(['emp-1', 'emp-2', 'emp-3']);

    // With Kla excluded, 25,000 THB qualifies under 3-staff tier (>21,000) instead of failing 4-staff tier (>28,000)
    const bonus = calculateDailySalesBonus(25000, res.fullTimeEmployees.length);
    expect(bonus).toMatchObject({
      isQualified: true,
      actualStaffCount: 3,
      bonusPerPerson: 100,
      totalBonusPool: 300,
    });
  });

  it('still excludes half-day/cover shifts alongside excludeFromSalesBonus', () => {
    const attendances = [
      {
        employeeId: 'emp-kla',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-kla',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: true,
        },
      },
      {
        employeeId: 'emp-half',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-half',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: false,
        },
      },
      {
        employeeId: 'emp-full',
        status: 'ON_TIME',
        shiftType: 'FULL_DAY',
        employee: {
          id: 'emp-full',
          employmentType: 'FULL_TIME',
          excludeFromSalesBonus: false,
        },
      },
    ];

    const res = filterEligibleBonusEmployees(attendances, new Set(['emp-half']));
    expect(res.workingStaffCount).toBe(3);
    expect(res.fullTimeEmployees.map((e) => e.id)).toEqual(['emp-full']);
  });
});

describe('Monthly Diligence Allowance (Manager 1,000 THB vs Staff 500 THB)', () => {
  it('grants 1,000 THB to eligible MANAGER and 500 THB to eligible STAFF under standard tolerance', () => {
    const mgr = evaluateMonthlyDiligence(
      'emp-kla',
      '2026-12',
      3,
      0,
      0,
      'FULL_TIME',
      'MANAGER',
      24,
      '2026-01-01',
      1
    );
    expect(mgr).toMatchObject({ isEligible: true, allowanceAmount: 1000 });

    const staff = evaluateMonthlyDiligence(
      'emp-1',
      '2026-12',
      3,
      0,
      0,
      'FULL_TIME',
      'STAFF',
      24,
      '2026-01-01',
      1
    );
    expect(staff).toMatchObject({ isEligible: true, allowanceAmount: 500 });
  });

  it('cuts diligence for MANAGER when absent, full-day leave, or >=4 lates', () => {
    expect(
      evaluateMonthlyDiligence('emp-kla', '2026-12', 4, 0, 0, 'FULL_TIME', 'MANAGER', 24, '2026-01-01', 0)
    ).toMatchObject({ isEligible: false, allowanceAmount: 0 });
    expect(
      evaluateMonthlyDiligence('emp-kla', '2026-12', 0, 1, 0, 'FULL_TIME', 'MANAGER', 24, '2026-01-01', 0)
    ).toMatchObject({ isEligible: false, allowanceAmount: 0 });
    expect(
      evaluateMonthlyDiligence('emp-kla', '2026-12', 0, 0, 1, 'FULL_TIME', 'MANAGER', 24, '2026-01-01', 0)
    ).toMatchObject({ isEligible: false, allowanceAmount: 0 });
  });
});
