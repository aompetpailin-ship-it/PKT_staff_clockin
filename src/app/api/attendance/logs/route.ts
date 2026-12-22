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
  acquireBranchDateLock,
  acquireBranchDateLocksSorted,
  recalculateDailyBonus,
} from '@/lib/payroll/recalculateDailyBonus';
import { isAutoClosedShiftNote, stripAutoClosedNote } from '@/lib/payroll/partTimeHours';

export const dynamic = 'force-dynamic';

const createManualAttendanceSchema = z.object({
  employeeId: z.string().uuid('รหัสพนักงานไม่ถูกต้อง'),
  branchId: z.string().uuid('รหัสสาขาไม่ถูกต้อง'),
  dateStr: z.string().trim().min(8).max(20),
  clockInTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .default('09:30'),
  clockOutTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  status: z
    .enum(['ON_TIME', 'LATE', 'ABSENT', 'LEAVE', 'COVER_SHIFT', 'HALF_DAY'])
    .default('ON_TIME'),
  shiftType: z
    .enum([
      'FULL_DAY',
      'HALF_DAY',
      'COVER_SHIFT',
      'EMERGENCY_COVER',
      'EVENING_SHIFT',
      'MORNING_PREP',
      'DAY_OFF_EVENING',
    ])
    .optional(),
  lateMinutes: z.coerce.number().int().min(0).max(720).default(0),
  notes: z.string().max(400).optional().default(''),
});

const patchAttendanceSchema = z.object({
  attendanceId: z.string().uuid('รหัสรายการเข้างานไม่ถูกต้อง'),
  branchId: z.string().uuid().optional(),
  dateStr: z.string().trim().optional(),
  clockInTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  clockOutTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  status: z
    .enum(['ON_TIME', 'LATE', 'ABSENT', 'LEAVE', 'COVER_SHIFT', 'HALF_DAY'])
    .optional(),
  shiftType: z
    .enum([
      'FULL_DAY',
      'HALF_DAY',
      'COVER_SHIFT',
      'EMERGENCY_COVER',
      'EVENING_SHIFT',
      'MORNING_PREP',
      'DAY_OFF_EVENING',
    ])
    .optional(),
  lateMinutes: z.coerce.number().int().min(0).max(720).optional(),
  notes: z.string().max(400).nullable().optional(),
});

