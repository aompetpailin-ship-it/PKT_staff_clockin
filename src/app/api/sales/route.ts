import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { isValidDateStr } from '@/lib/dateUtils';
import { toMoneyNumber } from '@/lib/money';
import { isPayrollPeriodLocked, PayrollLockedError } from '@/lib/payroll/periodLock';
import {
  saveDailySales,
  SalesValidationError,
} from '@/lib/sales/saveDailySales';

export const dynamic = 'force-dynamic';

const postSalesSchema = z
  .object({
    branchId: z.string().uuid('รหัสสาขาไม่ถูกต้อง'),
    dateStr: z.string().trim().refine(isValidDateStr, 'รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)'),
    channels: z.record(z.string(), z.coerce.number()).optional(),
    totalSales: z.coerce.number().min(0).optional(),
    staffCountOverride: z.union([z.coerce.number().int().min(0).max(50), z.null()]).optional(),
    source: z
      .enum(['WEB_ADMIN', 'LINE_BOT', 'MOBILE_FORM', 'CSV_IMPORT', 'MIGRATION'])
      .optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .refine(
    (d) => d.channels !== undefined || d.totalSales !== undefined,
    'กรุณาระบุยอดขายแยกตามช่องทาง (channels) หรือยอดขายรวม (totalSales)'
  );

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get('branchId');
    const dateStr = searchParams.get('dateStr');
    const monthYear = searchParams.get('monthYear');

    const where: Record<string, unknown> = {};
    if (branchId) where.branchId = branchId;
    if (dateStr) {
      where.dateStr = dateStr;
    } else if (monthYear) {
      where.dateStr = { startsWith: monthYear };
    }

    const dailySales = await prisma.dailySales.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            code: true,
            slug: true,
            name: true,
            displayNameTh: true,
          },
        },
        channels: {
          select: {
            id: true,
            channelCode: true,
            amount: true,
          },
        },
        bonusPayouts: {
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
        },
      },
      orderBy: { dateStr: 'desc' },
    });

    const targetMonth = dateStr ? dateStr.slice(0, 7) : monthYear;
    const lockInfo = targetMonth
      ? await isPayrollPeriodLocked(prisma, targetMonth, branchId)
      : { locked: false, lock: null };

    const formatted = dailySales.map((ds) => {
      const channelMap: Record<string, number> = {};
      for (const ch of ds.channels) {
        channelMap[ch.channelCode] = toMoneyNumber(ch.amount);
      }

      return {
        id: ds.id,
        branchId: ds.branchId,
        dateStr: ds.dateStr,
        totalSales: toMoneyNumber(ds.totalSales),
        recordedBy: ds.recordedBy,
        staffCountOverride: ds.staffCountOverride,
        source: ds.source,
        notes: ds.notes,
        bonusRecalcSkippedDueToLock: ds.bonusRecalcSkippedDueToLock,
        lastBonusRecalcAt: ds.lastBonusRecalcAt,
        createdAt: ds.createdAt,
        updatedAt: ds.updatedAt,
        branch: ds.branch,
        channels: channelMap,
        bonusPayouts: ds.bonusPayouts.map((bp) => ({
          id: bp.id,
          dailySalesId: bp.dailySalesId,
          employeeId: bp.employeeId,
          branchId: bp.branchId,
          dateStr: bp.dateStr,
          amount: toMoneyNumber(bp.amount),
          reason: bp.reason,
          employee: bp.employee,
        })),
      };
    });

    return NextResponse.json(
      {
        success: true,
        isPeriodLocked: lockInfo.locked,
        lockScopeKey: lockInfo.lock?.scopeKey ?? null,
        dailySales: formatted,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/sales Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลยอดขายได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = postSalesSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลยอดขายไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const channels: Record<string, number> =
      data.channels !== undefined
        ? data.channels
        : { storefront: data.totalSales ?? 0 };

    const result = await saveDailySales({
      branchId: data.branchId,
      dateStr: data.dateStr,
      channels,
      recordedBy: auth.user.username,
      updatedByUserId: auth.user.id,
      staffCountOverride: data.staffCountOverride,
      source: data.source ?? 'WEB_ADMIN',
      notes: data.notes,
    });

    const payouts = await prisma.bonusPayout.findMany({
      where: { dailySalesId: result.dailySales.id },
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

    const message = result.bonusSkippedDueToLock
      ? 'บันทึกยอดขายและอัปเดต P&L เรียบร้อยแล้ว (งวดเงินเดือนถูกล็อก: ระบบข้ามการคำนวณโบนัสใหม่เพื่อไม่กระทบยอดที่จ่ายไปแล้ว)'
      : 'บันทึกยอดขาย อัปเดต P&L และประมวลผลโบนัสประจำวันเรียบร้อยแล้ว';

    return NextResponse.json({
      success: true,
      message,
      ...result,
      payouts: payouts.map((p) => ({
        id: p.id,
        dailySalesId: p.dailySalesId,
        employeeId: p.employeeId,
        branchId: p.branchId,
        dateStr: p.dateStr,
        amount: toMoneyNumber(p.amount),
        reason: p.reason,
        employee: p.employee,
      })),
    });
  } catch (error) {
    if (error instanceof SalesValidationError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.statusCode }
      );
    }
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[POST /api/sales Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกยอดขายได้' },
      { status: 500 }
    );
  }
}
