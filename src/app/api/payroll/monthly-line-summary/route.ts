import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getThaiDateStr, isValidMonthYearStr } from '@/lib/dateUtils';
import {
  getPreviousMonthYear,
  maybeTriggerAutoMonthlyPayrollSummary,
  sendMonthlyPayrollLineSummary,
} from '@/lib/payroll/monthlyLineSummary';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function verifyCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get('authorization')?.trim();
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * GET /api/payroll/monthly-line-summary
 * Cron-compatible endpoint (Bearer CRON_SECRET) or Admin manual check.
 */
export async function GET(request: Request) {
  const isCron = verifyCronSecret(request);
  if (!isCron) {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;
  }

  try {
    const result = await maybeTriggerAutoMonthlyPayrollSummary({
      triggerSource: isCron ? 'cron_monthly_payroll_summary' : 'admin_auto_check_payroll_summary',
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[GET /api/payroll/monthly-line-summary Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถส่งสรุปเข้างานประจำเดือนผ่าน LINE ได้' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/payroll/monthly-line-summary
 * Admin manual send for any monthYear (or Cron trigger).
 */
export async function POST(request: Request) {
  const isCron = verifyCronSecret(request);
  if (!isCron) {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;
  }

  try {
    const body = await request.json().catch(() => ({}));
    const rawMonth = typeof body?.monthYear === 'string' ? body.monthYear.trim() : '';
    const force = isCron ? Boolean(body?.force) : body?.force !== false;

    if (isCron && !rawMonth) {
      const autoRes = await maybeTriggerAutoMonthlyPayrollSummary({
        triggerSource: 'cron_monthly_payroll_summary',
      });
      return NextResponse.json({ success: true, ...autoRes });
    }

    const todayStr = getThaiDateStr();
    const defaultMonth = getPreviousMonthYear(todayStr.slice(0, 7));
    const monthYear = isValidMonthYearStr(rawMonth) ? rawMonth : defaultMonth;

    const result = await sendMonthlyPayrollLineSummary({
      monthYear,
      force,
      requireFinalSalesReady: isCron && !force,
      triggerSource: isCron ? 'cron_monthly_payroll_summary' : 'manual_admin_payroll_summary',
    });

    if (!result.sent && !result.skipped) {
      return NextResponse.json(
        {
          success: false,
          error: result.reason || 'ไม่สามารถส่งสรุปเข้างานเข้า LINE ได้',
          ...result,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: result.sent
        ? `ส่งสรุปเข้างานและเงินพิเศษประจำเดือน ${monthYear} เข้า LINE เรียบร้อยแล้ว`
        : result.reason === 'WAITING_FINAL_SALES'
        ? `รอลงยอดขายวันสุดท้ายของเดือน ${monthYear} ให้ครบทุกสาขาก่อนส่งอัตโนมัติ`
        : `ข้ามการส่ง (${result.reason || 'already sent'})`,
      ...result,
    });
  } catch (error) {
    console.error('[POST /api/payroll/monthly-line-summary Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถส่งสรุปเข้างานประจำเดือนผ่าน LINE ได้' },
      { status: 500 }
    );
  }
}
