import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getThaiMonthYearStr, isValidMonthYearStr } from '@/lib/dateUtils';
import { computeMonthlyPayrollSummary } from '@/lib/payroll/summary';

export const dynamic = 'force-dynamic';

/**
 * GET /api/payroll/summary?monthYear=YYYY-MM&branchId=...
 * Authoritative server-side payroll summary (bonus + diligence + emergency pay - weekend deductions).
 * Returns frozen snapshot when the period is locked.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawMonth = searchParams.get('monthYear');
    const monthYear =
      rawMonth && isValidMonthYearStr(rawMonth) ? rawMonth : getThaiMonthYearStr();
    const rawBranchId = searchParams.get('branchId');
    const branchId = rawBranchId && rawBranchId !== 'ALL' ? rawBranchId : null;

    const summary = await computeMonthlyPayrollSummary(monthYear, branchId);

    return NextResponse.json(
      { success: true, ...summary },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/payroll/summary Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถคำนวณสรุปยอดจ่ายเงินเดือนได้' },
      { status: 500 }
    );
  }
}
