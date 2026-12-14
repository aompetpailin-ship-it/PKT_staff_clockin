import { describe, expect, it } from 'vitest';
import { calculateDailySalesBonus } from '@/lib/bonusEngine';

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
