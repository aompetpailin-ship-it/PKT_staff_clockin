import { prisma } from '@/lib/prisma';
import { isValidDateStr } from '@/lib/dateUtils';
import { roundMoney, toDecimal, toMoneyNumber } from '@/lib/money';
import {
  isPayrollPeriodLocked,
  PayrollLockedError,
} from '@/lib/payroll/periodLock';
import {
  acquireBranchDateLock,
  computeEligibleBonusStaff,
  previewDailyBonusCalculation,
  recalculateDailyBonus,
} from '@/lib/payroll/recalculateDailyBonus';
import { maybeTriggerAutoMonthlyPayrollSummary } from '@/lib/payroll/monthlyLineSummary';

export const ALLOWED_DAILY_SALES_CHANNELS = [
  'storefront',
  'lineman',
  'grab',
  'shopee',
  'dotdash',
] as const;

export type DailySalesChannelKey = (typeof ALLOWED_DAILY_SALES_CHANNELS)[number];

const ALLOWED_CHANNEL_SET = new Set<string>(ALLOWED_DAILY_SALES_CHANNELS);

export class SalesValidationError extends Error {
  public readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'SalesValidationError';
  }
}

export interface SaveDailySalesInput {
  branchId: string;
  dateStr: string; // YYYY-MM-DD
  channels: Record<string, number>; // storefront, lineman, grab, shopee, dotdash (reject oil_sales!)
  recordedBy?: string;
  updatedByUserId?: string | null;
  staffCountOverride?: number | null;
  source?: 'WEB_ADMIN' | 'LINE_BOT' | 'MOBILE_FORM' | 'CSV_IMPORT' | 'MIGRATION';
  notes?: string | null;
}

export interface SaveDailySalesResult {
  dailySales: {
    id: string;
    branchId: string;
    dateStr: string;
    totalSales: number;
    staffCountOverride: number | null;
    bonusRecalcSkippedDueToLock: boolean;
  };
  isUpdate: boolean;
  previousTotalSales: number | null;
  bonusSkippedDueToLock: boolean;
  bonusResult: {
    isQualified: boolean;
    actualStaffCount: number;
    salesAmount: number;
    bonusPerPerson: number;
    totalBonusPool: number;
    reason: string;
  } | null;
  workingStaffCount: number;
  fullTimeStaffCount: number;
  payoutsCount: number;
}

function validateAndNormalizeChannels(
  rawChannels: Record<string, number>
): Record<string, number> {
  if (!rawChannels || typeof rawChannels !== 'object' || Array.isArray(rawChannels)) {
    throw new SalesValidationError('กรุณาระบุยอดขายแยกตามช่องทาง (channels)');
  }

  const normalized: Record<string, number> = {};

  for (const [rawKey, rawAmount] of Object.entries(rawChannels)) {
    const key = rawKey.trim().toLowerCase();
    if (key === 'oil_sales') {
      throw new SalesValidationError(
        'ไม่สามารถบันทึก oil_sales (ขายน้ำมัน) ในยอดขายรายวันได้ กรุณาบันทึกในหน้า P&L Transaction Ledger โดยตรง (ไม่นำมารวมคิดโบนัส)'
      );
    }

    if (!ALLOWED_CHANNEL_SET.has(key)) {
      throw new SalesValidationError(`ช่องทางการขายไม่ถูกต้อง: "${rawKey}"`);
    }

    const amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new SalesValidationError(
        `ยอดขายของช่องทาง "${key}" ต้องเป็นตัวเลขที่ไม่ติดลบ`
      );
    }

    normalized[key] = roundMoney(amount);
  }

  return normalized;
}

/**
 * Single transactional write path for DailySales + DailySalesChannel + PnlTransaction(DAILY_SALES)
 * + BonusPayout recalculation (with PayrollPeriodLock protection).
 */
