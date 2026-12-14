import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const scheduleUpsertSchema = z.object({
  branchId: z.string().uuid('รหัสสาขาไม่ถูกต้อง'),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  shiftStartTime: z.string().regex(/^\d{2}:\d{2}$/, 'รูปแบบเวลาต้องเป็น HH:MM'),
  shiftEndTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  notes: z.string().max(300).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get('branchId');

    const where = branchId ? { branchId } : {};

    const schedules = await prisma.branchSchedule.findMany({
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
      },
      orderBy: [{ branchId: 'asc' }, { dayOfWeek: 'asc' }],
    });

    return NextResponse.json({ success: true, schedules });
  } catch (error) {
    console.error('[GET /api/schedules Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดตารางกะงานได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    const parsed = scheduleUpsertSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลตารางเวลาไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const { branchId, dayOfWeek, shiftStartTime, shiftEndTime, notes } = parsed.data;

    const schedule = await prisma.branchSchedule.upsert({
      where: {
        branchId_dayOfWeek: {
          branchId,
          dayOfWeek,
        },
      },
      update: {
        shiftStartTime,
        shiftEndTime: shiftEndTime || '18:00',
        notes: notes ?? null,
      },
      create: {
        branchId,
        dayOfWeek,
        shiftStartTime,
        shiftEndTime: shiftEndTime || '18:00',
        notes: notes ?? null,
      },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: auth.user.id,
        actorName: auth.user.username,
        action: 'BRANCH_SCHEDULE_UPSERT',
        entityType: 'BranchSchedule',
        entityId: schedule.id,
        branchId,
        afterJson: { dayOfWeek, shiftStartTime, shiftEndTime: schedule.shiftEndTime },
      },
    });

    return NextResponse.json({ success: true, schedule });
  } catch (error) {
    console.error('[POST /api/schedules Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกตารางเวลาสาขาได้' },
      { status: 500 }
    );
  }
}
