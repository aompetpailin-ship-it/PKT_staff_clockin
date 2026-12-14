import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSession, requireAuth } from '@/lib/auth';
import { roundMoney, toMoneyNumber, toPercentDecimal } from '@/lib/money';

export const dynamic = 'force-dynamic';

const shareholderEntrySchema = z.object({
  userId: z.string().uuid(),
  sharePercent: z.number().min(0).max(100),
});

const branchUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  code: z.string().trim().min(1).max(20).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]+$/)
    .max(40)
    .optional(),
  displayNameTh: z.string().trim().max(80).nullable().optional(),
  status: z.enum(['ACTIVE', 'OPENING', 'INACTIVE']).optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  allowedRadiusMeters: z.number().min(5).max(5000).optional(),
  shiftStartTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  eveningShiftStartTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  eveningShiftCutoffHour: z.number().int().min(0).max(23).nullable().optional(),
  lateGraceMins: z.number().int().min(0).max(120).optional(),
  absentCutoffMins: z.number().int().min(0).max(240).optional(),
  minStaffWeekday: z.number().int().min(1).max(30).optional(),
  minStaffWeekend: z.number().int().min(1).max(30).optional(),
  salesChannels: z
    .array(z.enum(['storefront', 'lineman', 'grab', 'shopee', 'dotdash']))
    .optional(),
  reportGroup: z.enum(['ADMIN_ONLY', 'PARTNER_GROUP']).optional(),
  lineGroupId: z.string().trim().max(128).nullable().optional(),
  shareholders: z.array(shareholderEntrySchema).optional(),
});

