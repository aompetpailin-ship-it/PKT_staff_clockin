import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getThaiDateStr, isValidDateStr } from '@/lib/dateUtils';
import { toMoneyNumber } from '@/lib/money';
import { ALLOWED_DAILY_SALES_CHANNELS } from '@/lib/sales/saveDailySales';

export const dynamic = 'force-dynamic';

/**
 * GET /api/sales/by-date?dateStr=YYYY-MM-DD
 * Returns all active branches with their saved channel breakdown and PayrollPeriodLock status
 * for pre-filling the /sales mobile web form.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawDate = searchParams.get('dateStr');
    const dateStr = rawDate && isValidDateStr(rawDate) ? rawDate : getThaiDateStr();
    const monthYear = dateStr.slice(0, 7);

    const [branches, salesRows, locks] = await Promise.all([
      prisma.branch.findMany({
        where: { status: { not: 'INACTIVE' } },
        select: {
          id: true,
          code: true,
          slug: true,
          name: true,
          displayNameTh: true,
          sortOrder: true,
          salesChannels: true,
          reportGroup: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      prisma.dailySales.findMany({
        where: { dateStr },
        include: {
          channels: {
            select: { channelCode: true, amount: true },
          },
          bonusPayouts: {
            select: { amount: true },
          },
        },
      }),
      prisma.payrollPeriodLock.findMany({
        where: {
          monthYear,
          status: 'LOCKED',
        },
        select: {
          scopeKey: true,
          branchId: true,
          lockedAt: true,
        },
      }),
    ]);

    const salesByBranchId = new Map(salesRows.map((s) => [s.branchId, s]));
    const globalLock = locks.find((l) => l.branchId === null) ?? null;
    const lockedBranchIds = new Set(
      locks.map((l) => l.branchId).filter((id): id is string => Boolean(id))
    );

    const items = branches.map((b) => {
      const ds = salesByBranchId.get(b.id) ?? null;
      const channelMap: Record<string, number> = {};
      for (const chCode of ALLOWED_DAILY_SALES_CHANNELS) {
        channelMap[chCode] = 0;
      }
      if (ds) {
        if (ds.channels.length > 0) {
          for (const ch of ds.channels) {
            channelMap[ch.channelCode] = toMoneyNumber(ch.amount);
          }
        } else {
          channelMap.storefront = toMoneyNumber(ds.totalSales);
        }
      }

      const isLocked = Boolean(globalLock) || lockedBranchIds.has(b.id);

      return {
        branch: b,
        hasRecord: Boolean(ds),
        dailySalesId: ds?.id ?? null,
        dateStr,
        totalSales: ds ? toMoneyNumber(ds.totalSales) : 0,
        channels: channelMap,
        staffCountOverride: ds?.staffCountOverride ?? null,
        notes: ds?.notes ?? null,
        source: ds?.source ?? null,
        bonusRecalcSkippedDueToLock: ds?.bonusRecalcSkippedDueToLock ?? false,
        payoutsCount: ds?.bonusPayouts.length ?? 0,
        isPeriodLocked: isLocked,
      };
    });

    return NextResponse.json(
      {
        success: true,
        dateStr,
        monthYear,
        isGlobalLocked: Boolean(globalLock),
        items,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/sales/by-date Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลยอดขายรายวันได้' },
      { status: 500 }
    );
  }
}
