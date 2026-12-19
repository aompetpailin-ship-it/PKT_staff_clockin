import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hashPassword, requireAuth } from '@/lib/auth';
import { getThaiMonthYearStr } from '@/lib/dateUtils';
import { recalculateEmployeeMonthBonuses } from '@/lib/payroll/recalculateDailyBonus';

export const dynamic = 'force-dynamic';

const employeeUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  lineUserId: z.string().trim().min(1).max(128).optional(),
  fullName: z.string().trim().min(1).max(120).optional(),
  nickname: z.string().trim().max(60).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  pinCode: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'รหัส PIN ต้องเป็นตัวเลข 4-6 หลัก')
    .optional(),
  role: z.enum(['STAFF', 'MANAGER', 'ADMIN']).optional(),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME']).optional(),
  homeBranchId: z.string().uuid().optional(),
  canRoam: z.boolean().optional(),
  isActive: z.boolean().optional(),
  hiredAt: z.string().nullable().optional(),
  shiftProfile: z.enum(['BRANCH_DEFAULT', 'MORNING', 'EVENING', 'SPLIT_SHIFT']).optional(),
  customShiftStartTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'รูปแบบเวลาเริ่มกะต้องเป็น HH:MM (เช่น 17:00)')
    .nullable()
    .optional()
    .or(z.literal('')),
  customEveningStartTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'รูปแบบเวลาเริ่มกะเย็นต้องเป็น HH:MM (เช่น 18:00)')
    .nullable()
    .optional()
    .or(z.literal('')),
  morningPrepExemptLate: z.boolean().optional(),
  excludeFromSalesBonus: z.boolean().optional(),
  avatarUrl: z.string().max(1_000_000).nullable().optional(),
  resetDeviceBinding: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const includeInactive = searchParams.get('includeInactive') === '1';
    const includeAvatar = searchParams.get('includeAvatar') === '1';
    const lineUserId = searchParams.get('lineUserId');

    const selectFields = {
      id: true,
      lineUserId: true,
      fullName: true,
      nickname: true,
      phone: true,
      boundDeviceId: true,
      role: true,
      employmentType: true,
      homeBranchId: true,
      canRoam: true,
      isActive: true,
      hiredAt: true,
      shiftProfile: true,
      customShiftStartTime: true,
      customEveningStartTime: true,
      morningPrepExemptLate: true,
      excludeFromSalesBonus: true,
      createdAt: true,
      updatedAt: true,
      ...(includeAvatar ? { avatarUrl: true } : {}),
      homeBranch: {
        select: {
          id: true,
          code: true,
          slug: true,
          name: true,
          displayNameTh: true,
        },
      },
    };

    if (lineUserId) {
      const employee = await prisma.employee.findUnique({
        where: { lineUserId },
        select: selectFields,
      });
      return NextResponse.json(
        { success: true, employee },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const employees = await prisma.employee.findMany({
      where: includeInactive ? {} : { isActive: true },
      select: selectFields,
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    });

    return NextResponse.json(
      { success: true, employees },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/employees Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลพนักงานได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = employeeUpsertSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลพนักงานไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const parsedHiredAt =
      data.hiredAt === undefined
        ? undefined
        : data.hiredAt === null || data.hiredAt === ''
        ? null
        : new Date(`${data.hiredAt.slice(0, 10)}T00:00:00+07:00`);

    if (parsedHiredAt && isNaN(parsedHiredAt.getTime())) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบวันที่เริ่มงาน (hiredAt) ไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const pinHash = data.pinCode ? await hashPassword(data.pinCode) : undefined;

    let employee;
    let recalculatedBonusDays = 0;
    if (data.id) {
      const existing = await prisma.employee.findUnique({ where: { id: data.id } });
      if (!existing) {
        return NextResponse.json(
          { success: false, error: 'ไม่พบข้อมูลพนักงานที่ต้องการแก้ไข' },
          { status: 404 }
        );
      }

      employee = await prisma.employee.update({
        where: { id: data.id },
        data: {
          ...(data.fullName ? { fullName: data.fullName } : {}),
          ...(data.nickname !== undefined ? { nickname: data.nickname } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.pinCode ? { pinCode: data.pinCode, pinHash } : {}),
          ...(data.role ? { role: data.role } : {}),
          ...(data.employmentType ? { employmentType: data.employmentType } : {}),
          ...(data.homeBranchId ? { homeBranchId: data.homeBranchId } : {}),
          ...(data.canRoam !== undefined ? { canRoam: data.canRoam } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          ...(parsedHiredAt !== undefined ? { hiredAt: parsedHiredAt } : {}),
          ...(data.shiftProfile !== undefined ? { shiftProfile: data.shiftProfile } : {}),
          ...(data.customShiftStartTime !== undefined
            ? { customShiftStartTime: data.customShiftStartTime || null }
            : {}),
          ...(data.customEveningStartTime !== undefined
            ? { customEveningStartTime: data.customEveningStartTime || null }
            : {}),
          ...(data.morningPrepExemptLate !== undefined
            ? { morningPrepExemptLate: data.morningPrepExemptLate }
            : {}),
          ...(data.excludeFromSalesBonus !== undefined
            ? { excludeFromSalesBonus: data.excludeFromSalesBonus }
            : {}),
          ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
          ...(data.resetDeviceBinding ? { boundDeviceId: null } : {}),
        },
        select: {
          id: true,
          lineUserId: true,
          fullName: true,
          nickname: true,
          phone: true,
          boundDeviceId: true,
          role: true,
          employmentType: true,
          homeBranchId: true,
          canRoam: true,
          isActive: true,
          hiredAt: true,
          shiftProfile: true,
          customShiftStartTime: true,
          customEveningStartTime: true,
          morningPrepExemptLate: true,
          excludeFromSalesBonus: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      const bonusEligibilityChanged =
        (data.excludeFromSalesBonus !== undefined &&
          data.excludeFromSalesBonus !== existing.excludeFromSalesBonus) ||
        (data.employmentType !== undefined &&
          data.employmentType !== existing.employmentType);

      if (bonusEligibilityChanged) {
        const currentMonth = getThaiMonthYearStr();
        const recalcSummary = await recalculateEmployeeMonthBonuses(
          prisma,
          employee.id,
          currentMonth
        );
        recalculatedBonusDays = recalcSummary.recalculatedCount;
      }

      await prisma.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'EMPLOYEE_UPDATE',
          entityType: 'Employee',
          entityId: employee.id,
          branchId: employee.homeBranchId,
          afterJson: {
            fullName: employee.fullName,
            role: employee.role,
            employmentType: employee.employmentType,
            excludeFromSalesBonus: employee.excludeFromSalesBonus,
            isActive: employee.isActive,
            resetDeviceBinding: Boolean(data.resetDeviceBinding),
            pinChanged: Boolean(data.pinCode),
            recalculatedBonusDays,
          },
        },
      });
    } else {
      if (!data.fullName) {
        return NextResponse.json(
          { success: false, error: 'กรุณาระบุชื่อ-นามสกุลพนักงาน' },
          { status: 400 }
        );
      }

      let homeBranchId = data.homeBranchId;
      if (!homeBranchId) {
        const firstBranch = await prisma.branch.findFirst({ orderBy: { sortOrder: 'asc' } });
        if (!firstBranch) {
          return NextResponse.json(
            { success: false, error: 'ไม่พบข้อมูลสาขาในระบบ' },
            { status: 400 }
          );
        }
        homeBranchId = firstBranch.id;
      }

      const pinToSet = data.pinCode || '1234';
      const createdPinHash = pinHash || (await hashPassword(pinToSet));
      const generatedLineId = data.lineUserId || `LINE_EMP_${Date.now()}`;

      employee = await prisma.employee.upsert({
        where: { lineUserId: generatedLineId },
        update: {
          fullName: data.fullName,
          nickname: data.nickname ?? null,
          phone: data.phone ?? null,
          ...(data.pinCode ? { pinCode: data.pinCode, pinHash: createdPinHash } : {}),
          role: data.role || 'STAFF',
          employmentType: data.employmentType || 'FULL_TIME',
          homeBranchId,
          canRoam: data.canRoam ?? true,
          isActive: data.isActive ?? true,
          ...(parsedHiredAt !== undefined ? { hiredAt: parsedHiredAt } : {}),
          ...(data.shiftProfile !== undefined ? { shiftProfile: data.shiftProfile } : {}),
          ...(data.customShiftStartTime !== undefined
            ? { customShiftStartTime: data.customShiftStartTime || null }
            : {}),
          ...(data.customEveningStartTime !== undefined
            ? { customEveningStartTime: data.customEveningStartTime || null }
            : {}),
          ...(data.morningPrepExemptLate !== undefined
            ? { morningPrepExemptLate: data.morningPrepExemptLate }
            : {}),
          ...(data.excludeFromSalesBonus !== undefined
            ? { excludeFromSalesBonus: data.excludeFromSalesBonus }
            : {}),
          ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
          ...(data.resetDeviceBinding ? { boundDeviceId: null } : {}),
        },
        create: {
          lineUserId: generatedLineId,
          fullName: data.fullName,
          nickname: data.nickname ?? null,
          phone: data.phone ?? null,
          pinCode: pinToSet,
          pinHash: createdPinHash,
          role: data.role || 'STAFF',
          employmentType: data.employmentType || 'FULL_TIME',
          homeBranchId,
          canRoam: data.canRoam ?? true,
          isActive: data.isActive ?? true,
          hiredAt: parsedHiredAt ?? new Date(),
          shiftProfile: data.shiftProfile || 'BRANCH_DEFAULT',
          customShiftStartTime: data.customShiftStartTime || null,
          customEveningStartTime: data.customEveningStartTime || null,
          morningPrepExemptLate: Boolean(data.morningPrepExemptLate),
          excludeFromSalesBonus: Boolean(data.excludeFromSalesBonus),
          avatarUrl: data.avatarUrl ?? null,
        },
        select: {
          id: true,
          lineUserId: true,
          fullName: true,
          nickname: true,
          phone: true,
          boundDeviceId: true,
          role: true,
          employmentType: true,
          homeBranchId: true,
          canRoam: true,
          isActive: true,
          hiredAt: true,
          shiftProfile: true,
          customShiftStartTime: true,
          customEveningStartTime: true,
          morningPrepExemptLate: true,
          excludeFromSalesBonus: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await prisma.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'EMPLOYEE_CREATE',
          entityType: 'Employee',
          entityId: employee.id,
          branchId: employee.homeBranchId,
          afterJson: {
            fullName: employee.fullName,
            role: employee.role,
            employmentType: employee.employmentType,
            excludeFromSalesBonus: employee.excludeFromSalesBonus,
          },
        },
      });
    }

    return NextResponse.json({ success: true, employee, recalculatedBonusDays });
  } catch (error) {
    console.error('[POST /api/employees Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกข้อมูลพนักงานได้' },
      { status: 500 }
    );
  }
}

/**
 * Soft-archive employee (isActive = false) instead of hard-deleting historical attendance & bonus payouts.
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุ ID พนักงานที่ต้องการปิดการใช้งาน' },
        { status: 400 }
      );
    }

    const existing = await prisma.employee.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลพนักงาน' },
        { status: 404 }
      );
    }

    await prisma.$transaction([
      prisma.employee.update({
        where: { id },
        data: { isActive: false },
      }),
      prisma.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'EMPLOYEE_ARCHIVE',
          entityType: 'Employee',
          entityId: id,
          branchId: existing.homeBranchId,
          beforeJson: { isActive: existing.isActive, fullName: existing.fullName },
          afterJson: { isActive: false },
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      message: 'ปิดการใช้งานพนักงานเรียบร้อยแล้ว (ประวัติลงเวลาและโบนัสเดิมยังคงถูกเก็บรักษาไว้)',
    });
  } catch (error) {
    console.error('[DELETE /api/employees Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถปิดการใช้งานพนักงานได้' },
      { status: 500 }
    );
  }
}
