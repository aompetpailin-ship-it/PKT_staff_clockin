import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toMoneyNumber } from '@/lib/money';
import {
  calculateCapexSummary,
  calculateFinancials,
  PnlTxRecord,
} from '@/lib/pnl/calculations';
import {
  loadPnlScope,
  mapPrismaTxToDto,
  mapPrismaTxToRecord,
} from '@/lib/pnl/server';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const [capexRows, operatingGrouped] = await Promise.all([
      prisma.pnlTransaction.findMany({
        where: {
          branchId: { in: scope.scopedBranchIds },
          type: 'EXPENSE',
          category: 'capex',
        },
        orderBy: [{ dateStr: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.pnlTransaction.groupBy({
        by: ['branchId', 'type', 'category'],
        where: {
          branchId: { in: scope.scopedBranchIds },
        },
        _sum: { amount: true },
      }),
    ]);

    const syntheticAllTime: PnlTxRecord[] = operatingGrouped.map((g) => ({
      branchId: g.branchId,
      dateStr: '2026-01-01',
      type: g.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
      category: g.category,
      amount: toMoneyNumber(g._sum.amount),
    }));

    const operatingFin = calculateFinancials(syntheticAllTime);

    // For a single branch, pass that branch's shareholders; for 'all', aggregate shareholder contributions per branch
    const branchShareholders =
      scope.selectedBranchId !== 'all'
        ? scope.shareholders.filter((s) => s.branchId === scope.selectedBranchId)
        : [];

    const summary = calculateCapexSummary(
      capexRows.map(mapPrismaTxToRecord),
      operatingFin.netProfit,
      branchShareholders
    );

    let items = capexRows.map((r) => mapPrismaTxToDto(r, scope.branchById));
    if (q) {
      items = items.filter(
        (item) =>
          item.description.toLowerCase().includes(q) ||
          item.dateStr.includes(q) ||
          (item.subCategory || '').toLowerCase().includes(q)
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        selectedBranchId: scope.selectedBranchId,
        selectedBranch: scope.selectedBranch,
        summary,
        items,
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/capex Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูล Capex ได้' },
      { status: 500 }
    );
  }
}
