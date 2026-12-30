import { prisma } from '@/lib/prisma';
import { getThaiDateStr, getThaiHourAndMinute } from '@/lib/dateUtils';
import {
  LineMessageObject,
  LineSendResult,
  multicastLineMessages,
} from '@/lib/line/client';
import { buildMonthlyPayrollCarouselFlex } from '@/lib/line/flex/monthlyPayroll';
import { computeMonthlyPayrollSummary } from '@/lib/payroll/summary';

export interface BranchFinalSalesCheck {
  branchId: string;
  code: string;
  name: string;
  expectedDateStr: string;
  hasSales: boolean;
}

export function getPreviousMonthYear(monthYear: string): string {
  const [yStr, mStr] = monthYear.split('-');
  let y = parseInt(yStr, 10);
  let m = parseInt(mStr, 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function getDaysInMonth(monthYear: string): number {
  const [yStr, mStr] = monthYear.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Finds the last operating day of `monthYear` for `branchId`, stepping backwards past
 * any StoreHoliday that applies to all branches (`branchId === null`) or this branch.
 */
export function findLastOperatingDateOfMonth(
  monthYear: string,
  branchId: string,
  holidays: ReadonlyArray<{ dateStr: string; branchId: string | null }>
): string {
  const daysInMonth = getDaysInMonth(monthYear);
  const closedSet = new Set(
    holidays
      .filter((h) => h.branchId === null || h.branchId === branchId)
      .map((h) => h.dateStr)
  );

  for (let day = daysInMonth; day >= 1; day--) {
    const candidate = `${monthYear}-${String(day).padStart(2, '0')}`;
    if (!closedSet.has(candidate)) {
      return candidate;
    }
  }
  return `${monthYear}-${String(daysInMonth).padStart(2, '0')}`;
}

/**
 * Determines which monthYear (if any) is eligible for automatic monthly payroll LINE summary right now:
 * - Normal months: 1st of new month (from 09:00 ICT onwards) through 5th of new month -> previous month.
 * - Special month-end all-branch holiday (e.g. Dec 31 New Year's Eve closed all branches):
 *   On the last day of the month (from 09:00 ICT onwards) -> current month immediately!
 */
export function resolveAutoSummaryTargetMonth(params: {
  todayDateStr: string;
  nowThaiHour: number;
  isTodayGlobalStoreHoliday: boolean;
}): string | null {
  const { todayDateStr, nowThaiHour, isTodayGlobalStoreHoliday } = params;
  const monthYear = todayDateStr.slice(0, 7);
  const day = parseInt(todayDateStr.slice(8, 10), 10);
  const daysInMonth = getDaysInMonth(monthYear);

  // Special case: last calendar day of the month is an all-branch StoreHoliday (e.g. Dec 31)
  if (day === daysInMonth && isTodayGlobalStoreHoliday && nowThaiHour >= 9) {
    return monthYear;
  }

  // Standard case: 1st of new month (from 09:00 ICT) or 2nd–5th (if deferred waiting for late sales)
  if (day === 1 && nowThaiHour >= 9) {
    return getPreviousMonthYear(monthYear);
  }
  if (day >= 2 && day <= 5) {
    return getPreviousMonthYear(monthYear);
  }

  return null;
}

export function getPayrollAppUrl(): string {
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.APP_BASE_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.trim()}` : '') ||
    'https://pkt-staff-clockin.vercel.app';
  return `${base.replace(/\/$/, '')}/admin/payroll`;
}

async function resolveSalesAdminLineUserIds(): Promise<string[]> {
  const envRaw =
    process.env.LINE_SALES_ADMIN_USER_IDS ||
    process.env.LINE_CLOCKIN_ADMIN_USER_IDS ||
    process.env.LINE_ADMIN_USER_IDS ||
    process.env.LINE_ADMIN_USER_ID ||
    '';

  const envIds = envRaw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('U'));

  if (envIds.length > 0) {
    return Array.from(new Set(envIds));
  }

  const admins = await prisma.appUser.findMany({
    where: { role: 'ADMIN', isActive: true, lineUserId: { not: null } },
    select: { lineUserId: true },
  });

  return admins
    .map((a) => a.lineUserId?.trim())
    .filter((id): id is string => Boolean(id && id.startsWith('U')));
}

export async function checkMonthFinalSalesReady(monthYear: string): Promise<{
  allReady: boolean;
  branches: BranchFinalSalesCheck[];
  missingBranches: BranchFinalSalesCheck[];
}> {
  const [branches, holidays] = await Promise.all([
    prisma.branch.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, code: true, name: true, displayNameTh: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
    prisma.storeHoliday.findMany({
      where: { dateStr: { startsWith: monthYear } },
      select: { dateStr: true, branchId: true },
    }),
  ]);

  const expectedPairs = branches.map((b) => ({
    branchId: b.id,
    code: b.code,
    name: b.displayNameTh || b.name,
    expectedDateStr: findLastOperatingDateOfMonth(monthYear, b.id, holidays),
  }));

  const uniqueExpectedDates = Array.from(new Set(expectedPairs.map((p) => p.expectedDateStr)));
  const salesRows = await prisma.dailySales.findMany({
    where: {
      branchId: { in: branches.map((b) => b.id) },
      dateStr: { in: uniqueExpectedDates },
    },
    select: { branchId: true, dateStr: true },
  });

  const existingSet = new Set(salesRows.map((s) => `${s.branchId}:${s.dateStr}`));

  const checked: BranchFinalSalesCheck[] = expectedPairs.map((p) => ({
    ...p,
    hasSales: existingSet.has(`${p.branchId}:${p.expectedDateStr}`),
  }));

  const missingBranches = checked.filter((c) => !c.hasSales);

  return {
    allReady: checked.length > 0 && missingBranches.length === 0,
    branches: checked,
    missingBranches,
  };
}

export async function buildMonthlyPayrollFlexMessage(
  monthYear: string
): Promise<{ message: LineMessageObject; branchCount: number }> {
  const [summary, branches] = await Promise.all([
    computeMonthlyPayrollSummary(monthYear, null),
    prisma.branch.findMany({
      where: { status: { not: 'INACTIVE' } },
      select: { id: true, code: true, name: true, displayNameTh: true },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
  ]);

  const message = buildMonthlyPayrollCarouselFlex({
    summary,
    branches,
    payrollUrl: getPayrollAppUrl(),
  });

  return { message, branchCount: branches.length };
}

export async function sendMonthlyPayrollLineSummary(params: {
  monthYear: string;
  force?: boolean;
  requireFinalSalesReady?: boolean;
  triggerSource?: string;
}): Promise<{
  sent: boolean;
  skipped?: boolean;
  monthYear: string;
  reason?: string;
  missingBranches?: BranchFinalSalesCheck[];
  lineResult?: LineSendResult;
}> {
  const {
    monthYear,
    force = false,
    requireFinalSalesReady = false,
    triggerSource = 'monthly_payroll_summary',
  } = params;

  const idempotencyKey = `monthly-payroll-summary:${monthYear}`;

  if (!force) {
    const alreadySent = await prisma.lineQuotaLog.findUnique({
      where: { idempotencyKey },
      select: { httpStatus: true },
    });
    if (alreadySent && alreadySent.httpStatus === 200) {
      return {
        sent: false,
        skipped: true,
        monthYear,
        reason: 'ALREADY_SENT',
      };
    }
  }

  if (requireFinalSalesReady && !force) {
    const readiness = await checkMonthFinalSalesReady(monthYear);
    if (!readiness.allReady) {
      return {
        sent: false,
        skipped: true,
        monthYear,
        reason: 'WAITING_FINAL_SALES',
        missingBranches: readiness.missingBranches,
      };
    }
  }

  const adminUserIds = await resolveSalesAdminLineUserIds();
  if (adminUserIds.length === 0) {
    return {
      sent: false,
      skipped: true,
      monthYear,
      reason: 'NO_ADMIN_RECIPIENTS',
    };
  }

  const { message } = await buildMonthlyPayrollFlexMessage(monthYear);

  const lineResult = await multicastLineMessages('SALES_OA', adminUserIds, [message], {
    triggerSource,
    priority: 'CRITICAL',
    idempotencyKey: force ? undefined : idempotencyKey,
  });

  return {
    sent: lineResult.ok,
    skipped: lineResult.skipped,
    monthYear,
    reason: lineResult.reason || lineResult.error,
    lineResult,
  };
}

/**
 * Safe automatic trigger called by morning cron and post-sales save hooks.
 * Never throws; checks eligibility + idempotency + final-day sales readiness before pushing.
 */
export async function maybeTriggerAutoMonthlyPayrollSummary(opts?: {
  now?: Date;
  triggerSource?: string;
}): Promise<{
  triggered: boolean;
  monthYear: string | null;
  reason?: string;
  missingBranches?: BranchFinalSalesCheck[];
}> {
  try {
    const now = opts?.now ?? new Date();
    const todayDateStr = getThaiDateStr(now);
    const { hour: nowThaiHour } = getThaiHourAndMinute(now);

    const globalHolidayToday = await prisma.storeHoliday.findFirst({
      where: { dateStr: todayDateStr, branchId: null },
      select: { id: true },
    });

    const targetMonth = resolveAutoSummaryTargetMonth({
      todayDateStr,
      nowThaiHour,
      isTodayGlobalStoreHoliday: Boolean(globalHolidayToday),
    });

    if (!targetMonth) {
      return { triggered: false, monthYear: null, reason: 'NOT_SCHEDULE_WINDOW' };
    }

    const res = await sendMonthlyPayrollLineSummary({
      monthYear: targetMonth,
      force: false,
      requireFinalSalesReady: true,
      triggerSource: opts?.triggerSource || 'auto_monthly_payroll_summary',
    });

    return {
      triggered: res.sent,
      monthYear: targetMonth,
      reason: res.reason,
      missingBranches: res.missingBranches,
    };
  } catch (err) {
    console.error('[maybeTriggerAutoMonthlyPayrollSummary Error]', err);
    return {
      triggered: false,
      monthYear: null,
      reason: err instanceof Error ? err.message : 'UNKNOWN_ERROR',
    };
  }
}
