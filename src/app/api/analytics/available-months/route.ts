import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getThaiMonthYearStr } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

const THAI_MONTH_NAMES = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

interface MonthCountRow {
  monthYear: string;
  cnt: bigint | number;
}

/**
 * GET /api/analytics/available-months
 * ADMIN-only SQL GROUP BY aggregation (eliminates full-table scan in JS memory).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const [attRows, salesRows] = await Promise.all([
      prisma.$queryRaw<MonthCountRow[]>`
        SELECT LEFT("dateStr", 7) AS "monthYear", COUNT(*)::bigint AS cnt
        FROM "Attendance"
        WHERE LENGTH("dateStr") >= 7
        GROUP BY LEFT("dateStr", 7)
      `,
      prisma.$queryRaw<MonthCountRow[]>`
        SELECT LEFT("dateStr", 7) AS "monthYear", COUNT(*)::bigint AS cnt
        FROM "DailySales"
        WHERE LENGTH("dateStr") >= 7
        GROUP BY LEFT("dateStr", 7)
      `,
    ]);

    const monthMap = new Map<string, { attendanceCount: number; salesCount: number }>();

    const currentThaiMonth = getThaiMonthYearStr();
    monthMap.set(currentThaiMonth, { attendanceCount: 0, salesCount: 0 });

    for (const row of attRows) {
      if (!row.monthYear) continue;
      const entry = monthMap.get(row.monthYear) || { attendanceCount: 0, salesCount: 0 };
      entry.attendanceCount = Number(row.cnt);
      monthMap.set(row.monthYear, entry);
    }

    for (const row of salesRows) {
      if (!row.monthYear) continue;
      const entry = monthMap.get(row.monthYear) || { attendanceCount: 0, salesCount: 0 };
      entry.salesCount = Number(row.cnt);
      monthMap.set(row.monthYear, entry);
    }

    const sortedMonths = Array.from(monthMap.keys()).sort((a, b) => b.localeCompare(a));

    const months = sortedMonths.map((m) => {
      const [yearStr, monthStr] = m.split('-');
      const year = parseInt(yearStr, 10);
      const monthIdx = parseInt(monthStr, 10) - 1;
      const thaiMonth = THAI_MONTH_NAMES[monthIdx] || monthStr;
      const stats = monthMap.get(m)!;

      let tag = '';
      if (stats.salesCount > 0 && stats.attendanceCount > 0) {
        tag = ` (ยอดขาย ${stats.salesCount} วัน, ลงเวลา ${stats.attendanceCount} ครั้ง)`;
      } else if (stats.salesCount > 0) {
        tag = ` (ยอดขาย ${stats.salesCount} วัน)`;
      } else if (stats.attendanceCount > 0) {
        tag = ` (ลงเวลา ${stats.attendanceCount} ครั้ง)`;
      }

      return {
        value: m,
        label: `${thaiMonth} ${year}${tag}`,
        thaiMonthName: thaiMonth,
        year,
        ...stats,
      };
    });

    return NextResponse.json(
      { success: true, months },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/analytics/available-months Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายการเดือนที่มีข้อมูลได้' },
      { status: 500 }
    );
  }
}
