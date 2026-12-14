import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getThaiDateStr } from '@/lib/dateUtils';
import { roundMoney, toMoneyNumber } from '@/lib/money';
import { isoToDisplayDate } from '@/lib/sales/parser';
import { saveDailySales, SaveDailySalesResult } from '@/lib/sales/saveDailySales';
import {
  dispatchSalesLineNotifications,
  getExistingSalesForDate,
  getHistoricalMaxByBranchSlug,
  loadActiveBranchConfigs,
} from '@/lib/sales/lineReportData';
import { DailySalesBranchSummary } from '@/lib/line/flex/dailySales';
import { detectNewHighRecords } from '@/lib/line/flex/celebration';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const branchSubmissionSchema = z.object({
  branchId: z.string().min(1),
  channels: z.record(z.string(), z.number().finite().min(0)),
  staffCountOverride: z.number().int().min(0).max(50).nullable().optional(),
});

const submitBatchSchema = z.object({
  dateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD'),
  branches: z.array(branchSubmissionSchema).min(1, 'ต้องระบุข้อมูลอย่างน้อย 1 สาขา'),
  sendToGroup: z.boolean().optional(),
  sendToAdmin: z.boolean().optional(),
  notes: z.string().max(500).nullable().optional(),
});

/**
 * GET /api/sales/submit-batch?dateStr=YYYY-MM-DD
 * Returns active branches, existing sales for pre-filling, and PayrollPeriodLock status.
 */
