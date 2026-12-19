import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { isValidDateStr } from '@/lib/dateUtils';
import { assertPayrollPeriodOpen, PayrollLockedError } from '@/lib/payroll/periodLock';

export const dynamic = 'force-dynamic';

const MAX_HOLIDAY_RANGE_DAYS = 31;

const createHolidaySchema = z.object({
  dateStr: z.string().trim().optional(),
  startDateStr: z.string().trim().optional(),
  endDateStr: z.string().trim().optional(),
  branchId: z.string().trim().nullable().optional(), // null or "ALL" => all branches
  name: z.string().trim().min(1, 'กรุณาระบุชื่อวันหยุด').max(120),
  notes: z.string().trim().max(400).nullable().optional(),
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
    if (dates.length >= MAX_HOLIDAY_RANGE_DAYS) return null;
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
    const year = searchParams.get('year');

    const where: Record<string, unknown> = {};
    if (monthYear) {
      where.dateStr = { startsWith: monthYear };
    } else if (year) {
      where.dateStr = { startsWith: year };
    }

    const holidays = await prisma.storeHoliday.findMany({
      where,
      include: {
        branch: {
          select: { id: true, code: true, name: true, displayNameTh: true },
        },
      },
      orderBy: [{ dateStr: 'asc' }, { scopeKey: 'asc' }],
    });

    return NextResponse.json(
      { success: true, holidays },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/holidays Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายการวันหยุดร้านได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = createHolidaySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลวันหยุดร้านไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const { dateStr, startDateStr, endDateStr, name, notes } = parsed.data;
    const rawBranchId = parsed.data.branchId;
    const branchId =
      !rawBranchId || rawBranchId === 'ALL' ? null : rawBranchId;

    let dates: string[] = [];
    if (startDateStr && endDateStr) {
      const expanded = expandIsoDateRange(startDateStr, endDateStr);
      if (!expanded) {
        return NextResponse.json(
          {
            success: false,
            error: `ช่วงวันที่ไม่ถูกต้อง หรือเกินขีดจำกัดสูงสุด ${MAX_HOLIDAY_RANGE_DAYS} วันต่อครั้ง`,
          },
          { status: 400 }
        );
      }
      dates = expanded;
    } else if (dateStr) {
      if (!isValidDateStr(dateStr)) {
        return NextResponse.json(
          { success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)' },
          { status: 400 }
        );
      }
      dates = [dateStr];
    } else {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุวันที่ปิดร้าน' },
        { status: 400 }
      );
    }

    if (branchId) {
      const exists = await prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true },
      });
      if (!exists) {
        return NextResponse.json({ success: false, error: 'ไม่พบสาขาที่ระบุ' }, { status: 404 });
      }
    }

    const saved = await prisma.$transaction(async (tx) => {
      const months = Array.from(new Set(dates.map((d) => d.slice(0, 7))));
      for (const m of months) {
        await assertPayrollPeriodOpen(tx, m, branchId);
      }

      const items = [];
      for (const dStr of dates) {
        const scopeKey = `${dStr}:${branchId ?? 'ALL'}`;
        const row = await tx.storeHoliday.upsert({
          where: { scopeKey },
          update: {
            name,
            notes: notes ?? null,
            createdBy: auth.user.username,
          },
          create: {
            dateStr: dStr,
            branchId,
            scopeKey,
            name,
            notes: notes ?? null,
            createdBy: auth.user.username,
          },
          include: {
            branch: {
              select: { id: true, code: true, name: true, displayNameTh: true },
            },
          },
        });
        items.push(row);
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'STORE_HOLIDAY_UPSERT',
          entityType: 'StoreHoliday',
          entityId: items[0]?.id ?? dates[0],
          branchId,
          dateStr: dates[0],
          afterJson: {
            name,
            branchId: branchId ?? 'ALL',
            dates,
          },
        },
      });

      return items;
    });

    return NextResponse.json({
      success: true,
      message: `บันทึกวันหยุดร้านจำนวน ${saved.length} วันเรียบร้อยแล้ว`,
      holidays: saved,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[POST /api/holidays Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกวันหยุดร้านได้' },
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
        { success: false, error: 'กรุณาระบุ ID วันหยุดที่ต้องการลบ' },
        { status: 400 }
      );
    }

    const existing = await prisma.storeHoliday.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'ไม่พบวันหยุดร้านที่ระบุ' }, { status: 404 });
    }

    await prisma.$transaction(async (tx) => {
      await assertPayrollPeriodOpen(tx, existing.dateStr.slice(0, 7), existing.branchId);
      await tx.storeHoliday.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'STORE_HOLIDAY_DELETE',
          entityType: 'StoreHoliday',
          entityId: id,
          branchId: existing.branchId,
          dateStr: existing.dateStr,
          beforeJson: {
            dateStr: existing.dateStr,
            name: existing.name,
            branchId: existing.branchId ?? 'ALL',
          },
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: `ลบวันหยุดร้าน "${existing.name}" (${existing.dateStr}) เรียบร้อยแล้ว`,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[DELETE /api/holidays Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถลบวันหยุดร้านได้' },
      { status: 500 }
    );
  }
}