export async function saveDailySales(
  input: SaveDailySalesInput
): Promise<SaveDailySalesResult> {
  if (!input.branchId) {
    throw new SalesValidationError('กรุณาระบุสาขา (branchId)');
  }
  if (!isValidDateStr(input.dateStr)) {
    throw new SalesValidationError('รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
  }

  const channels = validateAndNormalizeChannels(input.channels);
  const totalSales = roundMoney(
    Object.values(channels).reduce((sum, val) => sum + val, 0)
  );

  if (
    input.staffCountOverride !== undefined &&
    input.staffCountOverride !== null &&
    (!Number.isInteger(input.staffCountOverride) || input.staffCountOverride < 0 || input.staffCountOverride > 50)
  ) {
    throw new SalesValidationError('staffCountOverride ต้องเป็นจำนวนเต็มระหว่าง 0 ถึง 50');
  }

  const monthYear = input.dateStr.slice(0, 7);
  const source = input.source ?? 'WEB_ADMIN';
  const actorName = input.recordedBy || source;

  const savedResult = await prisma.$transaction(async (tx) => {
    // 1. Serialize concurrent writes for the same (branchId, dateStr)
    await acquireBranchDateLock(tx, input.branchId, input.dateStr);

    const branch = await tx.branch.findUnique({
      where: { id: input.branchId },
      select: { id: true, code: true, slug: true, displayNameTh: true, name: true },
    });
    if (!branch) {
      throw new SalesValidationError('ไม่พบสาขาที่ระบุในระบบ');
    }

    const existing = await tx.dailySales.findUnique({
      where: {
        branchId_dateStr: {
          branchId: input.branchId,
          dateStr: input.dateStr,
        },
      },
      include: {
        channels: true,
        bonusPayouts: true,
      },
    });

    const isUpdate = Boolean(existing);
    const previousTotalSales = existing ? toMoneyNumber(existing.totalSales) : null;

    // Check PayrollPeriodLock status
    const { locked: isPeriodLocked, lock } = await isPayrollPeriodLocked(
      tx,
      monthYear,
      input.branchId
    );

    // Block modifying staffCountOverride while payroll period is locked
    if (
      isPeriodLocked &&
      lock &&
      input.staffCountOverride !== undefined &&
      input.staffCountOverride !== (existing?.staffCountOverride ?? null)
    ) {
      throw new PayrollLockedError(monthYear, input.branchId, lock.scopeKey);
    }

    // Preserve existing staffCountOverride when input omits it (undefined)
    const nextStaffCountOverride =
      input.staffCountOverride !== undefined
        ? input.staffCountOverride
        : existing?.staffCountOverride ?? null;

    // 2. Upsert DailySales in place (preserving existing UUID & BonusPayout FKs!)
    const dailySales = await tx.dailySales.upsert({
      where: {
        branchId_dateStr: {
          branchId: input.branchId,
          dateStr: input.dateStr,
        },
      },
      update: {
        totalSales: toDecimal(totalSales),
        recordedBy: actorName,
        staffCountOverride: nextStaffCountOverride,
        source,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.updatedByUserId !== undefined
          ? { updatedByUserId: input.updatedByUserId }
          : {}),
        ...(isPeriodLocked ? { bonusRecalcSkippedDueToLock: true } : {}),
      },
      create: {
        branchId: input.branchId,
        dateStr: input.dateStr,
        totalSales: toDecimal(totalSales),
        recordedBy: actorName,
        staffCountOverride: nextStaffCountOverride,
        source,
        notes: input.notes ?? null,
        updatedByUserId: input.updatedByUserId ?? null,
        bonusRecalcSkippedDueToLock: isPeriodLocked,
      },
    });

    // 3. Upsert DailySalesChannel rows for >0 channels; delete zero/omitted channels
    const nonZeroChannelCodes: string[] = [];
    for (const [channelCode, amount] of Object.entries(channels)) {
      if (amount > 0) {
        nonZeroChannelCodes.push(channelCode);
        await tx.dailySalesChannel.upsert({
          where: {
            dailySalesId_channelCode: {
              dailySalesId: dailySales.id,
              channelCode,
            },
          },
          update: {
            amount: toDecimal(amount),
          },
          create: {
            dailySalesId: dailySales.id,
            channelCode,
            amount: toDecimal(amount),
          },
        });
      }
    }

    await tx.dailySalesChannel.deleteMany({
      where: {
        dailySalesId: dailySales.id,
        channelCode: { notIn: nonZeroChannelCodes },
      },
    });

    // 4. Sync PnlTransaction(source='DAILY_SALES', type='INCOME') per non-zero channel
    //    AND delete any stale DAILY_SALES PnlTransaction channel rows edited down to 0
    for (const channelCode of nonZeroChannelCodes) {
      const amount = channels[channelCode];
      await tx.pnlTransaction.upsert({
        where: {
          dailySalesId_channelCode: {
            dailySalesId: dailySales.id,
            channelCode,
          },
        },
        update: {
          branchId: input.branchId,
          dateStr: input.dateStr,
          monthYear,
          type: 'INCOME',
          source: 'DAILY_SALES',
          amount: toDecimal(amount),
          description: `ยอดขายรายวัน (${channelCode})`,
          updatedByUserId: input.updatedByUserId ?? null,
        },
        create: {
          branchId: input.branchId,
          dateStr: input.dateStr,
          monthYear,
          type: 'INCOME',
          source: 'DAILY_SALES',
          dailySalesId: dailySales.id,
          channelCode,
          category: null,
          subCategory: null,
          amount: toDecimal(amount),
          description: `ยอดขายรายวัน (${channelCode})`,
          createdByUserId: input.updatedByUserId ?? null,
          updatedByUserId: input.updatedByUserId ?? null,
        },
      });
    }

    await tx.pnlTransaction.deleteMany({
      where: {
        dailySalesId: dailySales.id,
        source: 'DAILY_SALES',
        type: 'INCOME',
        channelCode: { notIn: nonZeroChannelCodes },
      },
    });

    // 5. Bonus handling according to PayrollPeriodLock
    if (isPeriodLocked) {
      const existingPayouts = existing?.bonusPayouts ?? [];
      const existingBonusPool = roundMoney(
        existingPayouts.reduce((sum, p) => sum + toMoneyNumber(p.amount), 0)
      );

      const preview = await previewDailyBonusCalculation(
        tx,
        input.branchId,
        input.dateStr,
        totalSales,
        nextStaffCountOverride
      );
      const wouldBeDelta = roundMoney(preview.actualTotalBonusPool - existingBonusPool);

      await tx.auditLog.create({
        data: {
          actorUserId: input.updatedByUserId ?? null,
          actorName,
          action: 'BONUS_RECALC_SKIPPED_LOCKED',
          entityType: 'DailySales',
          entityId: dailySales.id,
          branchId: input.branchId,
          dateStr: input.dateStr,
          beforeJson: {
            totalSales: previousTotalSales,
            paidBonusPool: existingBonusPool,
            paidPayoutsCount: existingPayouts.length,
          },
          afterJson: {
            totalSales,
            channels,
            wouldBeBonusPool: preview.actualTotalBonusPool,
            wouldBeDelta,
            lockScopeKey: lock?.scopeKey ?? null,
          },
        },
      });

      const staffStats = await computeEligibleBonusStaff(tx, input.branchId, input.dateStr);

      return {
        dailySales: {
          id: dailySales.id,
          branchId: dailySales.branchId,
          dateStr: dailySales.dateStr,
          totalSales,
          staffCountOverride: dailySales.staffCountOverride,
          bonusRecalcSkippedDueToLock: true,
        },
        isUpdate,
        previousTotalSales,
        bonusSkippedDueToLock: true,
        bonusResult: null,
        workingStaffCount: staffStats.workingStaffCount,
        fullTimeStaffCount:
          dailySales.staffCountOverride ?? staffStats.fullTimeEmployees.length,
        payoutsCount: existingPayouts.length,
      };
    }

    // OPEN period: synchronously recalculate bonus inside the same transaction
    const recalc = await recalculateDailyBonus(tx, input.branchId, input.dateStr, {
      skipAdvisoryLock: true,
    });

    await tx.auditLog.create({
      data: {
        actorUserId: input.updatedByUserId ?? null,
        actorName,
        action: isUpdate ? 'DAILY_SALES_UPDATE' : 'DAILY_SALES_CREATE',
        entityType: 'DailySales',
        entityId: dailySales.id,
        branchId: input.branchId,
        dateStr: input.dateStr,
        beforeJson: existing
          ? {
              totalSales: previousTotalSales,
              staffCountOverride: existing.staffCountOverride,
            }
          : undefined,
        afterJson: {
          totalSales,
          channels,
          source,
          staffCountOverride: dailySales.staffCountOverride,
          payoutsCount: recalc?.payoutsCount ?? 0,
        },
      },
    });

    return {
      dailySales: {
        id: dailySales.id,
        branchId: dailySales.branchId,
        dateStr: dailySales.dateStr,
        totalSales,
        staffCountOverride: dailySales.staffCountOverride,
        bonusRecalcSkippedDueToLock: false,
      },
      isUpdate,
      previousTotalSales,
      bonusSkippedDueToLock: false,
      bonusResult: recalc
        ? {
            isQualified: recalc.bonusResult.isQualified,
            actualStaffCount: recalc.bonusResult.actualStaffCount,
            salesAmount: recalc.bonusResult.salesAmount,
            bonusPerPerson: recalc.bonusResult.bonusPerPerson,
            totalBonusPool: recalc.bonusResult.totalBonusPool,
            reason: recalc.bonusResult.reason,
          }
        : null,
      workingStaffCount: recalc?.workingStaffCount ?? 0,
      fullTimeStaffCount: recalc?.fullTimeStaffCount ?? 0,
      payoutsCount: recalc?.payoutsCount ?? 0,
    };
  });

  // Non-blocking check: if this was the final missing branch's last-day sales on the 1st (or Dec 31 holiday),
  // automatically send the deferred monthly payroll LINE Flex summary!
  await maybeTriggerAutoMonthlyPayrollSummary({
    triggerSource: 'post_sales_monthly_payroll_summary',
  }).catch((err) => console.error('[Post-Sales Monthly Payroll Summary Hook Error]', err));

  return savedResult;
}