export async function GET(request: Request) {
  const auth = await requireAuth({ request, roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawDate = searchParams.get('dateStr');
    const dateStr =
      rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getThaiDateStr();

    const data = await getExistingSalesForDate(dateStr);
    return NextResponse.json({
      success: true,
      ...data,
    });
  } catch (error) {
    console.error('[GET /api/sales/submit-batch Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลยอดขายของวันที่เลือกได้' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/sales/submit-batch
 * Saves all submitted branches atomically via saveDailySales, detects New Highs,
 * and dispatches quota-optimized batched LINE notifications according to user toggles.
 */
export async function POST(request: Request) {
  const auth = await requireAuth({ request, roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' }, { status: 400 });
  }

  const parsed = submitBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message || 'ข้อมูลยอดขายไม่ถูกต้อง',
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  const { dateStr, branches: submittedBranches, notes } = parsed.data;

  try {
    const activeBranches = await loadActiveBranchConfigs();
    const branchById = new Map(activeBranches.map((b) => [b.id, b]));

    // Validate all submitted branchIds exist and forbid oil_sales
    for (const item of submittedBranches) {
      if (!branchById.has(item.branchId)) {
        return NextResponse.json(
          { success: false, error: `ไม่พบสาขาที่ระบุ (${item.branchId})` },
          { status: 400 }
        );
      }
      if ('oil_sales' in item.channels) {
        return NextResponse.json(
          {
            success: false,
            error: 'รายการขายน้ำมัน (oil_sales) ต้องบันทึกผ่านเมนู P&L เท่านั้น (ไม่รวมในยอดคำนวณโบนัส)',
          },
          { status: 400 }
        );
      }
    }

    // Snapshot historical max & existing same-day records BEFORE upserting
    const [historicalMaxBySlug, existingSameDay] = await Promise.all([
      getHistoricalMaxByBranchSlug(dateStr, activeBranches),
      prisma.dailySales.findMany({
        where: { dateStr },
        select: { branchId: true, totalSales: true },
      }),
    ]);

    const hadExistingAny = existingSameDay.length > 0;
    const prevSameDayBySlug: Record<string, number> = {};
    for (const row of existingSameDay) {
      const cfg = branchById.get(row.branchId);
      if (cfg) prevSameDayBySlug[cfg.slug] = toMoneyNumber(row.totalSales);
    }

    const saveResults: Array<{
      branchId: string;
      branchSlug: string;
      branchNameTh: string;
      result: SaveDailySalesResult;
    }> = [];

    const summaryBranches: DailySalesBranchSummary[] = [];
    let grandTotal = 0;
    let anyBonusSkippedDueToLock = false;
    let anyWasUpdate = hadExistingAny;

    for (const item of submittedBranches) {
      const cfg = branchById.get(item.branchId)!;

      // Filter channels to clean rounded numbers
      const cleanChannels: Record<string, number> = {};
      for (const ch of cfg.channels) {
        cleanChannels[ch] = roundMoney(item.channels[ch] ?? 0);
      }
      // Also preserve any additional valid non-zero bonus-eligible channel passed
      for (const [k, v] of Object.entries(item.channels)) {
        if (!(k in cleanChannels) && v > 0) {
          cleanChannels[k] = roundMoney(v);
        }
      }

      const result = await saveDailySales({
        branchId: cfg.id,
        dateStr,
        channels: cleanChannels,
        recordedBy: auth.user.username,
        updatedByUserId: auth.user.id,
        staffCountOverride: item.staffCountOverride,
        source: 'MOBILE_FORM',
        notes: notes ?? undefined,
      });

      if (result.isUpdate) anyWasUpdate = true;
      if (result.bonusSkippedDueToLock) anyBonusSkippedDueToLock = true;

      grandTotal = roundMoney(grandTotal + result.dailySales.totalSales);
      saveResults.push({
        branchId: cfg.id,
        branchSlug: cfg.slug,
        branchNameTh: cfg.nameTh,
        result,
      });
      summaryBranches.push({
        slug: cfg.slug,
        nameTh: cfg.nameTh,
        reportGroup: cfg.reportGroup,
        total: result.dailySales.totalSales,
        channels: cleanChannels,
      });
    }

    const displayDate = isoToDisplayDate(dateStr);
    const newHighs = detectNewHighRecords(
      summaryBranches.map((s) => ({
        slug: s.slug,
        nameTh: s.nameTh,
        reportGroup: s.reportGroup,
        total: s.total,
      })),
      historicalMaxBySlug,
      displayDate,
      hadExistingAny ? prevSameDayBySlug : undefined
    );

    // Default push behavior: sendToGroup = true on first-time save, false on edit; sendToAdmin = false
    const sendToGroup = parsed.data.sendToGroup ?? !hadExistingAny;
    const sendToAdmin = parsed.data.sendToAdmin ?? false;

    const lineDelivery = await dispatchSalesLineNotifications({
      dateStr,
      branches: summaryBranches,
      isUpdate: anyWasUpdate,
      newHighs,
      sendToGroup,
      sendToAdmin,
      triggerSource: 'mobile_web_form',
    });

    return NextResponse.json({
      success: true,
      message: anyBonusSkippedDueToLock
        ? 'บันทึกยอดขายและอัปเดต P&L เรียบร้อยแล้ว (เดือนนี้ปิดงวดเงินเดือนแล้ว จึงไม่คำนวณโบนัสย้อนหลัง)'
        : 'บันทึกยอดขาย อัปเดต P&L และคำนวณโบนัสเรียบร้อยแล้วค่ะ 🎉',
      dateStr,
      displayDate,
      grandTotal,
      isUpdate: anyWasUpdate,
      bonusSkippedDueToLock: anyBonusSkippedDueToLock,
      newHighs,
      lineDelivery,
      results: saveResults.map((r) => ({
        branchId: r.branchId,
        branchSlug: r.branchSlug,
        branchNameTh: r.branchNameTh,
        totalSales: r.result.dailySales.totalSales,
        bonusSkippedDueToLock: r.result.bonusSkippedDueToLock,
        bonusResult: r.result.bonusResult,
        payoutsCount: r.result.payoutsCount,
        fullTimeStaffCount: r.result.fullTimeStaffCount,
      })),
    });
  } catch (error: unknown) {
    console.error('[POST /api/sales/submit-batch Error]', error);
    const msg = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการบันทึกยอดขาย';
    return NextResponse.json(
      { success: false, error: msg },
      { status: 500 }
    );
  }
}
