import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { isValidMonthYearStr } from '@/lib/dateUtils';
import { toDecimal } from '@/lib/money';
import {
  lockPayrollPeriod,
  unlockPayrollPeriod,
} from '@/lib/payroll/periodLock';
import { computeMonthlyPayrollSummary } from '@/lib/payroll/summary';

export const dynamic = 'force-dynamic';

const lockRequestSchema = z.object({
  monthYear: z.string().trim().refine(isValidMonthYearStr, 'รูปแบบเดือนไม่ถูกต้อง (YYYY-MM)'),
  branchId: z.string().uuid().nullable().optional(),
});

const unlockRequestSchema = z.object({
  monthYear: z.string().trim().refine(isValidMonthYearStr, 'รูปแบบเดือนไม่ถูกต้อง (YYYY-MM)'),
  branchId: z.string().uuid().nullable().optional(),
  unlockReason: z
    .string()
    .trim()
    .min(3, 'กรุณาระบุเหตุผลการปลดล็อกอย่างน้อย 3 ตัวอักษร')
    .max(500),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const monthYear = searchParams.get('monthYear');

    const locks = await prisma.payrollPeriodLock.findMany({
      where: monthYear ? { monthYear } : {},
      include: {
        branch: {
          select: { id: true, code: true, slug: true, name: true, displayNameTh: true },
        },
        lockedByUser: {
          select: { id: true, username: true, displayName: true },
        },
        unlockedByUser: {
          select: { id: true, username: true, displayName: true },
        },
      },
      orderBy: [{ monthYear: 'desc' }, { updatedAt: 'desc' }],
    });

    return NextResponse.json(
      { success: true, locks },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/payroll/locks Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดสถานะการล็อกงวดเงินเดือนได้' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/payroll/locks
 * Lock a payroll period (global or branch-scoped), persisting MonthlyDiligence & immutable snapshotJson.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = lockRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลการล็อกงวดเงินเดือนไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const { monthYear, branchId = null } = parsed.data;

    // Compute fresh summary snapshot before locking
    const summary = await computeMonthlyPayrollSummary(monthYear, branchId, {
      bypassSnapshot: true,
    });

    // Persist MonthlyDiligence rows to match the locked snapshot
    const allEmpRows = [...summary.fullTimePayroll, ...summary.partTimePayroll];
    await prisma.$transaction(
      allEmpRows.map((row) =>
        prisma.monthlyDiligence.upsert({
          where: {
            employeeId_monthYear: {
              employeeId: row.employee.id,
              monthYear,
            },
          },
          update: {
            lateCount: row.lateCount,
            leaveCount: row.leaveCount,
            absentCount: row.absentCount,
            isEligible: row.diligenceEligible,
            allowanceAmount: toDecimal(row.diligenceAmount),
            calculatedAt: new Date(),
          },
          create: {
            employeeId: row.employee.id,
            monthYear,
            lateCount: row.lateCount,
            leaveCount: row.leaveCount,
            absentCount: row.absentCount,
            isEligible: row.diligenceEligible,
            allowanceAmount: toDecimal(row.diligenceAmount),
          },
        })
      )
    );

    const lock = await lockPayrollPeriod({
      monthYear,
      branchId,
      actorUserId: auth.user.id,
      actorName: auth.user.username,
      snapshotJson: summary as unknown as Prisma.InputJsonValue,
    });

    return NextResponse.json({
      success: true,
      message: `ล็อกงวดเงินเดือน ${monthYear} เรียบร้อยแล้ว`,
      lock,
    });
  } catch (error) {
    console.error('[POST /api/payroll/locks Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถล็อกงวดเงินเดือนได้' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/payroll/locks
 * Unlock a payroll period (requires unlockReason -> AuditLog).
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));

    const candidate = {
      monthYear: body?.monthYear ?? searchParams.get('monthYear') ?? '',
      branchId: body?.branchId ?? searchParams.get('branchId') ?? null,
      unlockReason: body?.unlockReason ?? searchParams.get('unlockReason') ?? '',
    };

    const parsed = unlockRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'กรุณาระบุเดือนและเหตุผลการปลดล็อก',
        },
        { status: 400 }
      );
    }

    const lock = await unlockPayrollPeriod({
      monthYear: parsed.data.monthYear,
      branchId: parsed.data.branchId ?? null,
      actorUserId: auth.user.id,
      actorName: auth.user.username,
      unlockReason: parsed.data.unlockReason,
    });

    return NextResponse.json({
      success: true,
      message: `ปลดล็อกงวดเงินเดือน ${parsed.data.monthYear} เรียบร้อยแล้ว`,
      lock,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'ไม่สามารถปลดล็อกงวดเงินเดือนได้';
    if (msg.includes('ไม่พบข้อมูลการล็อก')) {
      return NextResponse.json({ success: false, error: msg }, { status: 404 });
    }
    console.error('[DELETE /api/payroll/locks Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถปลดล็อกงวดเงินเดือนได้' },
      { status: 500 }
    );
  }
}
