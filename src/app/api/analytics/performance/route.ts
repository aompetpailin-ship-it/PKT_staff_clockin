import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getThaiMonthYearStr, isValidMonthYearStr } from '@/lib/dateUtils';
import { toMoneyNumber } from '@/lib/money';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawMonth = searchParams.get('monthYear');
    const monthYear =
      rawMonth && isValidMonthYearStr(rawMonth) ? rawMonth : getThaiMonthYearStr();
    const employeeId = searchParams.get('employeeId');

    const [employees, allAttendances, allBonusPayouts] = await Promise.all([
      prisma.employee.findMany({
        where: employeeId ? { id: employeeId } : {},
        select: {
          id: true,
          fullName: true,
          nickname: true,
          role: true,
          employmentType: true,
          excludeFromSalesBonus: true,
          homeBranchId: true,
          canRoam: true,
          isActive: true,
          hiredAt: true,
          createdAt: true,
          homeBranch: {
            select: {
              id: true,
              code: true,
              slug: true,
              name: true,
              displayNameTh: true,
            },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      prisma.attendance.findMany({
        where: { dateStr: { startsWith: monthYear } },
        select: {
          id: true,
          employeeId: true,
          branchId: true,
          dateStr: true,
          clockInAt: true,
          clockOutAt: true,
          status: true,
          shiftType: true,
          lateMinutes: true,
          branch: {
            select: { id: true, code: true, slug: true, name: true, displayNameTh: true },
          },
          employee: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
              employmentType: true,
              excludeFromSalesBonus: true,
            },
          },
        },
        orderBy: { clockInAt: 'asc' },
      }),
      prisma.bonusPayout.findMany({
        where: { dateStr: { startsWith: monthYear } },
        select: {
          id: true,
          dailySalesId: true,
          employeeId: true,
          branchId: true,
          dateStr: true,
          amount: true,
          reason: true,
          dailySales: {
            select: {
              branchId: true,
              totalSales: true,
              branch: {
                select: { id: true, code: true, slug: true, name: true, displayNameTh: true },
              },
            },
          },
        },
        orderBy: { dateStr: 'asc' },
      }),
    ]);

    const shiftMap = new Map<string, typeof allAttendances>();
    const empAttMap = new Map<string, typeof allAttendances>();
    for (const att of allAttendances) {
      const shiftKey = `${att.branchId}_${att.dateStr}`;
      const shiftList = shiftMap.get(shiftKey) || [];
      shiftList.push(att);
      shiftMap.set(shiftKey, shiftList);

      const empList = empAttMap.get(att.employeeId) || [];
      empList.push(att);
      empAttMap.set(att.employeeId, empList);
    }

    const empPayoutMap = new Map<string, typeof allBonusPayouts>();
    for (const p of allBonusPayouts) {
      const list = empPayoutMap.get(p.employeeId) || [];
      list.push(p);
      empPayoutMap.set(p.employeeId, list);
    }

    const performanceReport = [];

    for (const emp of employees) {
      const attendances = empAttMap.get(emp.id) || [];
      const bonusPayouts = empPayoutMap.get(emp.id) || [];

      if (!emp.isActive && attendances.length === 0 && bonusPayouts.length === 0) {
        continue;
      }

      const totalBonusAmount = bonusPayouts.reduce(
        (sum, p) => sum + toMoneyNumber(p.amount),
        0
      );

      const bonusDetails = bonusPayouts.map((p) => {
        let shiftStaffText = '';
        let shiftStaffCount = 0;
        let fullTimeCount = 0;
        let partTimeCount = 0;
        let shiftStaffList: {
          id: string;
          name: string;
          fullName: string;
          employmentType: string;
          excludeFromSalesBonus: boolean;
        }[] = [];

        const branchId = p.dailySales?.branchId || p.branchId;
        if (branchId) {
          const shiftAttendances = shiftMap.get(`${branchId}_${p.dateStr}`) || [];
          shiftStaffCount = shiftAttendances.length;
          shiftStaffList = shiftAttendances.map((att) => ({
            id: att.employee.id,
            name: att.employee.nickname || att.employee.fullName.split(' ')[0],
            fullName: att.employee.fullName,
            employmentType: att.employee.employmentType || 'FULL_TIME',
            excludeFromSalesBonus: Boolean(att.employee.excludeFromSalesBonus),
          }));

          fullTimeCount = shiftStaffList.filter(
            (s) => s.employmentType !== 'PART_TIME' && !s.excludeFromSalesBonus
          ).length;
          partTimeCount = shiftStaffList.filter((s) => s.employmentType === 'PART_TIME').length;

          const nameStrings = shiftStaffList.map((s) => s.name);
          shiftStaffText =
            shiftStaffCount > 0
              ? `👥 เข้างาน ${shiftStaffCount} คน (${nameStrings.join(', ')})`
              : '👥 ไม่พบข้อมูลการเข้างาน';
        }

        return {
          id: p.id,
          dateStr: p.dateStr,
          amount: toMoneyNumber(p.amount),
          reason: p.reason,
          branchName:
            p.dailySales?.branch?.displayNameTh ||
            p.dailySales?.branch?.name ||
            'ไม่ทราบสาขา',
          branchCode: p.dailySales?.branch?.code || 'N/A',
          totalSales: toMoneyNumber(p.dailySales?.totalSales),
          shiftStaffCount,
          fullTimeCount,
          partTimeCount,
          shiftStaffList,
          shiftStaffText,
        };
      });

      const branchStatsMap: Record<
        string,
        { branchId: string; branchName: string; branchCode: string; count: number }
      > = {};
      let onTimeCount = 0;
      let lateCount = 0;
      let totalLateMinutes = 0;

      for (const att of attendances) {
        const bId = att.branchId;
        if (!branchStatsMap[bId]) {
          branchStatsMap[bId] = {
            branchId: bId,
            branchName: att.branch?.displayNameTh || att.branch?.name || 'ไม่ทราบสาขา',
            branchCode: att.branch?.code || 'N/A',
            count: 0,
          };
        }
        branchStatsMap[bId].count += 1;

        if (att.status === 'ON_TIME') {
          onTimeCount += 1;
        } else if (att.status === 'LATE') {
          lateCount += 1;
          totalLateMinutes += att.lateMinutes || 0;
        }
      }

      const totalShifts = attendances.length;
      const branchBreakdown = Object.values(branchStatsMap).map((b) => ({
        ...b,
        percentage: totalShifts > 0 ? Math.round((b.count / totalShifts) * 100) : 0,
      }));
      const onTimeRate =
        totalShifts > 0 ? Math.round((onTimeCount / totalShifts) * 100) : 100;

      performanceReport.push({
        employee: emp,
        monthYear,
        totalShifts,
        onTimeCount,
        lateCount,
        totalLateMinutes,
        onTimeRate,
        totalBonusAmount,
        bonusDetails,
        branchBreakdown,
      });
    }

    return NextResponse.json(
      {
        success: true,
        monthYear,
        report: performanceReport,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/analytics/performance Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายงานประสิทธิภาพพนักงานได้' },
      { status: 500 }
    );
  }
}
