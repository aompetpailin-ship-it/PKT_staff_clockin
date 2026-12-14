import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getCurrentThaiDateStr } from '@/lib/pnl/calculations';
import { loadPnlScope } from '@/lib/pnl/server';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const scopeRes = await loadPnlScope(auth.user);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const grouped = await prisma.pnlTransaction.groupBy({
      by: ['monthYear'],
      where: {
        branchId: { in: scope.permittedBranchIds },
      },
      orderBy: { monthYear: 'desc' },
    });

    const currentThaiMonth = getCurrentThaiDateStr().slice(0, 7);
    const monthSet = new Set<string>([currentThaiMonth]);
    for (const g of grouped) {
      if (g.monthYear && /^\d{4}-\d{2}$/.test(g.monthYear)) {
        monthSet.add(g.monthYear);
      }
    }

    const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

    return NextResponse.json({
      success: true,
      data: {
        currentMonth: currentThaiMonth,
        months,
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/months Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถดึงรายการเดือนที่มีข้อมูล P&L ได้' },
      { status: 500 }
    );
  }
}