function normalizeIsoOrThaiDate(raw: string): string | null {
  const clean = raw.trim().replace(/\//g, '-');
  if (isValidDateStr(clean)) return clean;

  const parts = clean.split('-');
  if (parts.length !== 3) return null;

  if (parts[0].length === 4) {
    const candidate = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    return isValidDateStr(candidate) ? candidate : null;
  }

  if (parts[2].length === 4) {
    let year = parseInt(parts[2], 10);
    if (year > 2400) year -= 543; // Buddhist Era -> CE
    const p0 = parseInt(parts[0], 10);
    const p1 = parseInt(parts[1], 10);
    // Prefer Thai DD-MM-YYYY
    const dmy = `${year}-${String(p1).padStart(2, '0')}-${String(p0).padStart(2, '0')}`;
    if (isValidDateStr(dmy)) return dmy;
    const mdy = `${year}-${String(p0).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    return isValidDateStr(mdy) ? mdy : null;
  }

  return null;
}

function inferShiftType(
  explicitShiftType: string | undefined,
  status: string,
  notes: string | null | undefined
): string {
  if (explicitShiftType) return explicitShiftType;
  if (status === 'COVER_SHIFT') return 'COVER_SHIFT';
  if (status === 'HALF_DAY') return 'HALF_DAY';
  if (notes?.includes('ฉุกเฉิน')) return 'EMERGENCY_COVER';
  if (notes?.includes('เข้ากะแทน')) return 'COVER_SHIFT';
  if (notes?.includes('มาบ่าย')) return 'HALF_DAY';
  return 'FULL_DAY';
}

const SAFE_EMPLOYEE_SELECT = {
  id: true,
  fullName: true,
  nickname: true,
  role: true,
  employmentType: true,
  homeBranchId: true,
  isActive: true,
};

const SAFE_BRANCH_SELECT = {
  id: true,
  code: true,
  slug: true,
  name: true,
  displayNameTh: true,
};

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get('branchId');
    const employeeId = searchParams.get('employeeId');
    const dateStr = searchParams.get('dateStr');
    const monthYear = searchParams.get('monthYear');

    const where: Record<string, unknown> = {};
    if (branchId) where.branchId = branchId;
    if (employeeId) where.employeeId = employeeId;
    if (dateStr) {
      where.dateStr = dateStr;
    } else if (monthYear) {
      where.dateStr = { startsWith: monthYear };
    }

    const logs = await prisma.attendance.findMany({
      where,
      include: {
        employee: { select: SAFE_EMPLOYEE_SELECT },
        branch: { select: SAFE_BRANCH_SELECT },
      },
      orderBy: { clockInAt: 'desc' },
    });

    return NextResponse.json(
      { success: true, logs },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/attendance/logs Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดประวัติการเข้างานได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = createManualAttendanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลการลงเวลาไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedDate = normalizeIsoOrThaiDate(data.dateStr);
    if (!normalizedDate) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)' },
        { status: 400 }
      );
    }

    const [branch, employee] = await Promise.all([
      prisma.branch.findUnique({ where: { id: data.branchId } }),
      prisma.employee.findUnique({ where: { id: data.employeeId } }),
    ]);

    if (!branch) {
      return NextResponse.json({ success: false, error: 'ไม่พบสาขาที่ระบุ' }, { status: 404 });
    }
    if (!employee) {
      return NextResponse.json({ success: false, error: 'ไม่พบพนักงานที่ระบุ' }, { status: 404 });
    }

    const [inH, inM] = data.clockInTime.split(':').map(Number);
    const clockInAt = new Date(
      `${normalizedDate}T${String(inH).padStart(2, '0')}:${String(inM).padStart(2, '0')}:00+07:00`
    );

    let clockOutAt: Date | null = null;
    if (data.clockOutTime) {
      const [outH, outM] = data.clockOutTime.split(':').map(Number);
      clockOutAt = new Date(
        `${normalizedDate}T${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}:00+07:00`
      );
    }

    let calculatedLate = data.lateMinutes;
    if (data.status === 'ON_TIME' || data.status === 'COVER_SHIFT' || data.status === 'HALF_DAY') {
      calculatedLate = 0;
    }

    let finalNotes = data.notes ? data.notes.trim() : 'บันทึกเวลาเข้างานด้วยตนเอง';
    if (!finalNotes.includes('Admin')) {
      finalNotes = `${finalNotes} (บันทึกโดย Admin: ${auth.user.username})`;
    }

    const shiftType = inferShiftType(data.shiftType, data.status, finalNotes);
    const monthYear = normalizedDate.slice(0, 7);

    const attendance = await prisma.$transaction(async (tx) => {
      await assertPayrollPeriodOpen(tx, monthYear, branch.id);
      await acquireBranchDateLock(tx, branch.id, normalizedDate);

      const created = await tx.attendance.create({
        data: {
          employeeId: employee.id,
          branchId: branch.id,
          dateStr: normalizedDate,
          clockInAt,
          clockOutAt,
          clockInPhotoUrl: null,
          verificationMethod: 'MANAGER_OVERRIDE',
          shiftType,
          deviceId: employee.boundDeviceId || 'DEV_ADMIN_MANUAL',
          clockInLat: branch.latitude,
          clockInLng: branch.longitude,
          distanceMeters: 0,
          lateMinutes: calculatedLate,
          status: data.status,
          notes: finalNotes,
        },
        include: {
          employee: { select: SAFE_EMPLOYEE_SELECT },
          branch: { select: SAFE_BRANCH_SELECT },
        },
      });

      await recalculateDailyBonus(tx, branch.id, normalizedDate, { skipAdvisoryLock: true });

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'ATTENDANCE_MANUAL_CREATE',
          entityType: 'Attendance',
          entityId: created.id,
          branchId: branch.id,
          dateStr: normalizedDate,
          afterJson: {
            employeeId: employee.id,
            status: data.status,
            shiftType,
            lateMinutes: calculatedLate,
          },
        },
      });

      return created;
    });

    return NextResponse.json({
      success: true,
      message: `บันทึกเวลาเข้างานของ ${employee.fullName} (${normalizedDate}) และอัปเดตโบนัสเรียบร้อยแล้ว`,
      attendance,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[POST /api/attendance/logs Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกเวลาเข้างานได้' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = patchAttendanceSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลแก้ไขการเข้างานไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const existing = await prisma.attendance.findUnique({
      where: { id: data.attendanceId },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการเข้างานที่ต้องการแก้ไข' },
        { status: 404 }
      );
    }

    const newBranchId = data.branchId ?? existing.branchId;
    const newDateStr = data.dateStr ? normalizeIsoOrThaiDate(data.dateStr) : existing.dateStr;
    if (!newDateStr) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบวันที่ใหม่ไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const oldMonth = existing.dateStr.slice(0, 7);
    const newMonth = newDateStr.slice(0, 7);

    const updateData: Record<string, unknown> = {
      branchId: newBranchId,
      dateStr: newDateStr,
    };

    if (data.status !== undefined) {
      updateData.status = data.status;
      if (data.status === 'ON_TIME' || data.status === 'COVER_SHIFT' || data.status === 'HALF_DAY') {
        updateData.lateMinutes = 0;
      }
      updateData.verificationMethod = 'MANAGER_OVERRIDE';
    }

    if (data.lateMinutes !== undefined) {
      updateData.lateMinutes = data.lateMinutes;
    }

    if (data.clockInTime) {
      const [inH, inM] = data.clockInTime.split(':').map(Number);
      updateData.clockInAt = new Date(
        `${newDateStr}T${String(inH).padStart(2, '0')}:${String(inM).padStart(2, '0')}:00+07:00`
      );
    }

    if (data.clockOutTime !== undefined) {
      if (data.clockOutTime === null) {
        updateData.clockOutAt = null;
      } else {
        const [outH, outM] = data.clockOutTime.split(':').map(Number);
        const parsedOut = new Date(
          `${newDateStr}T${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}:00+07:00`
        );
        const effectiveIn = (updateData.clockInAt as Date | undefined) ?? existing.clockInAt;
        // Support cross-midnight clock-out (e.g., 17:00 -> 00:30 next day)
        if (parsedOut.getTime() <= effectiveIn.getTime()) {
          parsedOut.setTime(parsedOut.getTime() + 24 * 60 * 60 * 1000);
        }
        updateData.clockOutAt = parsedOut;
      }
    }

    let finalNotes = existing.notes;
    const manuallyFixedClockOut =
      data.clockOutTime !== undefined && data.clockOutTime !== null;
    if (
      data.notes !== undefined ||
      data.status !== undefined ||
      (manuallyFixedClockOut && isAutoClosedShiftNote(existing.notes))
    ) {
      const rawBase =
        data.notes !== undefined && data.notes !== null
          ? data.notes
          : existing.notes || '';
      const baseText = (
        manuallyFixedClockOut ? stripAutoClosedNote(rawBase) : rawBase
      ).trim();
      const tag = `(แก้ไขโดย Admin: ${auth.user.username})`;
      finalNotes = baseText.includes('แก้ไขโดย Admin')
        ? baseText
        : baseText
        ? `${baseText} ${tag}`
        : tag;
      updateData.notes = finalNotes;
    }

    const effectiveStatus = (data.status ?? existing.status) as string;
    updateData.shiftType = inferShiftType(data.shiftType, effectiveStatus, finalNotes);

    const updated = await prisma.$transaction(async (tx) => {
      // Lock-check BOTH old and new periods if attendance moves across branch/date!
      await assertPayrollPeriodOpen(tx, oldMonth, existing.branchId);
      if (newMonth !== oldMonth || newBranchId !== existing.branchId) {
        await assertPayrollPeriodOpen(tx, newMonth, newBranchId);
      }

      const affectedKeys = [{ branchId: existing.branchId, dateStr: existing.dateStr }];
      if (newBranchId !== existing.branchId || newDateStr !== existing.dateStr) {
        affectedKeys.push({ branchId: newBranchId, dateStr: newDateStr });
      }

      // Acquire advisory locks in deterministic sorted key order (deadlock-free)
      await acquireBranchDateLocksSorted(tx, affectedKeys);

      const saved = await tx.attendance.update({
        where: { id: existing.id },
        data: updateData,
        include: {
          employee: { select: SAFE_EMPLOYEE_SELECT },
          branch: { select: SAFE_BRANCH_SELECT },
        },
      });

      // Recalculate bonuses for BOTH old and new (branchId, dateStr)
      for (const key of affectedKeys) {
        await recalculateDailyBonus(tx, key.branchId, key.dateStr, { skipAdvisoryLock: true });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'ATTENDANCE_UPDATE',
          entityType: 'Attendance',
          entityId: saved.id,
          branchId: newBranchId,
          dateStr: newDateStr,
          beforeJson: {
            branchId: existing.branchId,
            dateStr: existing.dateStr,
            status: existing.status,
            shiftType: existing.shiftType,
            notes: existing.notes,
          },
          afterJson: {
            branchId: saved.branchId,
            dateStr: saved.dateStr,
            status: saved.status,
            shiftType: saved.shiftType,
            notes: saved.notes,
          },
        },
      });

      return saved;
    });

    return NextResponse.json({
      success: true,
      message: 'บันทึกการแก้ไขและอัปเดตโบนัสเรียบร้อยแล้ว',
      attendance: updated,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[PATCH /api/attendance/logs Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถแก้ไขข้อมูลการเข้างานได้' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const attendanceId = searchParams.get('attendanceId');

    if (!attendanceId) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุรหัสประวัติการเข้างาน (attendanceId)' },
        { status: 400 }
      );
    }

    const existing = await prisma.attendance.findUnique({
      where: { id: attendanceId },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการเข้างานที่ต้องการลบ' },
        { status: 404 }
      );
    }

    const monthYear = existing.dateStr.slice(0, 7);

    await prisma.$transaction(async (tx) => {
      await assertPayrollPeriodOpen(tx, monthYear, existing.branchId);
      await acquireBranchDateLock(tx, existing.branchId, existing.dateStr);

      await tx.attendance.delete({
        where: { id: attendanceId },
      });

      await recalculateDailyBonus(tx, existing.branchId, existing.dateStr, {
        skipAdvisoryLock: true,
      });

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'ATTENDANCE_DELETE',
          entityType: 'Attendance',
          entityId: attendanceId,
          branchId: existing.branchId,
          dateStr: existing.dateStr,
          beforeJson: {
            employeeId: existing.employeeId,
            branchId: existing.branchId,
            dateStr: existing.dateStr,
            status: existing.status,
          },
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: 'ลบรายการประวัติการเข้างานและคำนวณโบนัสใหม่เรียบร้อยแล้ว',
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[DELETE /api/attendance/logs Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถลบรายการประวัติการเข้างานได้' },
      { status: 500 }
    );
  }
}
