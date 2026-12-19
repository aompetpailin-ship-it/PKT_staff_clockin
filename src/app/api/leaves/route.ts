import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { isValidDateStr } from '@/lib/dateUtils';
import {
  assertPayrollPeriodOpen,
  PayrollLockedError,
} from '@/lib/payroll/periodLock';
import {
  acquireBranchDateLocksSorted,
  recalculateDailyBonus,
} from '@/lib/payroll/recalculateDailyBonus';

export const dynamic = 'force-dynamic';

const MAX_LEAVE_RANGE_DAYS = 60;

const createLeaveSchema = z.object({
  employeeId: z.string().uuid('รหัสพนักงานไม่ถูกต้อง'),
  dateStr: z.string().trim().optional(),
  startDateStr: z.string().trim().optional(),
  endDateStr: z.string().trim().optional(),
  leaveType: z.enum([
    'SICK_LEAVE',
    'CASUAL_LEAVE',
    'ANNUAL_LEAVE',
    'HALF_DAY_MORNING',
    'HALF_DAY_AFTERNOON',
    'ABSENT',
    'COMP_DAY_OFF',
  ]),
  reason: z.string().max(400).nullable().optional(),
});

function expandIsoDateRange(startStr: string, endStr: string): string[] | null {
  if (!isValidDateStr(startStr) || !isValidDateStr(endStr)) return null;
  if (startStr > endStr) return null;

  const [sy, sm, sd] = startStr.split('-').map(Number);
  const [ey, em, ed] = endStr.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  const dates: string[] = [];
  while (cur <= end) {
    if (dates.length >= MAX_LEAVE_RANGE_DAYS) {
      return null;
    }
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const monthYear = searchParams.get('monthYear');
    const employeeId = searchParams.get('employeeId');

    const where: Record<string, unknown> = {};
    if (employeeId) where.employeeId = employeeId;
    if (monthYear) {
      where.dateStr = { startsWith: monthYear };
    }

    const leaves = await prisma.leaveRecord.findMany({
      where,
      include: {
        employee: {
          select: {
            id: true,
            fullName: true,
            nickname: true,
            role: true,
            employmentType: true,
            homeBranchId: true,
            homeBranch: {
              select: {
                id: true,
                code: true,
                slug: true,
                name: true,
                displayNameTh: true,
              },
            },
          },
        },
      },
      orderBy: { dateStr: 'desc' },
    });

    return NextResponse.json(
      { success: true, leaves },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/leaves Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายการลางานได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = createLeaveSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลการลางานไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const { employeeId, dateStr, startDateStr, endDateStr, leaveType, reason } = parsed.data;

    let datesToRecord: string[] = [];
    if (startDateStr && endDateStr) {
      const expanded = expandIsoDateRange(startDateStr, endDateStr);
      if (!expanded) {
        return NextResponse.json(
          {
            success: false,
            error: `ช่วงวันที่ไม่ถูกต้อง หรือเกินขีดจำกัดสูงสุด ${MAX_LEAVE_RANGE_DAYS} วันต่อครั้ง`,
          },
          { status: 400 }
        );
      }
      datesToRecord = expanded;
    } else if (dateStr) {
      if (!isValidDateStr(dateStr)) {
        return NextResponse.json(
          { success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)' },
          { status: 400 }
        );
      }
      datesToRecord = [dateStr];
    } else {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุวันที่ต้องการลางาน' },
        { status: 400 }
      );
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, fullName: true, homeBranchId: true },
    });
    if (!employee) {
      return NextResponse.json({ success: false, error: 'ไม่พบพนักงานที่ระบุ' }, { status: 404 });
    }

    const createdLeaves = await prisma.$transaction(async (tx) => {
      // Find any attendances on these dates so we lock-check and recalculate affected branches
      const affectedAttendances = await tx.attendance.findMany({
        where: {
          employeeId,
          dateStr: { in: datesToRecord },
        },
        select: { branchId: true, dateStr: true },
      });

      // Check PayrollPeriodLock for all involved months (homeBranch + any attended branches)
      const monthBranchChecks = new Set<string>();
      for (const d of datesToRecord) {
        monthBranchChecks.add(`${d.slice(0, 7)}|${employee.homeBranchId}`);
      }
      for (const att of affectedAttendances) {
        monthBranchChecks.add(`${att.dateStr.slice(0, 7)}|${att.branchId}`);
      }
      for (const key of monthBranchChecks) {
        const [monthYear, bId] = key.split('|');
        await assertPayrollPeriodOpen(tx, monthYear, bId);
      }

      if (affectedAttendances.length > 0) {
        await acquireBranchDateLocksSorted(tx, affectedAttendances);
      }

      const saved = [];
      for (const dStr of datesToRecord) {
        const leave = await tx.leaveRecord.upsert({
          where: {
            employeeId_dateStr: { employeeId, dateStr: dStr },
          },
          update: {
            leaveType,
            reason: reason ?? null,
            recordedBy: auth.user.username,
            status: 'APPROVED',
          },
          create: {
            employeeId,
            dateStr: dStr,
            leaveType,
            reason: reason ?? null,
            recordedBy: auth.user.username,
            status: 'APPROVED',
          },
          include: {
            employee: {
              select: {
                id: true,
                fullName: true,
                nickname: true,
                role: true,
                employmentType: true,
              },
            },
          },
        });
        saved.push(leave);
      }

      // Recalculate bonuses on every affected (branchId, dateStr)
      const uniqueBranchDates = Array.from(
        new Set(affectedAttendances.map((a) => `${a.branchId}|${a.dateStr}`))
      );
      for (const pair of uniqueBranchDates) {
        const [bId, dStr] = pair.split('|');
        await recalculateDailyBonus(tx, bId, dStr, { skipAdvisoryLock: true });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'LEAVE_UPSERT',
          entityType: 'LeaveRecord',
          entityId: saved[0]?.id ?? employeeId,
          branchId: employee.homeBranchId,
          dateStr: datesToRecord[0],
          afterJson: {
            employeeId,
            leaveType,
            datesCount: datesToRecord.length,
            startDate: datesToRecord[0],
            endDate: datesToRecord[datesToRecord.length - 1],
          },
        },
      });

      return saved;
    });

    return NextResponse.json({
      success: true,
      message: `บันทึกรายการลางานจำนวน ${createdLeaves.length} วันเรียบร้อยแล้ว`,
      leaves: createdLeaves,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[POST /api/leaves Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกรายการลางานได้' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุ ID ของรายการที่ต้องการลบ' },
        { status: 400 }
      );
    }

    const existing = await prisma.leaveRecord.findUnique({
      where: { id },
      include: { employee: { select: { homeBranchId: true } } },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการลางานที่ต้องการลบ' },
        { status: 404 }
      );
    }

    const monthYear = existing.dateStr.slice(0, 7);

    await prisma.$transaction(async (tx) => {
      const affectedAttendances = await tx.attendance.findMany({
        where: {
          employeeId: existing.employeeId,
          dateStr: existing.dateStr,
        },
        select: { branchId: true, dateStr: true },
      });

      await assertPayrollPeriodOpen(tx, monthYear, existing.employee.homeBranchId);
      for (const att of affectedAttendances) {
        await assertPayrollPeriodOpen(tx, monthYear, att.branchId);
      }

      if (affectedAttendances.length > 0) {
        await acquireBranchDateLocksSorted(tx, affectedAttendances);
      }

      await tx.leaveRecord.delete({ where: { id } });

      const uniqueBranchIds = Array.from(new Set(affectedAttendances.map((a) => a.branchId)));
      for (const bId of uniqueBranchIds) {
        await recalculateDailyBonus(tx, bId, existing.dateStr, { skipAdvisoryLock: true });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'LEAVE_DELETE',
          entityType: 'LeaveRecord',
          entityId: id,
          branchId: existing.employee.homeBranchId,
          dateStr: existing.dateStr,
          beforeJson: {
            employeeId: existing.employeeId,
            dateStr: existing.dateStr,
            leaveType: existing.leaveType,
          },
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: 'ลบรายการลางานและคำนวณโบนัสใหม่เรียบร้อยแล้ว',
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[DELETE /api/leaves Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถลบรายการลางานได้' },
      { status: 500 }
    );
  }
}