/**
 * Public minimal GET for Staff Clock-In geofence & branch dropdown.
 * If called with ?includeConfig=1 by an authenticated ADMIN, also returns full branch config & shareholders.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeConfig = searchParams.get('includeConfig') === '1';

    let isAdmin = false;
    if (includeConfig) {
      const session = await getSession(request);
      isAdmin = session?.role === 'ADMIN';
    }

    const branches = await prisma.branch.findMany({
      where: isAdmin ? {} : { status: { not: 'INACTIVE' } },
      select: {
        id: true,
        code: true,
        slug: true,
        name: true,
        displayNameTh: true,
        status: true,
        sortOrder: true,
        latitude: true,
        longitude: true,
        allowedRadiusMeters: true,
        shiftStartTime: true,
        eveningShiftStartTime: true,
        eveningShiftCutoffHour: true,
        salesChannels: true,
        ...(isAdmin
          ? {
              lateGraceMins: true,
              absentCutoffMins: true,
              minStaffWeekday: true,
              minStaffWeekend: true,
              reportGroup: true,
              lineGroupId: true,
              shareholders: {
                select: {
                  id: true,
                  userId: true,
                  sharePercent: true,
                  user: {
                    select: {
                      id: true,
                      username: true,
                      displayName: true,
                      role: true,
                    },
                  },
                },
                orderBy: { sharePercent: 'desc' },
              },
            }
          : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });

    const formatted = branches.map((b: any) => ({
      ...b,
      ...(Array.isArray(b.shareholders)
        ? {
            shareholders: b.shareholders.map((sh: any) => ({
              ...sh,
              sharePercent: toMoneyNumber(sh.sharePercent),
            })),
          }
        : {}),
    }));

    return NextResponse.json(
      { success: true, branches: formatted },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/branches Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลสาขาได้' },
      { status: 500 }
    );
  }
}

async function handleUpsertBranch(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json(
        { success: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    // Coerce numeric strings from legacy form inputs cleanly before Zod validation
    const coerced: Record<string, unknown> = { ...rawBody };
    for (const numField of [
      'latitude',
      'longitude',
      'allowedRadiusMeters',
      'sortOrder',
      'eveningShiftCutoffHour',
      'lateGraceMins',
      'absentCutoffMins',
      'minStaffWeekday',
      'minStaffWeekend',
    ]) {
      if (coerced[numField] !== undefined && coerced[numField] !== null && coerced[numField] !== '') {
        coerced[numField] = Number(coerced[numField]);
      }
    }

    const parsed = branchUpsertSchema.safeParse(coerced);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'ข้อมูลสาขาไม่ถูกต้อง',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Enforce SUM(sharePercent) === 100.00 when updating shareholders
    if (data.shareholders !== undefined) {
      const seenUserIds = new Set<string>();
      for (const s of data.shareholders) {
        if (seenUserIds.has(s.userId)) {
          return NextResponse.json(
            { success: false, error: 'พบรายชื่อผู้ถือหุ้นซ้ำกันในสาขาเดียวกัน' },
            { status: 400 }
          );
        }
        seenUserIds.add(s.userId);
      }

      const sumPct = roundMoney(
        data.shareholders.reduce((acc, s) => acc + s.sharePercent, 0)
      );
      if (data.shareholders.length > 0 && sumPct !== 100) {
        return NextResponse.json(
          {
            success: false,
            error: `สัดส่วนผู้ถือหุ้นรวมต้องเท่ากับ 100.00% (ปัจจุบันรวมได้ ${sumPct.toFixed(2)}%)`,
          },
          { status: 400 }
        );
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      let branch;
      if (data.id) {
        branch = await tx.branch.update({
          where: { id: data.id },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.code !== undefined ? { code: data.code } : {}),
            ...(data.slug !== undefined ? { slug: data.slug } : {}),
            ...(data.displayNameTh !== undefined ? { displayNameTh: data.displayNameTh } : {}),
            ...(data.status !== undefined ? { status: data.status } : {}),
            ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
            ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
            ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
            ...(data.allowedRadiusMeters !== undefined
              ? { allowedRadiusMeters: data.allowedRadiusMeters }
              : {}),
            ...(data.shiftStartTime !== undefined ? { shiftStartTime: data.shiftStartTime } : {}),
            ...(data.eveningShiftStartTime !== undefined
              ? { eveningShiftStartTime: data.eveningShiftStartTime }
              : {}),
            ...(data.eveningShiftCutoffHour !== undefined
              ? { eveningShiftCutoffHour: data.eveningShiftCutoffHour }
              : {}),
            ...(data.lateGraceMins !== undefined ? { lateGraceMins: data.lateGraceMins } : {}),
            ...(data.absentCutoffMins !== undefined
              ? { absentCutoffMins: data.absentCutoffMins }
              : {}),
            ...(data.minStaffWeekday !== undefined
              ? { minStaffWeekday: data.minStaffWeekday }
              : {}),
            ...(data.minStaffWeekend !== undefined
              ? { minStaffWeekend: data.minStaffWeekend }
              : {}),
            ...(data.salesChannels !== undefined ? { salesChannels: data.salesChannels } : {}),
            ...(data.reportGroup !== undefined ? { reportGroup: data.reportGroup } : {}),
            ...(data.lineGroupId !== undefined ? { lineGroupId: data.lineGroupId } : {}),
          },
        });
      } else {
        if (!data.name) {
          throw new Error('กรุณาระบุชื่อสาขา');
        }
        branch = await tx.branch.create({
          data: {
            name: data.name,
            code: data.code || `B${Date.now()}`,
            slug: data.slug ?? null,
            displayNameTh: data.displayNameTh ?? null,
            status: data.status ?? 'ACTIVE',
            sortOrder: data.sortOrder ?? 99,
            latitude: data.latitude ?? 13.8,
            longitude: data.longitude ?? 100.5,
            allowedRadiusMeters: data.allowedRadiusMeters ?? 100,
            shiftStartTime: data.shiftStartTime ?? '09:00',
            eveningShiftStartTime: data.eveningShiftStartTime ?? null,
            eveningShiftCutoffHour: data.eveningShiftCutoffHour ?? null,
            lateGraceMins: data.lateGraceMins ?? 15,
            absentCutoffMins: data.absentCutoffMins ?? 30,
            minStaffWeekday: data.minStaffWeekday ?? 3,
            minStaffWeekend: data.minStaffWeekend ?? 4,
            salesChannels: data.salesChannels ?? [
              'storefront',
              'lineman',
              'grab',
              'shopee',
              'dotdash',
            ],
            reportGroup: data.reportGroup ?? 'ADMIN_ONLY',
            lineGroupId: data.lineGroupId ?? null,
          },
        });
      }

      if (data.shareholders !== undefined) {
        const activeUserIds = data.shareholders
          .filter((s) => s.sharePercent > 0)
          .map((s) => s.userId);

        for (const s of data.shareholders) {
          if (s.sharePercent > 0) {
            await tx.branchShareholder.upsert({
              where: {
                branchId_userId: { branchId: branch.id, userId: s.userId },
              },
              update: {
                sharePercent: toPercentDecimal(s.sharePercent),
              },
              create: {
                branchId: branch.id,
                userId: s.userId,
                sharePercent: toPercentDecimal(s.sharePercent),
              },
            });
          }
        }

        await tx.branchShareholder.deleteMany({
          where: {
            branchId: branch.id,
            userId: { notIn: activeUserIds },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: data.id ? 'BRANCH_UPDATE' : 'BRANCH_CREATE',
          entityType: 'Branch',
          entityId: branch.id,
          branchId: branch.id,
          afterJson: {
            code: branch.code,
            slug: branch.slug,
            allowedRadiusMeters: branch.allowedRadiusMeters,
            shareholdersUpdated: data.shareholders !== undefined,
          },
        },
      });

      return branch;
    });

    return NextResponse.json({ success: true, branch: result });
  } catch (error) {
    console.error('[POST/PATCH /api/branches Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกการตั้งค่าสาขาได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return handleUpsertBranch(request);
}

export async function PATCH(request: Request) {
  return handleUpsertBranch(request);
}
