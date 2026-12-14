import type { Employee, Prisma } from '@prisma/client';
import { calculateDailySalesBonus, type BonusCalculationResult } from '@/lib/bonusEngine';
import { toDecimal, toMoneyNumber } from '@/lib/money';
import type { PrismaTx } from '@/lib/payroll/periodLock';

export interface EligibleStaffResult {
  workingStaffCount: number;
  fullTimeEmployees: Employee[];
}

export interface RecalculateBonusResult {
  dailySalesId: string;
  branchId: string;
  dateStr: string;
  workingStaffCount: number;
  fullTimeStaffCount: number;
  autoFullTimeStaffCount: number;
  staffCountOverride: number | null;
  bonusResult: BonusCalculationResult;
  payoutsCount: number;
}

/**
 * Acquire a transaction-scoped PostgreSQL advisory lock for (branchId, dateStr)
 * to serialize concurrent clock-in / sales / attendance / leave bonus recalculations.
 */
export async function acquireBranchDateLock(
  tx: Prisma.TransactionClient,
  branchId: string,
  dateStr: string
): Promise<void> {
  const lockKey = `${branchId}:${dateStr}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
}

/**
 * Acquire multiple (branchId, dateStr) advisory locks in deterministic sorted key order
 * to guarantee deadlock freedom when an edit moves across branch or date.
 */
export async function acquireBranchDateLocksSorted(
  tx: Prisma.TransactionClient,
  keys: Array<{ branchId: string; dateStr: string }>
): Promise<void> {
  const uniqueSorted = Array.from(
    new Set(keys.map((k) => `${k.branchId}:${k.dateStr}`))
  ).sort();

  for (const lockKey of uniqueSorted) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  }
}

export function isHalfDayOrCoverAttendance(
  att: { status: string; shiftType?: string | null; notes?: string | null },
  hasHalfDayLeave: boolean
): boolean {
  const shiftType = att.shiftType || 'FULL_DAY';
  return (
    shiftType === 'HALF_DAY' ||
    shiftType === 'COVER_SHIFT' ||
    shiftType === 'EMERGENCY_COVER' ||
    att.status === 'COVER_SHIFT' ||
    att.status === 'HALF_DAY' ||
    hasHalfDayLeave ||
    Boolean(att.notes?.includes('ฉุกเฉิน')) ||
    Boolean(att.notes?.includes('เข้ากะแทน')) ||
    Boolean(att.notes?.includes('มาบ่าย'))
  );
}

/**
 * Determine working staff and bonus-eligible full-time staff for (branchId, dateStr).
 * NOTE: Per confirmed PKT business rule, Attendance.status === 'ABSENT' (>30m late)
 * REMAINS eligible for daily sales bonus (same as existing production behavior).
 */
export async function computeEligibleBonusStaff(
  tx: PrismaTx,
  branchId: string,
  dateStr: string
): Promise<EligibleStaffResult> {
  const [attendances, leavesOnDate] = await Promise.all([
    tx.attendance.findMany({
      where: { branchId, dateStr },
      include: { employee: true },
    }),
    tx.leaveRecord.findMany({
      where: { dateStr },
    }),
  ]);

  const halfDayLeaveEmpIds = new Set(
    leavesOnDate
      .filter(
        (l) =>
          l.leaveType === 'HALF_DAY_MORNING' ||
          l.leaveType === 'HALF_DAY_AFTERNOON' ||
          l.leaveType.includes('HALF_DAY')
      )
      .map((l) => l.employeeId)
  );

  const uniqueWorkingIds = new Set<string>();
  const fullTimeMap = new Map<string, Employee>();

  for (const att of attendances) {
    if (!att.employee) continue;
    uniqueWorkingIds.add(att.employeeId);

    if (att.employee.employmentType === 'PART_TIME') continue;

    const isHalfDay = isHalfDayOrCoverAttendance(att, halfDayLeaveEmpIds.has(att.employeeId));
    if (!isHalfDay && !fullTimeMap.has(att.employeeId)) {
      fullTimeMap.set(att.employeeId, att.employee);
    }
  }

  return {
    workingStaffCount: uniqueWorkingIds.size,
    fullTimeEmployees: Array.from(fullTimeMap.values()),
  };
}

/**
 * Preview bonus calculation without writing to DB (used for locked-period audit delta logging).
 */
export async function previewDailyBonusCalculation(
  tx: PrismaTx,
  branchId: string,
  dateStr: string,
  salesAmount: number,
  staffCountOverride?: number | null
): Promise<{
  workingStaffCount: number;
  fullTimeStaffCount: number;
  autoFullTimeStaffCount: number;
  bonusResult: BonusCalculationResult;
  actualTotalBonusPool: number;
}> {
  const { workingStaffCount, fullTimeEmployees } = await computeEligibleBonusStaff(
    tx,
    branchId,
    dateStr
  );
  const autoFullTimeStaffCount = fullTimeEmployees.length;
  const fullTimeStaffCount =
    staffCountOverride !== null && staffCountOverride !== undefined
      ? staffCountOverride
      : autoFullTimeStaffCount;

  const rawResult = calculateDailySalesBonus(salesAmount, fullTimeStaffCount);
  const actualTotalBonusPool = rawResult.isQualified
    ? rawResult.bonusPerPerson * fullTimeEmployees.length
    : 0;

  return {
    workingStaffCount,
    fullTimeStaffCount,
    autoFullTimeStaffCount,
    bonusResult: {
      ...rawResult,
      totalBonusPool: actualTotalBonusPool,
    },
    actualTotalBonusPool,
  };
}

/**
 * Single canonical daily sales bonus recalculation engine.
 * MUST be called inside `prisma.$transaction`.
 */
export async function recalculateDailyBonus(
  tx: Prisma.TransactionClient,
  branchId: string,
  dateStr: string,
  opts?: { skipAdvisoryLock?: boolean }
): Promise<RecalculateBonusResult | null> {
  if (!opts?.skipAdvisoryLock) {
    await acquireBranchDateLock(tx, branchId, dateStr);
  }

  const dailySales = await tx.dailySales.findUnique({
    where: {
      branchId_dateStr: { branchId, dateStr },
    },
  });

  if (!dailySales) {
    return null;
  }

  const { workingStaffCount, fullTimeEmployees } = await computeEligibleBonusStaff(
    tx,
    branchId,
    dateStr
  );

  const autoFullTimeStaffCount = fullTimeEmployees.length;
  const effectiveStaffCount =
    dailySales.staffCountOverride !== null && dailySales.staffCountOverride !== undefined
      ? dailySales.staffCountOverride
      : autoFullTimeStaffCount;

  const salesAmount = toMoneyNumber(dailySales.totalSales);
  const rawBonusResult = calculateDailySalesBonus(salesAmount, effectiveStaffCount);

  // Fix pool math when staffCountOverride differs from actual clocked-in full-time recipients
  const actualTotalBonusPool =
    rawBonusResult.isQualified && rawBonusResult.bonusPerPerson > 0
      ? rawBonusResult.bonusPerPerson * fullTimeEmployees.length
      : 0;

  const bonusResult: BonusCalculationResult = {
    ...rawBonusResult,
    totalBonusPool: actualTotalBonusPool,
  };

  await tx.bonusPayout.deleteMany({
    where: { dailySalesId: dailySales.id },
  });

  let payoutsCount = 0;
  if (bonusResult.isQualified && bonusResult.bonusPerPerson > 0 && fullTimeEmployees.length > 0) {
    const payoutRows = fullTimeEmployees.map((emp) => ({
      dailySalesId: dailySales.id,
      employeeId: emp.id,
      branchId,
      dateStr,
      amount: toDecimal(bonusResult.bonusPerPerson),
      reason: bonusResult.reason,
    }));

    const created = await tx.bonusPayout.createMany({
      data: payoutRows,
      skipDuplicates: true,
    });
    payoutsCount = created.count;
  }

  await tx.dailySales.update({
    where: { id: dailySales.id },
    data: {
      bonusRecalcSkippedDueToLock: false,
      lastBonusRecalcAt: new Date(),
    },
  });

  return {
    dailySalesId: dailySales.id,
    branchId,
    dateStr,
    workingStaffCount,
    fullTimeStaffCount: effectiveStaffCount,
    autoFullTimeStaffCount,
    staffCountOverride: dailySales.staffCountOverride,
    bonusResult,
    payoutsCount,
  };
}
