import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import {
  getThaiDateStr,
  getThaiMonthYearStr,
  isValidMonthYearStr,
} from '@/lib/dateUtils';
import { evaluateMonthlyDiligence } from '@/lib/diligenceEngine';
import { toDecimal, toMoneyNumber } from '@/lib/money';
import {
  assertPayrollPeriodOpen,
  isPayrollPeriodLocked,
  PayrollLockedError,
} from '@/lib/payroll/periodLock';

export const dynamic = 'force-dynamic';

function getIsoWeekKey(dateObj: Date): string {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const day = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function computeMonthlyDiligenceReport(monthYear: string) {
  const [employees, allAttendances, allLeaves, existingRecords, storeHolidays] = await Promise.all([
    prisma.employee.findMany({
      select: {
        id: true,
        fullName: true,
        nickname: true,
        role: true,
        employmentType: true,
        homeBranchId: true,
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
        shiftType: true,
        status: true,
        lateMinutes: true,
      },
    }),
    prisma.leaveRecord.findMany({
      where: { dateStr: { startsWith: monthYear } },
    }),
    prisma.monthlyDiligence.findMany({
      where: { monthYear },
    }),
    prisma.storeHoliday.findMany({
      where: { dateStr: { startsWith: monthYear } },
      select: { dateStr: true, branchId: true, name: true },
    }),
  ]);

  const { locked: isLocked } = await isPayrollPeriodLocked(prisma, monthYear);
  const savedByEmpId = new Map(existingRecords.map((r) => [r.employeeId, r]));

  const attendancesByEmp = new Map<string, typeof allAttendances>();
  for (const att of allAttendances) {
    const list = attendancesByEmp.get(att.employeeId) || [];
    list.push(att);
    attendancesByEmp.set(att.employeeId, list);
  }

  const leavesByEmp = new Map<string, typeof allLeaves>();
  for (const l of allLeaves) {
    const list = leavesByEmp.get(l.employeeId) || [];
    list.push(l);
    leavesByEmp.set(l.employeeId, list);
  }

  const [yearStr, monthStr] = monthYear.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const thaiDateNow = getThaiDateStr();
  const daysInMonth = new Date(year, month, 0).getDate();

  const report = [];

  for (const emp of employees) {
    const attendances = attendancesByEmp.get(emp.id) || [];
    const leaves = leavesByEmp.get(emp.id) || [];

    // Hide archived employees who had zero activity in this month
    if (!emp.isActive && attendances.length === 0 && leaves.length === 0 && !savedByEmpId.has(emp.id)) {
      continue;
    }

    // If period is LOCKED and a persisted MonthlyDiligence snapshot exists, return frozen record untouched
    const saved = savedByEmpId.get(emp.id);
    if (isLocked && saved) {
      const allowanceAmount = toMoneyNumber(saved.allowanceAmount);
      report.push({
        employee: emp,
        diligence: {
          employeeId: emp.id,
          monthYear,
          lateCount: saved.lateCount,
          leaveCount: saved.leaveCount,
          absentCount: saved.absentCount,
          isEligible: saved.isEligible,
          allowanceAmount,
          frozen: true,
        },
        evalResult: {
          employeeId: emp.id,
          monthYear,
          lateCount: saved.lateCount,
          leaveCount: saved.leaveCount,
          absentCount: saved.absentCount,
          isEligible: saved.isEligible,
          allowanceAmount,
          reason: saved.isEligible
            ? `ผ่านเกณฑ์เบี้ยขยัน (+${allowanceAmount.toLocaleString()}฿) [งวดถูกล็อก]`
            : 'ไม่ผ่านเกณฑ์เบี้ยขยัน [งวดถูกล็อก]',
        },
        leaveRecords: leaves,
      });
      continue;
    }

    // Drive new-hire date dynamically from Employee.hiredAt (ICT) -> fallback earliest(createdAt, firstClockIn)
    const sortedLogDates = attendances.map((a) => a.dateStr).sort();
    const firstClockInDateStr = sortedLogDates.length > 0 ? sortedLogDates[0] : null;
    const hiredAtDateStr = emp.hiredAt ? getThaiDateStr(emp.hiredAt) : null;
    const createdAtDateStr = getThaiDateStr(emp.createdAt);
    const earliestKnownDateStr =
      firstClockInDateStr && firstClockInDateStr < createdAtDateStr
        ? firstClockInDateStr
        : createdAtDateStr;
    const firstActiveDateStr = hiredAtDateStr || earliestKnownDateStr;

    const clockedInDateSet = new Set(attendances.map((a) => a.dateStr));
    const leavesMap = new Map(leaves.map((l) => [l.dateStr, l]));

    let lateCount = 0;
    let leaveCount = 0;
    let absentCount = 0;
    let halfDayLeaveCount = 0;

    for (const l of leaves) {
      if (
        l.leaveType === 'HALF_DAY_MORNING' ||
        l.leaveType === 'HALF_DAY_AFTERNOON' ||
        l.leaveType.includes('HALF_DAY')
      ) {
        halfDayLeaveCount += 1;
      }
    }

    for (const att of attendances) {
      if (att.shiftType === 'MORNING_PREP') continue;
      if (att.status === 'LATE' || att.lateMinutes > 15) {
        lateCount += 1;
      }
    }

    const weeklyUnclockedCountMap: Record<string, number> = {};
    const empHolidayDateSet = new Set(
      storeHolidays
        .filter((h) => h.branchId === null || h.branchId === emp.homeBranchId)
        .map((h) => h.dateStr)
    );

    for (let day = 1; day <= daysInMonth; day++) {
      const dStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

      if (firstActiveDateStr && dStr < firstActiveDateStr) continue;
      if (dStr >= thaiDateNow && !clockedInDateSet.has(dStr)) continue;
      if (empHolidayDateSet.has(dStr)) continue;

      if (!clockedInDateSet.has(dStr)) {
        const [y, m, d] = dStr.split('-').map(Number);
        const dObj = new Date(y, m - 1, d);
        const leaveItem = leavesMap.get(dStr);

        if (leaveItem) {
          if (leaveItem.leaveType === 'COMP_DAY_OFF') {
            // Approved swapped/compensatory day off: no absence, no leave penalty, does not eat weekly quota
          } else if (leaveItem.leaveType === 'ABSENT') {
            absentCount += 1;
          } else if (
            leaveItem.leaveType === 'HALF_DAY_MORNING' ||
            leaveItem.leaveType === 'HALF_DAY_AFTERNOON' ||
            leaveItem.leaveType.includes('HALF_DAY')
          ) {
            // Handled via halfDayLeaveCount with 1-time tolerance
          } else {
            leaveCount += 1;
          }
        } else {
          const weekKey = getIsoWeekKey(dObj);
          weeklyUnclockedCountMap[weekKey] = (weeklyUnclockedCountMap[weekKey] || 0) + 1;
          if (weeklyUnclockedCountMap[weekKey] > 1) {
            absentCount += 1;
          }
        }
      }
    }

    const isInProgressMonth = monthYear === thaiDateNow.slice(0, 7);
    const evalResult = evaluateMonthlyDiligence(
      emp.id,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      emp.employmentType,
      emp.role,
      clockedInDateSet.size,
      firstActiveDateStr,
      halfDayLeaveCount,
      empHolidayDateSet.size,
      isInProgressMonth
    );

    report.push({
      employee: emp,
      diligence: {
        employeeId: emp.id,
        monthYear,
        lateCount,
        leaveCount,
        absentCount,
        isEligible: evalResult.isEligible,
        allowanceAmount: evalResult.allowanceAmount,
        frozen: false,
      },
      evalResult,
      leaveRecords: leaves,
    });
  }

  return { report, isLocked };
}

/**
 * GET /api/incentives/diligence?monthYear=YYYY-MM
 * Strictly READ-ONLY (never mutates MonthlyDiligence rows on GET).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const rawMonth = searchParams.get('monthYear');
    const monthYear =
      rawMonth && isValidMonthYearStr(rawMonth) ? rawMonth : getThaiMonthYearStr();

    const { report, isLocked } = await computeMonthlyDiligenceReport(monthYear);

    return NextResponse.json(
      {
        success: true,
        monthYear,
        isPeriodLocked: isLocked,
        report,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/incentives/diligence Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายงานเบี้ยขยันได้' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/incentives/diligence
 * Explicit Admin action to recalculate and persist MonthlyDiligence snapshots for an OPEN month.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const rawMonth = typeof body?.monthYear === 'string' ? body.monthYear : '';
    const monthYear = isValidMonthYearStr(rawMonth) ? rawMonth : getThaiMonthYearStr();

    await assertPayrollPeriodOpen(prisma, monthYear);

    const { report } = await computeMonthlyDiligenceReport(monthYear);

    await prisma.$transaction(async (tx) => {
      await assertPayrollPeriodOpen(tx, monthYear);

      for (const item of report) {
        await tx.monthlyDiligence.upsert({
          where: {
            employeeId_monthYear: {
              employeeId: item.employee.id,
              monthYear,
            },
          },
          update: {
            lateCount: item.diligence.lateCount,
            leaveCount: item.diligence.leaveCount,
            absentCount: item.diligence.absentCount,
            isEligible: item.diligence.isEligible,
            allowanceAmount: toDecimal(item.diligence.allowanceAmount),
            calculatedAt: new Date(),
          },
          create: {
            employeeId: item.employee.id,
            monthYear,
            lateCount: item.diligence.lateCount,
            leaveCount: item.diligence.leaveCount,
            absentCount: item.diligence.absentCount,
            isEligible: item.diligence.isEligible,
            allowanceAmount: toDecimal(item.diligence.allowanceAmount),
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: auth.user.id,
          actorName: auth.user.username,
          action: 'DILIGENCE_RECALCULATE',
          entityType: 'MonthlyDiligence',
          entityId: monthYear,
          dateStr: `${monthYear}-01`,
          afterJson: { monthYear, employeesCount: report.length },
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: `บันทึกผลการคำนวณเบี้ยขยันประจำเดือน ${monthYear} เรียบร้อยแล้ว`,
      monthYear,
      report,
    });
  } catch (error) {
    if (error instanceof PayrollLockedError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'PAYROLL_LOCKED', monthYear: error.monthYear },
        { status: 409 }
      );
    }
    console.error('[POST /api/incentives/diligence Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกผลการคำนวณเบี้ยขยันได้' },
      { status: 500 }
    );
  }
}
