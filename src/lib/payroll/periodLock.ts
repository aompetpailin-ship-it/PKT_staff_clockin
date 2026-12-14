import type { PayrollPeriodLock, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export type PrismaTx = Prisma.TransactionClient | typeof prisma;

export class PayrollLockedError extends Error {
  public readonly statusCode = 409;
  public readonly monthYear: string;
  public readonly branchId: string | null;
  public readonly scopeKey: string;

  constructor(monthYear: string, branchId: string | null, scopeKey: string) {
    super(
      `งวดเงินเดือน ${monthYear} ถูกล็อกแล้ว (${scopeKey}) ไม่สามารถแก้ไขข้อมูลลงเวลา/การลา/จำนวนพนักงานได้ กรุณาปลดล็อกงวดก่อนแก้ไข`
    );
    this.name = 'PayrollLockedError';
    this.monthYear = monthYear;
    this.branchId = branchId;
    this.scopeKey = scopeKey;
  }
}

export function buildPayrollScopeKey(monthYear: string, branchId?: string | null): string {
  return branchId ? `${monthYear}:${branchId}` : `${monthYear}:ALL`;
}

/**
 * Check if a payroll period (YYYY-MM) is locked globally (YYYY-MM:ALL) or for a specific branch.
 */
export async function isPayrollPeriodLocked(
  tx: PrismaTx,
  monthYear: string,
  branchId?: string | null
): Promise<{ locked: boolean; lock: PayrollPeriodLock | null }> {
  const scopeKeys = [buildPayrollScopeKey(monthYear, null)];
  if (branchId) {
    scopeKeys.push(buildPayrollScopeKey(monthYear, branchId));
  }

  const lock = await tx.payrollPeriodLock.findFirst({
    where: {
      scopeKey: { in: scopeKeys },
      status: 'LOCKED',
    },
    orderBy: { lockedAt: 'desc' },
  });

  return {
    locked: Boolean(lock),
    lock: lock ?? null,
  };
}

/**
 * Assert that a payroll period is open; throws PayrollLockedError (HTTP 409) if locked.
 */
export async function assertPayrollPeriodOpen(
  tx: PrismaTx,
  monthYear: string,
  branchId?: string | null
): Promise<void> {
  const { locked, lock } = await isPayrollPeriodLocked(tx, monthYear, branchId);
  if (locked && lock) {
    throw new PayrollLockedError(monthYear, branchId ?? null, lock.scopeKey);
  }
}

export interface LockPayrollPeriodInput {
  monthYear: string;
  branchId?: string | null;
  actorUserId?: string | null;
  actorName: string;
  snapshotJson?: Prisma.InputJsonValue;
}

/**
 * Lock a payroll period (global or branch-scoped) and write an AuditLog entry.
 */
export async function lockPayrollPeriod(input: LockPayrollPeriodInput): Promise<PayrollPeriodLock> {
  const scopeKey = buildPayrollScopeKey(input.monthYear, input.branchId);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.payrollPeriodLock.findUnique({ where: { scopeKey } });

    const lock = await tx.payrollPeriodLock.upsert({
      where: { scopeKey },
      update: {
        status: 'LOCKED',
        lockedAt: now,
        lockedByUserId: input.actorUserId ?? null,
        unlockedAt: null,
        unlockedByUserId: null,
        unlockReason: null,
        ...(input.snapshotJson !== undefined ? { snapshotJson: input.snapshotJson } : {}),
      },
      create: {
        monthYear: input.monthYear,
        branchId: input.branchId ?? null,
        scopeKey,
        status: 'LOCKED',
        lockedAt: now,
        lockedByUserId: input.actorUserId ?? null,
        snapshotJson: input.snapshotJson,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        actorName: input.actorName,
        action: 'PAYROLL_PERIOD_LOCK',
        entityType: 'PayrollPeriodLock',
        entityId: lock.id,
        branchId: input.branchId ?? null,
        dateStr: `${input.monthYear}-01`,
        beforeJson: existing ? { status: existing.status } : undefined,
        afterJson: { status: 'LOCKED', scopeKey },
      },
    });

    return lock;
  });
}

export interface UnlockPayrollPeriodInput {
  monthYear: string;
  branchId?: string | null;
  actorUserId?: string | null;
  actorName: string;
  unlockReason: string;
}

/**
 * Unlock a previously locked payroll period. Requires a non-empty `unlockReason` and writes AuditLog.
 */
export async function unlockPayrollPeriod(input: UnlockPayrollPeriodInput): Promise<PayrollPeriodLock> {
  const reason = input.unlockReason.trim();
  if (!reason) {
    throw new Error('กรุณาระบุเหตุผลการปลดล็อกงวดเงินเดือน (unlockReason)');
  }

  const scopeKey = buildPayrollScopeKey(input.monthYear, input.branchId);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.payrollPeriodLock.findUnique({ where: { scopeKey } });
    if (!existing) {
      throw new Error(`ไม่พบข้อมูลการล็อกงวดเงินเดือน (${scopeKey})`);
    }

    const updated = await tx.payrollPeriodLock.update({
      where: { id: existing.id },
      data: {
        status: 'OPEN',
        unlockedAt: now,
        unlockedByUserId: input.actorUserId ?? null,
        unlockReason: reason,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        actorName: input.actorName,
        action: 'PAYROLL_PERIOD_UNLOCK',
        entityType: 'PayrollPeriodLock',
        entityId: updated.id,
        branchId: input.branchId ?? null,
        dateStr: `${input.monthYear}-01`,
        beforeJson: { status: existing.status },
        afterJson: { status: 'OPEN', scopeKey, unlockReason: reason },
      },
    });

    return updated;
  });
}
