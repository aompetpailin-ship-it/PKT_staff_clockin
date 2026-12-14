import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toMoneyNumber } from '@/lib/money';
import {
  calculateBranchMatrix,
  calculateCapexSummary,
  calculateChannelBreakdown,
  calculateExpenseBreakdown,
  calculateFinancials,
  calculateFullShareholderSplit,
  calculateGrowthMetrics,
  calculateUserShare,
  getCurrentThaiDateStr,
  getPreviousMonth,
  getPreviousYearMonth,
  getTrailingMonths,
  PnlTxRecord,
} from '@/lib/pnl/calculations';
import {
  buildBudgetsByBranch,
  isValidMonthYear,
  loadPnlScope,
  mapPrismaTxToRecord,
} from '@/lib/pnl/server';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const rawMonth = url.searchParams.get('month');

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const nowThaiDateStr = getCurrentThaiDateStr();
    const selectedMonth = isValidMonthYear(rawMonth)
      ? rawMonth
      : nowThaiDateStr.slice(0, 7);

    const prevMonth = getPreviousMonth(selectedMonth);
    const prevYearMonth = getPreviousYearMonth(selectedMonth);
    const trailing12Months = getTrailingMonths(selectedMonth, 12);
    const neededMonths = Array.from(
      new Set([selectedMonth, prevMonth, prevYearMonth, ...trailing12Months])
    );

    const [
      periodDbTxs,
      monthBudgets,
      allTimeGrouped,
      capexDbTxs,
    ] = await Promise.all([
      prisma.pnlTransaction.findMany({
        where: {
          branchId: { in: scope.permittedBranchIds },
          monthYear: { in: neededMonths },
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
          branchId: { in: scope.permittedBranchIds },
          monthYear: selectedMonth,
        },
        select: {
          branchId: true,
          category: true,
          percentage: true,
        },
      }),
      // Fast SQL aggregate for all-time cumulative shareholder profit & Capex payback
      prisma.pnlTransaction.groupBy({
        by: ['branchId', 'type', 'category'],
        where: {
          branchId: { in: scope.permittedBranchIds },
        },
        _sum: { amount: true },
      }),
      // Load Capex detail rows only when viewing a single branch
      scope.selectedBranchId !== 'all'
        ? prisma.pnlTransaction.findMany({
            where: {
              branchId: scope.selectedBranchId,
              type: 'EXPENSE',
              category: 'capex',
            },
            orderBy: { dateStr: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const periodTxs = periodDbTxs.map(mapPrismaTxToRecord);

    // Filter helpers for current view scope
    const scopedSet = new Set(scope.scopedBranchIds);
    const trailingSet = new Set(trailing12Months);

    const currentMonthAllPermitted = periodTxs.filter(
      (t) => t.monthYear === selectedMonth
    );
    const currentMonthScoped = currentMonthAllPermitted.filter((t) =>
      scopedSet.has(t.branchId)
    );
    const prevMonthScoped = periodTxs.filter(
      (t) => t.monthYear === prevMonth && scopedSet.has(t.branchId)
    );
    const prevYearScoped = periodTxs.filter(
      (t) => t.monthYear === prevYearMonth && scopedSet.has(t.branchId)
    );
    const trailing12mScoped = periodTxs.filter(
      (t) => t.monthYear && trailingSet.has(t.monthYear) && scopedSet.has(t.branchId)
    );

    // Build synthetic all-time records from SQL groupBy for exact cumulative profit per branch
    const allTimeSummaryTxs: PnlTxRecord[] = allTimeGrouped.map((g) => ({
      branchId: g.branchId,
      dateStr: '2026-01-01',
      type: g.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
      category: g.category,
      amount: toMoneyNumber(g._sum.amount),
    }));

    const financials = calculateFinancials(currentMonthScoped);
    const growth = calculateGrowthMetrics({
      selectedMonth,
      currentTxs: currentMonthScoped,
      prevMonthTxs: prevMonthScoped,
      prevYearTxs: prevYearScoped,
      trailing12mTxs: trailing12mScoped,
      nowThaiDateStr,
    });

    const userShare = calculateUserShare({
      selectedBranchId: scope.selectedBranchId,
      permittedBranchIds: scope.permittedBranchIds,
      userId: auth.user.id,
      txs: currentMonthAllPermitted,
      shareholders: scope.shareholders,
    });

    const shareholderSplit = calculateFullShareholderSplit({
      selectedBranchId: scope.selectedBranchId,
      permittedBranchIds: scope.permittedBranchIds,
      monthTxs: currentMonthAllPermitted,
      allTimeTxs: allTimeSummaryTxs,
      shareholders: scope.shareholders,
    });

    const branchMatrix = calculateBranchMatrix({
      branches: scope.permittedBranches,
      txs: currentMonthAllPermitted,
    });

    const channels = calculateChannelBreakdown(
      currentMonthScoped,
      growth.daysInPeriod
    );

    const budgetsByBranch = buildBudgetsByBranch(monthBudgets);
    const expenseBreakdown = calculateExpenseBreakdown({
      selectedBranchId: scope.selectedBranchId,
      permittedBranchIds: scope.permittedBranchIds,
      txs: currentMonthAllPermitted,
      budgetsByBranch,
      includeCapex: false,
    });

    // Generalized Capex Summary (shown for ANY single branch that has Capex items!)
    let capexSummary = null;
    if (scope.selectedBranchId !== 'all' && capexDbTxs.length > 0) {
      const branchAllTimeFin = calculateFinancials(
        allTimeSummaryTxs.filter((t) => t.branchId === scope.selectedBranchId)
      );
      const branchHolders = scope.shareholders.filter(
        (s) => s.branchId === scope.selectedBranchId
      );
      capexSummary = calculateCapexSummary(
        capexDbTxs.map(mapPrismaTxToRecord),
        branchAllTimeFin.netProfit,
        branchHolders
      );
    }

    // Smart Financial Insights summary
    const topBranch = [...branchMatrix].sort((a, b) => b.revenue - a.revenue)[0] ?? null;
    const topExpense = expenseBreakdown[0] ?? null;
    const overallStatus: 'strong' | 'watch' | 'loss' =
      financials.netProfit > 0 && financials.netMargin >= 20
        ? 'strong'
        : financials.netProfit > 0
          ? 'watch'
          : 'loss';

    return NextResponse.json({
      success: true,
      data: {
        monthYear: selectedMonth,
        selectedBranchId: scope.selectedBranchId,
        selectedBranch: scope.selectedBranch,
        branches: scope.permittedBranches,
        user: {
          id: auth.user.id,
          username: auth.user.username,
          displayName: auth.user.displayName,
          role: auth.user.role,
        },
        financials,
        growth,
        userShare,
        shareholderSplit,
        branchMatrix,
        channels,
        expenseBreakdown,
        capexSummary,
        insights: {
          overallStatus,
          topBranch,
          topExpense,
        },
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/dashboard Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลแดชบอร์ด P&L ได้' },
      { status: 500 }
    );
  }
}
