import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import {
  calculateExecutiveIntelligence,
  getCurrentThaiDateStr,
  IntelligenceRange,
} from '@/lib/pnl/calculations';
import {
  buildBudgetsByBranchMonth,
  loadPnlScope,
  mapPrismaTxToRecord,
} from '@/lib/pnl/server';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const rawRange = url.searchParams.get('range');
    const includeCapex = url.searchParams.get('includeCapex') === 'true';

    const range: IntelligenceRange =
      rawRange === '12m' || rawRange === 'all' ? rawRange : '6m';

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const scopedBranches =
      scope.selectedBranchId === 'all'
        ? scope.permittedBranches
        : scope.selectedBranch
          ? [scope.selectedBranch]
          : [];

    const [txRows, budgetRows] = await Promise.all([
      prisma.pnlTransaction.findMany({
        where: {
          branchId: { in: scope.scopedBranchIds },
        },
        select: {
          id: true,
          legacyId: true,
          branchId: true,
          dateStr: true,
          monthYear: true,
          type: true,
          source: true,
          dailySalesId: true,
          channelCode: true,
          category: true,
          subCategory: true,
          amount: true,
          description: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.pnlBudget.findMany({
        where: {
          branchId: { in: scope.scopedBranchIds },
        },
        select: {
          branchId: true,
          monthYear: true,
          category: true,
          percentage: true,
        },
      }),
    ]);

    const intelligence = calculateExecutiveIntelligence({
      branches: scopedBranches,
      allTxs: txRows.map(mapPrismaTxToRecord),
      budgetsByBranchMonth: buildBudgetsByBranchMonth(budgetRows),
      range,
      includeCapex,
      nowThaiDateStr: getCurrentThaiDateStr(),
    });

    return NextResponse.json({
      success: true,
      data: {
        selectedBranchId: scope.selectedBranchId,
        selectedBranch: scope.selectedBranch,
        branches: scope.permittedBranches,
        ...intelligence,
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/intelligence Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลวิเคราะห์กลยุทธ์ผู้บริหารได้' },
      { status: 500 }
    );
  }
}
