import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getThaiDateStr, getThaiHourAndMinute } from '@/lib/dateUtils';
import {
  MorningDigestBranchAlert,
  sendLineMorningDigestAlert,
} from '@/lib/line';
import { maybeTriggerAutoMonthlyPayrollSummary } from '@/lib/payroll/monthlyLineSummary';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function verifyCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get('authorization')?.trim();
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getBranchMinRequiredStaff(branch: {
  code: string;
  minStaffWeekday?: number | null;
  minStaffWeekend?: number | null;
}, isWeekend: boolean): number {
  if (isWeekend && typeof branch.minStaffWeekend === 'number' && branch.minStaffWeekend > 0) {
    return branch.minStaffWeekend;
  }
  if (!isWeekend && typeof branch.minStaffWeekday === 'number' && branch.minStaffWeekday > 0) {
    return branch.minStaffWeekday;
  }
  const code = (branch.code || '').toUpperCase();
  if (code.includes('B1')) return isWeekend ? 5 : 4;
  return isWeekend ? 4 : 3;
}

export async function GET(request: Request) {
  return handleAudit(request);
}

export async function POST(request: Request) {
  return handleAudit(request);
}

async function handleAudit(request: Request) {
  const isCronAuthorized = verifyCronSecret(request);
  let isAdminManual = false;

  if (!isCronAuthorized) {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;
    isAdminManual = true;
  }

  try {
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get('dateStr');
    // Only authenticated Admins may force re-audit before cutoff or re-notify
    const force = isAdminManual && (searchParams.get('force') === '1' || searchParams.get('force') === 'true');

    const now = new Date();
    const todayBkk = getThaiDateStr(now);
    const dateStr = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayBkk;
    const isToday = dateStr === todayBkk;

    const { hour: nowHour, minute: nowMin } = getThaiHourAndMinute(now);
    const nowTotalMins = nowHour * 60 + nowMin;
    const auditedAtBkk = `${String(nowHour).padStart(2, '0')}:${String(nowMin).padStart(2, '0')}`;

    const dayOfWeek = new Date(`${dateStr}T12:00:00Z`).getUTCDay(); // 0=Sun, 6=Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    const [branches, existingLogs, storeHolidays] = await Promise.all([
      prisma.branch.findMany({
        where: { status: { not: 'INACTIVE' } },
        include: {
          schedules: {
            where: { dayOfWeek },
          },
        },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      prisma.morningAuditLog.findMany({
        where: { dateStr },
      }),
      prisma.storeHoliday.findMany({
        where: { dateStr },
        select: { branchId: true, name: true },
      }),
    ]);

    const existingLogByBranchId = new Map(existingLogs.map((l) => [l.branchId, l]));

    const auditResults: Array<Record<string, unknown>> = [];
    const digestAlerts: MorningDigestBranchAlert[] = [];

    for (const b of branches) {
      const holiday = storeHolidays.find((h) => h.branchId === null || h.branchId === b.id);
      if (holiday) {
        auditResults.push({
          branchId: b.id,
          branchName: b.name,
          branchCode: b.code,
          dateStr,
          skipped: true,
          skipReason: `STORE_HOLIDAY (${holiday.name})`,
        });
        continue;
      }

      const schedule = b.schedules[0];
      const isB4 = b.code.toUpperCase().includes('B4') || b.slug === 'pinklao';
      const shiftStartTime = schedule?.shiftStartTime || b.shiftStartTime || (isB4 ? '10:15' : '09:00');
      const absentCutoffMins = b.absentCutoffMins > 0 ? b.absentCutoffMins : 30;

      const [startHour, startMin] = shiftStartTime.split(':').map((v) => parseInt(v, 10) || 0);
      const cutoffTotalMins = startHour * 60 + startMin + absentCutoffMins;
      const cutoffHour = Math.floor(cutoffTotalMins / 60);
      const cutoffMin = cutoffTotalMins % 60;
      const cutoffTime = `${String(cutoffHour).padStart(2, '0')}:${String(cutoffMin).padStart(2, '0')}`;

      // 1. Skip branches whose morning shift cutoff has not yet passed (fixes B4 09:30 false positive!)
      if (isToday && !force && nowTotalMins < cutoffTotalMins) {
        auditResults.push({
          branchId: b.id,
          branchName: b.name,
          branchCode: b.code,
          shiftStartTime,
          cutoffTime,
          dateStr,
          skipped: true,
          skipReason: `BEFORE_CUTOFF (now=${auditedAtBkk} < cutoff=${cutoffTime})`,
        });
        continue;
      }

      // 2. Skip branches already audited for this date (prevents double-send across 09:35 & 10:50 crons)
      const prevLog = existingLogByBranchId.get(b.id);
      if (prevLog && !force) {
        auditResults.push({
          branchId: b.id,
          branchName: b.name,
          branchCode: b.code,
          shiftStartTime,
          cutoffTime,
          dateStr,
          skipped: true,
          skipReason: 'ALREADY_AUDITED_TODAY',
          previousAudit: {
            clockedInCount: prevLog.clockedInCount,
            minRequiredStaff: prevLog.minRequiredStaff,
            isUnderstaffed: prevLog.isUnderstaffed,
            notifiedAt: prevLog.notifiedAt,
          },
        });
        continue;
      }

      const minRequiredStaff = getBranchMinRequiredStaff(b, isWeekend);

      const attendances = await prisma.attendance.findMany({
        where: {
          branchId: b.id,
          dateStr,
        },
        include: {
          employee: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
              employmentType: true,
            },
          },
        },
        orderBy: { clockInAt: 'asc' },
      });

      const empMap = new Map<string, string>();
      for (const att of attendances) {
        if (att.employee && att.employee.employmentType !== 'PART_TIME') {
          if (!empMap.has(att.employeeId)) {
            empMap.set(
              att.employeeId,
              att.employee.nickname
                ? `${att.employee.fullName} (${att.employee.nickname})`
                : att.employee.fullName || 'พนักงาน'
            );
          }
        }
      }

      const clockedInCount = empMap.size;
      const clockedInStaffNames = Array.from(empMap.values());
      const missingCount = Math.max(0, minRequiredStaff - clockedInCount);
      const isUnderstaffed = clockedInCount < minRequiredStaff;

      // Record audit outcome idempotently in MorningAuditLog
      await prisma.morningAuditLog.upsert({
        where: {
          branchId_dateStr: {
            branchId: b.id,
            dateStr,
          },
        },
        create: {
          branchId: b.id,
          dateStr,
          clockedInCount,
          minRequiredStaff,
          isUnderstaffed,
          notifiedAt: null,
        },
        update: {
          clockedInCount,
          minRequiredStaff,
          isUnderstaffed,
        },
      });

      if (isUnderstaffed) {
        digestAlerts.push({
          branchId: b.id,
          branchName: b.name,
          shiftStartTime,
          cutoffTime,
          clockedInCount,
          minRequiredStaff,
          missingCount,
          clockedInStaffNames,
        });
      }

      auditResults.push({
        branchId: b.id,
        branchName: b.name,
        branchCode: b.code,
        shiftStartTime,
        cutoffTime,
        dateStr,
        minRequiredStaff,
        clockedInCount,
        missingCount,
        isUnderstaffed,
        clockedInStaffNames,
        skipped: false,
      });
    }

    // Batch ALL understaffed branches due in this window into 1 SINGLE LINE digest push
    let lineResult = null;
    if (digestAlerts.length > 0) {
      lineResult = await sendLineMorningDigestAlert({
        dateStr,
        auditedAtBkk,
        alerts: digestAlerts,
      });

      if (lineResult.ok) {
        const notifiedAt = new Date();
        await prisma.morningAuditLog.updateMany({
          where: {
            dateStr,
            branchId: { in: digestAlerts.map((a) => a.branchId) },
          },
          data: { notifiedAt },
        });
      }
    }

    // Auto-trigger monthly payroll Flex summary on 1st of month (~10:00 ICT) or month-end all-branch holiday (e.g. Dec 31)
    const monthlyPayrollSummaryResult = await maybeTriggerAutoMonthlyPayrollSummary({
      now,
      triggerSource: 'cron_monthly_payroll_summary',
    });

    return NextResponse.json({
      success: true,
      message: `ประมวลผลเช็กพนักงานกะเช้า (${auditedAtBkk} น.) เรียบร้อยแล้ว`,
      dateStr,
      auditedAtBkk,
      understaffedBranchCount: digestAlerts.length,
      lineDigestResult: lineResult,
      monthlyPayrollSummaryResult,
      auditResults,
    });
  } catch (error) {
    console.error('[Morning Audit Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบพนักงานกะเช้า' },
      { status: 500 }
    );
  }
}
